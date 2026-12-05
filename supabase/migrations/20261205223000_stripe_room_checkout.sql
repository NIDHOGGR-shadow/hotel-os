-- Stripe room checkout is additive. Paystack remains the Nigerian NGN route.
-- Checkout stays disabled unless explicitly enabled in the server environment.
alter table public.hotel_checkout_sessions
 add column payment_provider text,
 add column provider_session_id text,
 add constraint hotel_checkout_payment_provider_check
  check(payment_provider is null or payment_provider in ('paystack','stripe'));
create unique index hotel_checkout_provider_session_unique
 on public.hotel_checkout_sessions(payment_provider,provider_session_id)
 where provider_session_id is not null;

create table public.stripe_verified_charges (
 reference text primary key references public.hotel_checkout_sessions(reference),
 stripe_checkout_session_id text not null unique,
 stripe_payment_intent_id text not null unique,
 amount_minor bigint not null check(amount_minor>0),
 currency text not null check(currency='NGN'),
 environment text not null check(environment in ('test','live')),
 paid_at timestamptz not null,
 received_at timestamptz not null default now()
);
alter table public.stripe_verified_charges enable row level security;
revoke all on public.stripe_verified_charges from public,anon,authenticated;
grant select,insert on public.stripe_verified_charges to service_role;

create table public.stripe_webhook_events (
 event_id text primary key check(event_id ~ '^evt_[A-Za-z0-9]+$'),
 event_type text not null,
 checkout_reference text,
 received_at timestamptz not null default now()
);
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_webhook_events from public,anon,authenticated;
grant select,insert on public.stripe_webhook_events to service_role;

-- Only the server-side verifier can call this RPC. The browser return URL never
-- confirms payment. Provider identity, amount, currency and mode are rechecked.
create function public.hotel_complete_stripe_checkout(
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
revoke all on function public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamptz,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamptz,text,text) to service_role;
