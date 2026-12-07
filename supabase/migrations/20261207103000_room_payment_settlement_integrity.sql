begin;

-- A provider transaction is unique within its provider environment. Do not
-- guess which historical record is correct if a deployment has duplicates.
create unique index hotel_paystack_provider_transaction_unique
 on public.paystack_verified_charges(environment,paystack_transaction_id);

-- These helpers run only inside the existing service-only settlement RPCs.
-- Never promote a conflicting or refunded payment row to verified.
create function hotel_private.room_payment_finance_matches(
 p_property uuid,p_reservation uuid,p_provider text,p_reference text,p_amount bigint,p_currency text
) returns boolean language sql stable set search_path='' as $$
 select exists(
  select 1 from public.folios f
  join public.payment_transactions t on t.property_id=f.property_id and t.folio_id=f.id
   and t.provider=p_provider and t.provider_reference=p_reference
   and t.amount_minor=p_amount and t.currency=p_currency and t.status='verified'
  join public.folio_entries c on c.property_id=f.property_id and c.folio_id=f.id
   and c.kind='room_charge' and c.source_id=p_reservation and c.amount_minor=p_amount
  join public.folio_entries e on e.property_id=f.property_id and e.folio_id=f.id
   and e.kind='payment' and e.source_id=t.id and e.amount_minor=p_amount
  where f.property_id=p_property and f.reservation_id=p_reservation
 );
$$;
revoke all on function hotel_private.room_payment_finance_matches(uuid,uuid,text,text,bigint,text) from public,anon,authenticated,service_role;

create function hotel_private.post_room_payment_finance(
 p_property uuid,p_reservation uuid,p_provider text,p_reference text,p_amount bigint,p_currency text,p_paid_at timestamptz
) returns void language plpgsql set search_path='' as $$
declare v_folio uuid;v_transaction uuid;
begin
 insert into public.folios(property_id,reservation_id) values(p_property,p_reservation)
  on conflict(property_id,reservation_id) do nothing returning id into v_folio;
 if v_folio is null then
  select id into strict v_folio from public.folios where property_id=p_property and reservation_id=p_reservation for update;
 end if;
 insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
  values(p_property,v_folio,p_provider,p_reference,p_amount,p_currency,'verified',p_paid_at)
  on conflict(provider,provider_reference) do nothing returning id into v_transaction;
 if v_transaction is null then
  select id into v_transaction from public.payment_transactions
   where property_id=p_property and folio_id=v_folio and provider=p_provider and provider_reference=p_reference
     and amount_minor=p_amount and currency=p_currency and status='verified' and verified_at=p_paid_at for share;
 end if;
 if v_transaction is null then raise exception 'Conflicting room payment record' using errcode='PZ001';end if;
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(p_property,v_folio,'room_charge',p_amount,'Accommodation',p_reservation)
  on conflict do nothing;
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(p_property,v_folio,'payment',p_amount,case when p_provider='stripe' then 'Stripe room payment' else 'Paystack room payment' end,v_transaction)
  on conflict do nothing;
 if not hotel_private.room_payment_finance_matches(p_property,p_reservation,p_provider,p_reference,p_amount,p_currency) then
  raise exception 'Conflicting room folio entry' using errcode='PZ001';
 end if;
end $$;
revoke all on function hotel_private.post_room_payment_finance(uuid,uuid,text,text,bigint,text,timestamptz) from public,anon,authenticated,service_role;

create or replace function public.hotel_complete_checkout(
 p_reference text,p_amount_minor bigint,p_currency text
) returns text language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype;v_charge public.paystack_verified_charges%rowtype;
begin
 select * into v_session from public.hotel_checkout_sessions where reference=p_reference for update;
 if not found then return 'unknown';end if;
 if v_session.payment_provider='stripe' then return 'manual_review';end if;
 if v_session.amount_minor is distinct from p_amount_minor or v_session.currency is distinct from p_currency then
  raise exception 'Payment amount does not match reservation' using errcode='22023';
 end if;
 -- The server must have independently verified and durably recorded the charge.
 select * into v_charge from public.paystack_verified_charges where reference=p_reference for share;
 if not found or v_charge.amount_minor is distinct from p_amount_minor or v_charge.currency is distinct from p_currency
  or p_currency is distinct from 'NGN' or v_charge.environment not in ('test','live')
  or v_charge.paid_at is null or not isfinite(v_charge.paid_at)
  or not (case when v_charge.paystack_transaction_id ~ '^[1-9][0-9]{0,19}$' then v_charge.paystack_transaction_id::numeric<=18446744073709551615 else false end) then
  return 'manual_review';
 end if;
 if v_session.status='verified' then
  if hotel_private.room_payment_finance_matches(v_session.property_id,v_session.reservation_id,'paystack',p_reference,p_amount_minor,p_currency) then return 'confirmed';end if;
  return 'manual_review';
 end if;
 if v_session.status in ('expired','failed','manual_review') or now()>v_session.expires_at then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  update public.reservations set status='cancelled',updated_at=now()
   where property_id=v_session.property_id and id=v_session.reservation_id and status='payment_pending';
  return 'manual_review';
 end if;
 -- A subtransaction rolls back every reservation/folio/payment write if any
 -- durable finance identity disagrees. The provider charge stays for review.
 begin
  update public.reservations set status='confirmed',updated_at=now()
   where property_id=v_session.property_id and id=v_session.reservation_id and status='payment_pending'
     and total_minor=p_amount_minor and currency=p_currency;
  if not found then raise exception 'Room hold no longer matches payment' using errcode='PZ001';end if;
  perform hotel_private.post_room_payment_finance(v_session.property_id,v_session.reservation_id,'paystack',p_reference,p_amount_minor,p_currency,v_charge.paid_at);
  update public.hotel_checkout_sessions set status='verified',paid_at=v_charge.paid_at where reference=p_reference;
 exception when sqlstate 'PZ001' or unique_violation then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  return 'manual_review';
 end;
 return 'confirmed';
