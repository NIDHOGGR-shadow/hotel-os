begin;

create or replace function public.hotel_complete_checkout(
  p_reference text,p_amount_minor bigint,p_currency text
) returns text language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype; v_folio uuid;v_transaction uuid;
begin
  select * into v_session from public.hotel_checkout_sessions where reference=p_reference for update;
  if not found then return 'unknown';end if;
  if v_session.payment_provider='stripe' then return 'manual_review';end if;
  if v_session.amount_minor<>p_amount_minor or v_session.currency<>p_currency then
    raise exception 'Payment amount does not match reservation' using errcode='22023';
  end if;
  if v_session.status='verified' then return 'confirmed';end if;
  if v_session.status in ('expired','failed','manual_review') or now()>v_session.expires_at then
    update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
    -- A late verified payment must not leave a room blocked forever.
    update public.reservations set status='cancelled',updated_at=now()
      where id=v_session.reservation_id and status='payment_pending';
    return 'manual_review';
  end if;
  update public.reservations set status='confirmed',updated_at=now()
   where id=v_session.reservation_id and status='payment_pending';
  if not found then
    update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
    return 'manual_review';
  end if;
  insert into public.folios(property_id,reservation_id)
   values(v_session.property_id,v_session.reservation_id)
   on conflict(property_id,reservation_id) do update set reservation_id=excluded.reservation_id
   returning id into v_folio;
  -- Charge and payment are distinct folio entries; source_id uniquely deduplicates retries.
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
    values(v_session.property_id,v_folio,'room_charge',v_session.amount_minor,'Accommodation',v_session.reservation_id)
    on conflict do nothing;
  insert into public.payment_transactions(
    property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at
  ) values(v_session.property_id,v_folio,'paystack',p_reference,p_amount_minor,p_currency,'verified',now())
    on conflict(provider,provider_reference) do update set status='verified',
      verified_at=excluded.verified_at
    returning id into v_transaction;
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
    values(v_session.property_id,v_folio,'payment',p_amount_minor,'Paystack room payment',v_transaction)
    on conflict do nothing;
  update public.hotel_checkout_sessions set status='verified',paid_at=now()
    where reference=p_reference;
  return 'confirmed';
end $$;

create or replace function public.hotel_complete_stripe_checkout(
 p_property uuid,p_reference text,p_session_id text,p_payment_intent_id text,
 p_amount_minor bigint,p_currency text,p_environment text,p_paid_at timestamptz,
 p_event_id text default null,p_event_type text default null
) returns text language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype;v_charge public.stripe_verified_charges%rowtype;
 v_folio uuid;v_transaction uuid;v_event_rows bigint:=0;
begin
 if p_property is null or p_reference is null or p_reference !~ '^hotel-[a-f0-9-]{36}$'
    or p_session_id is null or p_session_id !~ '^cs_(test|live)_[A-Za-z0-9]+$'
    or p_payment_intent_id is null or p_payment_intent_id !~ '^pi_[A-Za-z0-9]+$'
    or p_amount_minor is null or p_amount_minor<=0 or p_currency is distinct from 'NGN'
    or p_environment is null or p_environment not in ('test','live')
    or p_paid_at is null or not isfinite(p_paid_at)
    or ((p_event_id is null)<>(p_event_type is null))
    or (p_event_id is not null and (p_event_id !~ '^evt_[A-Za-z0-9]+$'
      or p_event_type is null or p_event_type not in ('checkout.session.completed','checkout.session.async_payment_succeeded'))) then
  return 'manual_review';
 end if;
 if (p_environment='test')<>(p_session_id like 'cs_test_%') then return 'manual_review';end if;
 select * into v_session from public.hotel_checkout_sessions
  where reference=p_reference and property_id=p_property for update;
 if not found then return 'unknown';end if;
 if v_session.payment_provider is distinct from 'stripe'
    or v_session.provider_session_id is distinct from p_session_id
    or v_session.amount_minor<>p_amount_minor or v_session.currency<>p_currency then
  update public.hotel_checkout_sessions set status='manual_review'
   where reference=p_reference and status<>'verified';
  return 'manual_review';
 end if;
 if p_event_id is not null then
  insert into public.stripe_webhook_events(event_id,event_type,checkout_reference)
   values(p_event_id,p_event_type,p_reference) on conflict(event_id) do nothing;
  get diagnostics v_event_rows = row_count;
  if v_event_rows=0 then return 'duplicate';end if;
 end if;
 if v_session.status='verified' then return 'confirmed';end if;
 if v_session.status in ('expired','failed','manual_review') or now()>v_session.expires_at then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  return 'manual_review';
 end if;
 if exists(select 1 from public.stripe_verified_charges where stripe_payment_intent_id=p_payment_intent_id and reference<>p_reference)
    or exists(select 1 from public.stripe_verified_charges where stripe_checkout_session_id=p_session_id and reference<>p_reference) then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  return 'manual_review';
 end if;
 insert into public.stripe_verified_charges(reference,stripe_checkout_session_id,stripe_payment_intent_id,amount_minor,currency,environment,paid_at)
 values(p_reference,p_session_id,p_payment_intent_id,p_amount_minor,p_currency,p_environment,p_paid_at)
 on conflict(reference) do nothing;
 select * into strict v_charge from public.stripe_verified_charges where reference=p_reference;
 if v_charge.stripe_checkout_session_id<>p_session_id or v_charge.stripe_payment_intent_id<>p_payment_intent_id
    or v_charge.amount_minor<>p_amount_minor or v_charge.currency<>p_currency
    or v_charge.environment<>p_environment or v_charge.paid_at<>p_paid_at then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  return 'manual_review';
 end if;
 update public.reservations set status='confirmed',updated_at=now()
  where id=v_session.reservation_id and status='payment_pending';
 if not found then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  return 'manual_review';
 end if;
 insert into public.folios(property_id,reservation_id)
  values(v_session.property_id,v_session.reservation_id)
  on conflict(property_id,reservation_id) do update set reservation_id=excluded.reservation_id
  returning id into v_folio;
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(v_session.property_id,v_folio,'room_charge',v_session.amount_minor,'Accommodation',v_session.reservation_id)
  on conflict do nothing;
 insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
  values(v_session.property_id,v_folio,'stripe',p_reference,p_amount_minor,p_currency,'verified',p_paid_at)
  on conflict(provider,provider_reference) do nothing returning id into v_transaction;
 if v_transaction is null then
  select id into v_transaction from public.payment_transactions
   where provider='stripe' and provider_reference=p_reference and property_id=p_property
    and folio_id=v_folio and amount_minor=p_amount_minor and currency=p_currency and status='verified';
  if v_transaction is null then
   update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
   return 'manual_review';
  end if;
 end if;
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(v_session.property_id,v_folio,'payment',p_amount_minor,'Stripe room payment',v_transaction)
  on conflict do nothing;
 update public.hotel_checkout_sessions set status='verified',paid_at=p_paid_at
  where reference=p_reference;
 insert into public.audit_events(property_id,action,entity_type,entity_id,details)
  values(p_property,'payment.stripe_room_settled','reservation',v_session.reservation_id,
   jsonb_build_object('reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency));
 return 'confirmed';
exception when unique_violation then
 update public.hotel_checkout_sessions set status='manual_review'
  where reference=p_reference and status<>'verified';
 return 'manual_review';
end $$;

-- Restore only missing room charges for already matched Stripe settlements.
insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id,created_at)
select s.property_id,f.id,'room_charge',s.amount_minor,'Accommodation',s.reservation_id,c.paid_at
 from public.hotel_checkout_sessions s
 join public.stripe_verified_charges c on c.reference=s.reference and c.stripe_checkout_session_id=s.provider_session_id
 join public.reservations r on r.property_id=s.property_id and r.id=s.reservation_id
 join public.folios f on f.property_id=s.property_id and f.reservation_id=s.reservation_id
 join public.payment_transactions t on t.property_id=s.property_id and t.folio_id=f.id and t.provider='stripe' and t.provider_reference=s.reference
 where s.payment_provider='stripe' and s.status='verified'
   and s.amount_minor=c.amount_minor and s.amount_minor=t.amount_minor and s.amount_minor=r.total_minor
   and s.currency=c.currency and s.currency=t.currency and s.currency=r.currency
   and t.status in ('verified','refunded')
 on conflict do nothing;

-- Queue the Stripe receipt in the settlement transaction. Test charges never send guest mail.
create function hotel_private.queue_stripe_receipt()
returns trigger language plpgsql security definer set search_path='' as $$
 declare v_charge public.stripe_verified_charges%rowtype;v_email text;
 begin
  select c.* into v_charge from public.stripe_verified_charges c where c.reference=new.reference and c.environment='live'
   and c.stripe_checkout_session_id=new.provider_session_id and c.amount_minor=new.amount_minor and c.currency=new.currency;
  if not found or v_charge.paid_at<=clock_timestamp()-interval '23 hours' then return new;end if;
  select g.email into v_email from public.reservations r join public.guests g on g.property_id=r.property_id and g.id=r.guest_id
   where r.property_id=new.property_id and r.id=new.reservation_id;
  if v_email is not null and length(v_email)<=254 and v_email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
   perform hotel_private.enqueue_notification(new.property_id,'receipt:'||new.reference,'booking_receipt',
    pg_catalog.jsonb_build_object('reference',new.reference,'amountMinor',new.amount_minor,'to',v_email,'isDemo',false),v_charge.paid_at+interval '23 hours');
  end if;
  return new;
 end;
$$;
revoke all on function hotel_private.queue_stripe_receipt() from public,anon,authenticated,service_role;
create trigger enqueue_verified_stripe_receipt after update of status on public.hotel_checkout_sessions for each row
 when (new.payment_provider='stripe' and new.status='verified' and old.status is distinct from 'verified')
 execute function hotel_private.queue_stripe_receipt();

commit;