end $$;
revoke all on function public.hotel_complete_checkout(text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_complete_checkout(text,bigint,text) to service_role;

create or replace function public.hotel_complete_stripe_checkout(
 p_property uuid,p_reference text,p_session_id text,p_payment_intent_id text,
 p_amount_minor bigint,p_currency text,p_environment text,p_paid_at timestamptz,
 p_event_id text default null,p_event_type text default null
) returns text language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype;v_charge public.stripe_verified_charges%rowtype;
 v_event public.stripe_webhook_events%rowtype;v_duplicate boolean:=false;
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
 select * into v_session from public.hotel_checkout_sessions where reference=p_reference and property_id=p_property for update;
 if not found then return 'unknown';end if;
 if v_session.payment_provider is distinct from 'stripe' or v_session.provider_session_id is distinct from p_session_id
    or v_session.amount_minor is distinct from p_amount_minor or v_session.currency is distinct from p_currency then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference and status<>'verified';
  return 'manual_review';
 end if;
 -- Do not accept a new intent merely because the session was already verified.
 select * into v_charge from public.stripe_verified_charges where reference=p_reference for share;
 if found then
  if v_charge.stripe_checkout_session_id is distinct from p_session_id or v_charge.stripe_payment_intent_id is distinct from p_payment_intent_id
    or v_charge.amount_minor is distinct from p_amount_minor or v_charge.currency is distinct from p_currency or v_charge.environment is distinct from p_environment then
   update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference and status<>'verified';return 'manual_review';
  end if;
 elsif v_session.status='verified' then return 'manual_review';
 end if;
 if p_event_id is not null then
  select * into v_event from public.stripe_webhook_events where event_id=p_event_id;
  if found and (v_event.checkout_reference is distinct from p_reference or v_event.event_type is distinct from p_event_type) then
   return 'manual_review';
  end if;
 end if;
 if v_session.status='verified' then
  if not hotel_private.room_payment_finance_matches(p_property,v_session.reservation_id,'stripe',p_reference,p_amount_minor,p_currency) then return 'manual_review';end if;
  if p_event_id is not null then
   insert into public.stripe_webhook_events(event_id,event_type,checkout_reference) values(p_event_id,p_event_type,p_reference)
    on conflict(event_id) do nothing;
   v_duplicate:=not found;
   select * into strict v_event from public.stripe_webhook_events where event_id=p_event_id;
   if v_event.checkout_reference is distinct from p_reference or v_event.event_type is distinct from p_event_type then return 'manual_review';end if;
  end if;
  return case when v_duplicate then 'duplicate' else 'confirmed' end;
 end if;
 if v_session.status in ('expired','failed','manual_review') or now()>v_session.expires_at then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;
  update public.reservations set status='cancelled',updated_at=now()
   where property_id=p_property and id=v_session.reservation_id and status='payment_pending';
  return 'manual_review';
 end if;
 -- Record the independently verified provider evidence first, but never claim
 -- another reservation's intent or event. Uniqueness is enforced under races.
 begin
  if p_event_id is not null then
   insert into public.stripe_webhook_events(event_id,event_type,checkout_reference) values(p_event_id,p_event_type,p_reference)
    on conflict(event_id) do nothing;
   select * into strict v_event from public.stripe_webhook_events where event_id=p_event_id;
   if v_event.checkout_reference is distinct from p_reference or v_event.event_type is distinct from p_event_type then
    raise exception 'Conflicting provider event' using errcode='PZ001';
   end if;
  end if;
  insert into public.stripe_verified_charges(reference,stripe_checkout_session_id,stripe_payment_intent_id,amount_minor,currency,environment,paid_at)
   values(p_reference,p_session_id,p_payment_intent_id,p_amount_minor,p_currency,p_environment,p_paid_at) on conflict(reference) do nothing;
  select * into strict v_charge from public.stripe_verified_charges where reference=p_reference for share;
  if v_charge.stripe_checkout_session_id is distinct from p_session_id or v_charge.stripe_payment_intent_id is distinct from p_payment_intent_id
    or v_charge.amount_minor is distinct from p_amount_minor or v_charge.currency is distinct from p_currency or v_charge.environment is distinct from p_environment
    or v_charge.paid_at is distinct from p_paid_at then raise exception 'Conflicting provider charge' using errcode='PZ001';end if;
 exception when sqlstate 'PZ001' or unique_violation then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;return 'manual_review';
 end;
 begin
  update public.reservations set status='confirmed',updated_at=now()
   where property_id=p_property and id=v_session.reservation_id and status='payment_pending' and total_minor=p_amount_minor and currency=p_currency;
  if not found then raise exception 'Room hold no longer matches payment' using errcode='PZ001';end if;
  perform hotel_private.post_room_payment_finance(p_property,v_session.reservation_id,'stripe',p_reference,p_amount_minor,p_currency,v_charge.paid_at);
  update public.hotel_checkout_sessions set status='verified',paid_at=v_charge.paid_at where reference=p_reference;
  insert into public.audit_events(property_id,action,entity_type,entity_id,details)
   values(p_property,'payment.stripe_room_settled','reservation',v_session.reservation_id,
    jsonb_build_object('reference',p_reference,'amount_minor',p_amount_minor,'currency',p_currency));
 exception when sqlstate 'PZ001' or unique_violation then
  update public.hotel_checkout_sessions set status='manual_review' where reference=p_reference;return 'manual_review';
 end;
 return 'confirmed';
end $$;
revoke all on function public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamptz,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamptz,text,text) to service_role;

commit;
