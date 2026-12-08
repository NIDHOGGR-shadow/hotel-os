-- Agent 03: reviewed service charges and independently verified Stripe folio payments.
-- Integration must promote this pending SQL to a versioned migration, apply and test it
-- on isolated managed PostgreSQL before enabling HOTEL_STRIPE_FOLIO_ENABLED.
begin;

create table public.hotel_folio_service_charges (
 id uuid primary key,property_id uuid not null,folio_id uuid not null,
 category text not null check(category in ('laundry','spa','retail','cosmetics','transport','event','recreation','facility_appointment','other_service')),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 approval_note text not null check(length(btrim(approval_note)) between 10 and 500),
 approved_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 foreign key(property_id,folio_id) references public.folios(property_id,id)
);
alter table public.hotel_folio_service_charges enable row level security;
revoke all on public.hotel_folio_service_charges from public,anon,authenticated,service_role;
grant select on public.hotel_folio_service_charges to service_role;

create table public.hotel_folio_payment_attempts (
 reference text primary key check(reference ~ '^folio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
 property_id uuid not null,folio_id uuid not null,
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 environment text not null check(environment in ('test','live')),
 status text not null default 'pending' check(status in ('pending','initialized','verified','expired','manual_review')),
 stripe_session_id text unique,
 expires_at timestamptz not null,
 created_at timestamptz not null default now(),
 foreign key(property_id,folio_id) references public.folios(property_id,id),
 check(stripe_session_id is null or
       (environment='live' and stripe_session_id ~ '^cs_live_[A-Za-z0-9]+
);
create unique index hotel_folio_one_unresolved_payment
 on public.hotel_folio_payment_attempts(property_id,folio_id)
 where status in ('pending','initialized');
alter table public.hotel_folio_payment_attempts enable row level security;
revoke all on public.hotel_folio_payment_attempts from public,anon,authenticated,service_role;
grant select,insert,update on public.hotel_folio_payment_attempts to service_role;

create table public.hotel_folio_stripe_captures (
 reference text primary key references public.hotel_folio_payment_attempts(reference),
 stripe_session_id text not null unique,
 stripe_intent_id text not null unique check(stripe_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 stripe_charge_id text not null unique check(stripe_charge_id ~ '^ch_[A-Za-z0-9]+$'),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 environment text not null check(environment in ('test','live')),
 captured_at timestamptz not null check(isfinite(captured_at)),
 observed_at timestamptz not null default now()
);
alter table public.hotel_folio_stripe_captures enable row level security;
revoke all on public.hotel_folio_stripe_captures from public,anon,authenticated,service_role;
grant select,insert on public.hotel_folio_stripe_captures to service_role;

-- A staff-approved service charge is explicitly a positive adjustment. Historical
-- adjustments without this evidence, reversals and refunds have no universal sign
-- contract; do not automatically collect against such a folio.
create function hotel_private.collectible_folio_due(p_property uuid,p_folio uuid,p_currency text)
returns bigint language plpgsql stable security invoker set search_path='' as $$
declare v_due numeric;
begin
 if p_currency is distinct from 'NGN' then return null;end if;
 if exists(
  select 1 from public.folio_entries e
  where e.property_id=p_property and e.folio_id=p_folio and (
   e.kind in ('refund','reversal')
   or (e.kind='adjustment' and not exists(
    select 1 from public.hotel_folio_service_charges s where s.id=e.source_id and s.property_id=e.property_id
      and s.folio_id=e.folio_id and s.amount_minor=e.amount_minor and s.currency=p_currency))
   or (e.kind='payment' and not exists(
    select 1 from public.payment_transactions t where t.id=e.source_id and t.property_id=e.property_id
     and t.folio_id=e.folio_id and t.amount_minor=e.amount_minor and t.currency=p_currency
     and t.status='verified' and t.verified_at is not null))
  )
 ) then return null;end if;
 select coalesce(sum(case when kind in ('room_charge','restaurant_charge','adjustment') then amount_minor::numeric
                          when kind='payment' then -amount_minor::numeric else 0 end),0)
 into v_due from public.folio_entries where property_id=p_property and folio_id=p_folio;
 if v_due<0 or v_due>100000000000 then return null;end if;
 return v_due::bigint;
end $$;
revoke all on function hotel_private.collectible_folio_due(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.collectible_folio_due(uuid,uuid,text) to service_role;

-- The approved service order ID is a stable idempotency key, not a price supplied
-- by a guest. Staff must confirm the actual delivered/approved service and price.
-- This definer is necessary because ordinary staff have read-only folio table grants.
create function public.hotel_post_approved_service_charge(
 p_property uuid,p_reservation uuid,p_order uuid,p_category text,p_amount bigint,p_approval text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_folio uuid;v_existing public.hotel_folio_service_charges%rowtype;
begin
 if v_actor is null or not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_order is null or p_amount is null or p_amount not between 1 and 100000000000 or
    p_category is null or p_category not in ('laundry','spa','retail','cosmetics','transport','event','recreation','facility_appointment','other_service') or
    p_approval is null or length(btrim(p_approval)) not between 10 and 500 then
  raise exception 'Invalid approved service charge' using errcode='22023';end if;
 select f.id into v_folio from public.folios f
 join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
 join public.properties p on p.id=r.property_id
 where f.property_id=p_property and f.reservation_id=p_reservation and r.status in ('confirmed','checked_in','checked_out')
 and r.currency='NGN' and p.currency=r.currency for update of f;
 if not found then raise exception 'Eligible stay folio not found' using errcode='22023';end if;
 select * into v_existing from public.hotel_folio_service_charges where id=p_order;
 if found then
  if v_existing.property_id is distinct from p_property or v_existing.folio_id is distinct from v_folio or
     v_existing.category is distinct from p_category or v_existing.amount_minor is distinct from p_amount or
     v_existing.approval_note is distinct from btrim(p_approval) then
   raise exception 'Conflicting approved service order' using errcode='22023';end if;
  if not exists(select 1 from public.folio_entries where property_id=p_property and folio_id=v_folio
   and kind='adjustment' and source_id=p_order and amount_minor=p_amount) then
   raise exception 'Approved service charge requires review' using errcode='22023';end if;
  return p_order;
 end if;
 if not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 insert into public.hotel_folio_service_charges(id,property_id,folio_id,category,amount_minor,currency,approval_note,approved_by)
 values(p_order,p_property,v_folio,p_category,p_amount,'NGN',btrim(p_approval),v_actor);
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
 values(p_property,v_folio,'adjustment',p_amount,'Approved service: '||p_category,p_order);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'folio.service_charge.approved','folio',v_folio,
  pg_catalog.jsonb_build_object('order_id',p_order,'category',p_category,'amount_minor',p_amount,'currency','NGN'));
 return p_order;
end $$;
revoke all on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) to authenticated;

-- Original booking credential is verified by the server; transferable read-only
-- codes and public payment references are not guest payment authorization.
create function hotel_private.folio_for_booking(p_property uuid,p_booking text)
returns uuid language sql stable security invoker set search_path='' as $$
 select f.id from public.hotel_checkout_sessions c
 join public.reservations r on r.property_id=c.property_id and r.id=c.reservation_id
 join public.properties p on p.id=r.property_id
 join public.folios f on f.property_id=r.property_id and f.reservation_id=r.id
 where c.property_id=p_property and c.reference=p_booking and c.status='verified'
 and r.status in ('confirmed','checked_in','checked_out') and r.currency='NGN' and p.currency=r.currency
$$;
revoke all on function hotel_private.folio_for_booking(uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.folio_for_booking(uuid,text) to service_role;

create function public.hotel_quote_folio_payment(p_property uuid,p_booking text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_active public.hotel_folio_payment_attempts%rowtype;
begin
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 select * into v_active from public.hotel_folio_payment_attempts
 where property_id=p_property and folio_id=v_folio and status in ('pending','initialized','manual_review')
 order by (status='manual_review') desc,created_at,reference limit 1;
 return pg_catalog.jsonb_build_object('currency','NGN','amountMinor',v_due,'reviewRequired',v_due is null,
  'activeReference',v_active.reference,'activeStatus',v_active.status);
end $$;
revoke all on function public.hotel_quote_folio_payment(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_folio_payment(uuid,text) to service_role;

create function public.hotel_open_folio_payment(p_property uuid,p_booking text,p_reference text,p_amount bigint,p_environment text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 if p_reference is null or p_reference !~ '^folio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
    p_amount is null or p_amount not between 1 and 100000000000 or
    p_environment is null or p_environment not in ('live','test') then
  raise exception 'Invalid folio payment' using errcode='22023';end if;
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 if hotel_private.folio_for_booking(p_property,p_booking) is distinct from v_folio then return null;end if;
 select * into v_attempt from public.hotel_folio_payment_attempts where reference=p_reference;
 if found then
  if v_attempt.property_id is distinct from p_property or v_attempt.folio_id is distinct from v_folio or
     v_attempt.amount_minor is distinct from p_amount or v_attempt.environment is distinct from p_environment then
   return pg_catalog.jsonb_build_object('state','conflict');end if;
  return pg_catalog.to_jsonb(v_attempt);
 end if;
 if exists(select 1 from public.hotel_folio_payment_attempts where property_id=p_property and folio_id=v_folio
   and status in ('pending','initialized','manual_review')) then return pg_catalog.jsonb_build_object('state','active_payment');end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 if v_due is null or v_due<>p_amount then return pg_catalog.jsonb_build_object('state','quote_changed');end if;
 insert into public.hotel_folio_payment_attempts(reference,property_id,folio_id,amount_minor,currency,environment,expires_at)
 values(p_reference,p_property,v_folio,p_amount,'NGN',p_environment,date_trunc('second',clock_timestamp())+interval '55 minutes')
 returning * into v_attempt;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) to service_role;

create function public.hotel_get_folio_payment(p_property uuid,p_booking text,p_reference text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pg_catalog.to_jsonb(a) from public.hotel_folio_payment_attempts a
 where a.property_id=p_property and a.reference=p_reference
 and a.folio_id=hotel_private.folio_for_booking(p_property,p_booking)
$$;
revoke all on function public.hotel_get_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_get_folio_payment(uuid,text,text) to service_role;

create function public.hotel_bind_folio_stripe_session(p_property uuid,p_reference text,p_session text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 select * into v_attempt from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or p_session is null or p_session !~ ('^cs_'||v_attempt.environment||'_[A-Za-z0-9]+$') or
    (v_attempt.stripe_session_id is not null and v_attempt.stripe_session_id<>p_session) then return null;end if;
 if v_attempt.stripe_session_id is null then
  if v_attempt.status<>'pending' then return null;end if;
  update public.hotel_folio_payment_attempts set stripe_session_id=p_session,status='initialized'
  where reference=p_reference returning * into v_attempt;
 end if;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_bind_folio_stripe_session(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_bind_folio_stripe_session(uuid,text,text) to service_role;

-- Only the server's independently retrieved expired/unpaid session can release
-- a payment attempt. Local clock expiry or a cancelled browser never releases it.
create function public.hotel_expire_folio_payment(p_property uuid,p_reference text,p_session text)
returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;
begin
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or a.stripe_session_id is distinct from p_session or p_session is null then return 'unknown';end if;
 if a.status='initialized' and not exists(select 1 from public.hotel_folio_stripe_captures where reference=p_reference) then
  update public.hotel_folio_payment_attempts set status='expired' where reference=p_reference;return 'expired';end if;
 return a.status;
end $$;
revoke all on function public.hotel_expire_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_expire_folio_payment(uuid,text,text) to service_role;

-- Capture evidence is committed even if the payment cannot be safely applied.
-- The payment transaction, folio credit, attempt and audit update are atomic.
create function public.hotel_settle_folio_stripe(
 p_property uuid,p_reference text,p_session text,p_intent text,p_charge text,
 p_amount bigint,p_currency text,p_environment text,p_captured timestamptz,p_unadjusted boolean
) returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;c public.hotel_folio_stripe_captures%rowtype;
 v_due bigint;v_tx uuid;v_folio uuid;
begin
 if p_intent is null or p_intent !~ '^pi_[A-Za-z0-9]+$' or p_charge is null or p_charge !~ '^ch_[A-Za-z0-9]+$' or
    p_captured is null or not isfinite(p_captured) or p_unadjusted is null then return 'manual_review';end if;
 select folio_id into v_folio from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference;
 if not found then return 'unknown';end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found then return 'unknown';end if;
 if p_session is null or a.stripe_session_id is distinct from p_session or a.amount_minor is distinct from p_amount or
    a.currency is distinct from p_currency or a.environment is distinct from p_environment then return 'manual_review';end if;
 -- Room and folio Checkout Sessions have disjoint metadata/reference scopes.
 if exists(select 1 from public.stripe_verified_charges where stripe_checkout_session_id=p_session or stripe_payment_intent_id=p_intent) then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end if;
 begin
  insert into public.hotel_folio_stripe_captures(reference,stripe_session_id,stripe_intent_id,stripe_charge_id,amount_minor,currency,environment,captured_at)
  values(p_reference,p_session,p_intent,p_charge,p_amount,p_currency,p_environment,p_captured) on conflict(reference) do nothing;
  select * into strict c from public.hotel_folio_stripe_captures where reference=p_reference;
  if c.stripe_session_id is distinct from p_session or c.stripe_intent_id is distinct from p_intent or
     c.stripe_charge_id is distinct from p_charge or c.amount_minor is distinct from p_amount or
     c.currency is distinct from p_currency or c.environment is distinct from p_environment or
     c.captured_at is distinct from p_captured then raise exception 'Conflicting provider evidence' using errcode='PZ001';end if;
 exception when unique_violation or sqlstate 'PZ001' then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end;
 if a.status='verified' then
  if not p_unadjusted then return 'manual_review';end if;
  if exists(select 1 from public.payment_transactions t join public.folio_entries e
   on e.property_id=t.property_id and e.folio_id=t.folio_id and e.kind='payment' and e.source_id=t.id and e.amount_minor=t.amount_minor
   where t.property_id=p_property and t.folio_id=v_folio and t.provider='stripe' and t.provider_reference=p_reference
     and t.amount_minor=p_amount and t.currency=p_currency and t.status='verified' and t.verified_at=p_captured) then return 'verified';end if;
  return 'manual_review';
 end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,p_currency);
 -- A declined/reduced obligation is not silently overpaid; an additional charge
 -- may leave a remaining balance after this explicitly authorized partial amount.
 if not p_unadjusted or a.status<>'initialized' or p_environment<>'live' or
    v_due is null or v_due<p_amount or exists(select 1 from public.hotel_folio_payment_attempts x
     where x.property_id=p_property and x.folio_id=v_folio and x.reference<>p_reference and x.status='manual_review') or not exists(
     select 1 from public.folios f join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
     where f.id=v_folio and f.property_id=p_property and r.status in ('confirmed','checked_in','checked_out') and r.currency=p_currency
    ) then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';end if;
 begin
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
  values(p_property,v_folio,'stripe',p_reference,p_amount,p_currency,'verified',p_captured)
  on conflict(provider,provider_reference) do nothing returning id into v_tx;
  if v_tx is null then raise exception 'Conflicting folio payment transaction' using errcode='PZ001';end if;
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(p_property,v_folio,'payment',p_amount,'Stripe folio payment',v_tx);
  update public.hotel_folio_payment_attempts set status='verified' where reference=p_reference;
  insert into public.audit_events(property_id,action,entity_type,entity_id,details)
  values(p_property,'payment.stripe_folio_settled','folio',v_folio,pg_catalog.jsonb_build_object('reference',p_reference,'amount_minor',p_amount,'currency',p_currency));
 exception when unique_violation or sqlstate 'PZ001' then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';
 end;
 return 'verified';
end $$;
revoke all on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) to service_role;

commit;
) or
       (environment='test' and stripe_session_id ~ '^cs_test_[A-Za-z0-9]+
);
create unique index hotel_folio_one_unresolved_payment
 on public.hotel_folio_payment_attempts(property_id,folio_id)
 where status in ('pending','initialized');
alter table public.hotel_folio_payment_attempts enable row level security;
revoke all on public.hotel_folio_payment_attempts from public,anon,authenticated,service_role;
grant select,insert,update on public.hotel_folio_payment_attempts to service_role;

create table public.hotel_folio_stripe_captures (
 reference text primary key references public.hotel_folio_payment_attempts(reference),
 stripe_session_id text not null unique,
 stripe_intent_id text not null unique check(stripe_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 stripe_charge_id text not null unique check(stripe_charge_id ~ '^ch_[A-Za-z0-9]+$'),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 environment text not null check(environment in ('test','live')),
 captured_at timestamptz not null check(isfinite(captured_at)),
 observed_at timestamptz not null default now()
);
alter table public.hotel_folio_stripe_captures enable row level security;
revoke all on public.hotel_folio_stripe_captures from public,anon,authenticated,service_role;
grant select,insert on public.hotel_folio_stripe_captures to service_role;

-- A staff-approved service charge is explicitly a positive adjustment. Historical
-- adjustments without this evidence, reversals and refunds have no universal sign
-- contract; do not automatically collect against such a folio.
create function hotel_private.collectible_folio_due(p_property uuid,p_folio uuid,p_currency text)
returns bigint language plpgsql stable security invoker set search_path='' as $$
declare v_due numeric;
begin
 if p_currency is distinct from 'NGN' then return null;end if;
 if exists(
  select 1 from public.folio_entries e
  where e.property_id=p_property and e.folio_id=p_folio and (
   e.kind in ('refund','reversal')
   or (e.kind='adjustment' and not exists(
    select 1 from public.hotel_folio_service_charges s where s.id=e.source_id and s.property_id=e.property_id
      and s.folio_id=e.folio_id and s.amount_minor=e.amount_minor and s.currency=p_currency))
   or (e.kind='payment' and not exists(
    select 1 from public.payment_transactions t where t.id=e.source_id and t.property_id=e.property_id
     and t.folio_id=e.folio_id and t.amount_minor=e.amount_minor and t.currency=p_currency
     and t.status='verified' and t.verified_at is not null))
  )
 ) then return null;end if;
 select coalesce(sum(case when kind in ('room_charge','restaurant_charge','adjustment') then amount_minor::numeric
                          when kind='payment' then -amount_minor::numeric else 0 end),0)
 into v_due from public.folio_entries where property_id=p_property and folio_id=p_folio;
 if v_due<0 or v_due>100000000000 then return null;end if;
 return v_due::bigint;
end $$;
revoke all on function hotel_private.collectible_folio_due(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.collectible_folio_due(uuid,uuid,text) to service_role;

-- The approved service order ID is a stable idempotency key, not a price supplied
-- by a guest. Staff must confirm the actual delivered/approved service and price.
-- This definer is necessary because ordinary staff have read-only folio table grants.
create function public.hotel_post_approved_service_charge(
 p_property uuid,p_reservation uuid,p_order uuid,p_category text,p_amount bigint,p_approval text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_folio uuid;v_existing public.hotel_folio_service_charges%rowtype;
begin
 if v_actor is null or not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_order is null or p_amount is null or p_amount not between 1 and 100000000000 or
    p_category is null or p_category not in ('laundry','spa','retail','cosmetics','transport','event','recreation','facility_appointment','other_service') or
    p_approval is null or length(btrim(p_approval)) not between 10 and 500 then
  raise exception 'Invalid approved service charge' using errcode='22023';end if;
 select f.id into v_folio from public.folios f
 join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
 join public.properties p on p.id=r.property_id
 where f.property_id=p_property and f.reservation_id=p_reservation and r.status in ('confirmed','checked_in','checked_out')
 and r.currency='NGN' and p.currency=r.currency for update of f;
 if not found then raise exception 'Eligible stay folio not found' using errcode='22023';end if;
 select * into v_existing from public.hotel_folio_service_charges where id=p_order;
 if found then
  if v_existing.property_id is distinct from p_property or v_existing.folio_id is distinct from v_folio or
     v_existing.category is distinct from p_category or v_existing.amount_minor is distinct from p_amount or
     v_existing.approval_note is distinct from btrim(p_approval) then
   raise exception 'Conflicting approved service order' using errcode='22023';end if;
  if not exists(select 1 from public.folio_entries where property_id=p_property and folio_id=v_folio
   and kind='adjustment' and source_id=p_order and amount_minor=p_amount) then
   raise exception 'Approved service charge requires review' using errcode='22023';end if;
  return p_order;
 end if;
 if not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 insert into public.hotel_folio_service_charges(id,property_id,folio_id,category,amount_minor,currency,approval_note,approved_by)
 values(p_order,p_property,v_folio,p_category,p_amount,'NGN',btrim(p_approval),v_actor);
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
 values(p_property,v_folio,'adjustment',p_amount,'Approved service: '||p_category,p_order);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'folio.service_charge.approved','folio',v_folio,
  pg_catalog.jsonb_build_object('order_id',p_order,'category',p_category,'amount_minor',p_amount,'currency','NGN'));
 return p_order;
end $$;
revoke all on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) to authenticated;

-- Original booking credential is verified by the server; transferable read-only
-- codes and public payment references are not guest payment authorization.
create function hotel_private.folio_for_booking(p_property uuid,p_booking text)
returns uuid language sql stable security invoker set search_path='' as $$
 select f.id from public.hotel_checkout_sessions c
 join public.reservations r on r.property_id=c.property_id and r.id=c.reservation_id
 join public.properties p on p.id=r.property_id
 join public.folios f on f.property_id=r.property_id and f.reservation_id=r.id
 where c.property_id=p_property and c.reference=p_booking and c.status='verified'
 and r.status in ('confirmed','checked_in','checked_out') and r.currency='NGN' and p.currency=r.currency
$$;
revoke all on function hotel_private.folio_for_booking(uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.folio_for_booking(uuid,text) to service_role;

create function public.hotel_quote_folio_payment(p_property uuid,p_booking text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_active public.hotel_folio_payment_attempts%rowtype;
begin
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 select * into v_active from public.hotel_folio_payment_attempts
 where property_id=p_property and folio_id=v_folio and status in ('pending','initialized','manual_review')
 order by (status='manual_review') desc,created_at,reference limit 1;
 return pg_catalog.jsonb_build_object('currency','NGN','amountMinor',v_due,'reviewRequired',v_due is null,
  'activeReference',v_active.reference,'activeStatus',v_active.status);
end $$;
revoke all on function public.hotel_quote_folio_payment(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_folio_payment(uuid,text) to service_role;

create function public.hotel_open_folio_payment(p_property uuid,p_booking text,p_reference text,p_amount bigint,p_environment text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 if p_reference is null or p_reference !~ '^folio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
    p_amount is null or p_amount not between 1 and 100000000000 or
    p_environment is null or p_environment not in ('live','test') then
  raise exception 'Invalid folio payment' using errcode='22023';end if;
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 if hotel_private.folio_for_booking(p_property,p_booking) is distinct from v_folio then return null;end if;
 select * into v_attempt from public.hotel_folio_payment_attempts where reference=p_reference;
 if found then
  if v_attempt.property_id is distinct from p_property or v_attempt.folio_id is distinct from v_folio or
     v_attempt.amount_minor is distinct from p_amount or v_attempt.environment is distinct from p_environment then
   return pg_catalog.jsonb_build_object('state','conflict');end if;
  return pg_catalog.to_jsonb(v_attempt);
 end if;
 if exists(select 1 from public.hotel_folio_payment_attempts where property_id=p_property and folio_id=v_folio
   and status in ('pending','initialized','manual_review')) then return pg_catalog.jsonb_build_object('state','active_payment');end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 if v_due is null or v_due<>p_amount then return pg_catalog.jsonb_build_object('state','quote_changed');end if;
 insert into public.hotel_folio_payment_attempts(reference,property_id,folio_id,amount_minor,currency,environment,expires_at)
 values(p_reference,p_property,v_folio,p_amount,'NGN',p_environment,date_trunc('second',clock_timestamp())+interval '55 minutes')
 returning * into v_attempt;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) to service_role;

create function public.hotel_get_folio_payment(p_property uuid,p_booking text,p_reference text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pg_catalog.to_jsonb(a) from public.hotel_folio_payment_attempts a
 where a.property_id=p_property and a.reference=p_reference
 and a.folio_id=hotel_private.folio_for_booking(p_property,p_booking)
$$;
revoke all on function public.hotel_get_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_get_folio_payment(uuid,text,text) to service_role;

create function public.hotel_bind_folio_stripe_session(p_property uuid,p_reference text,p_session text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 select * into v_attempt from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or p_session is null or p_session !~ ('^cs_'||v_attempt.environment||'_[A-Za-z0-9]+$') or
    (v_attempt.stripe_session_id is not null and v_attempt.stripe_session_id<>p_session) then return null;end if;
 if v_attempt.stripe_session_id is null then
  if v_attempt.status<>'pending' then return null;end if;
  update public.hotel_folio_payment_attempts set stripe_session_id=p_session,status='initialized'
  where reference=p_reference returning * into v_attempt;
 end if;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_bind_folio_stripe_session(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_bind_folio_stripe_session(uuid,text,text) to service_role;

-- Only the server's independently retrieved expired/unpaid session can release
-- a payment attempt. Local clock expiry or a cancelled browser never releases it.
create function public.hotel_expire_folio_payment(p_property uuid,p_reference text,p_session text)
returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;
begin
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or a.stripe_session_id is distinct from p_session or p_session is null then return 'unknown';end if;
 if a.status='initialized' and not exists(select 1 from public.hotel_folio_stripe_captures where reference=p_reference) then
  update public.hotel_folio_payment_attempts set status='expired' where reference=p_reference;return 'expired';end if;
 return a.status;
end $$;
revoke all on function public.hotel_expire_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_expire_folio_payment(uuid,text,text) to service_role;

-- Capture evidence is committed even if the payment cannot be safely applied.
-- The payment transaction, folio credit, attempt and audit update are atomic.
create function public.hotel_settle_folio_stripe(
 p_property uuid,p_reference text,p_session text,p_intent text,p_charge text,
 p_amount bigint,p_currency text,p_environment text,p_captured timestamptz,p_unadjusted boolean
) returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;c public.hotel_folio_stripe_captures%rowtype;
 v_due bigint;v_tx uuid;v_folio uuid;
begin
 if p_intent is null or p_intent !~ '^pi_[A-Za-z0-9]+$' or p_charge is null or p_charge !~ '^ch_[A-Za-z0-9]+$' or
    p_captured is null or not isfinite(p_captured) or p_unadjusted is null then return 'manual_review';end if;
 select folio_id into v_folio from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference;
 if not found then return 'unknown';end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found then return 'unknown';end if;
 if p_session is null or a.stripe_session_id is distinct from p_session or a.amount_minor is distinct from p_amount or
    a.currency is distinct from p_currency or a.environment is distinct from p_environment then return 'manual_review';end if;
 -- Room and folio Checkout Sessions have disjoint metadata/reference scopes.
 if exists(select 1 from public.stripe_verified_charges where stripe_checkout_session_id=p_session or stripe_payment_intent_id=p_intent) then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end if;
 begin
  insert into public.hotel_folio_stripe_captures(reference,stripe_session_id,stripe_intent_id,stripe_charge_id,amount_minor,currency,environment,captured_at)
  values(p_reference,p_session,p_intent,p_charge,p_amount,p_currency,p_environment,p_captured) on conflict(reference) do nothing;
  select * into strict c from public.hotel_folio_stripe_captures where reference=p_reference;
  if c.stripe_session_id is distinct from p_session or c.stripe_intent_id is distinct from p_intent or
     c.stripe_charge_id is distinct from p_charge or c.amount_minor is distinct from p_amount or
     c.currency is distinct from p_currency or c.environment is distinct from p_environment or
     c.captured_at is distinct from p_captured then raise exception 'Conflicting provider evidence' using errcode='PZ001';end if;
 exception when unique_violation or sqlstate 'PZ001' then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end;
 if a.status='verified' then
  if not p_unadjusted then return 'manual_review';end if;
  if exists(select 1 from public.payment_transactions t join public.folio_entries e
   on e.property_id=t.property_id and e.folio_id=t.folio_id and e.kind='payment' and e.source_id=t.id and e.amount_minor=t.amount_minor
   where t.property_id=p_property and t.folio_id=v_folio and t.provider='stripe' and t.provider_reference=p_reference
     and t.amount_minor=p_amount and t.currency=p_currency and t.status='verified' and t.verified_at=p_captured) then return 'verified';end if;
  return 'manual_review';
 end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,p_currency);
 -- A declined/reduced obligation is not silently overpaid; an additional charge
 -- may leave a remaining balance after this explicitly authorized partial amount.
 if not p_unadjusted or a.status<>'initialized' or p_environment<>'live' or
    v_due is null or v_due<p_amount or exists(select 1 from public.hotel_folio_payment_attempts x
     where x.property_id=p_property and x.folio_id=v_folio and x.reference<>p_reference and x.status='manual_review') or not exists(
     select 1 from public.folios f join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
     where f.id=v_folio and f.property_id=p_property and r.status in ('confirmed','checked_in','checked_out') and r.currency=p_currency
    ) then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';end if;
 begin
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
  values(p_property,v_folio,'stripe',p_reference,p_amount,p_currency,'verified',p_captured)
  on conflict(provider,provider_reference) do nothing returning id into v_tx;
  if v_tx is null then raise exception 'Conflicting folio payment transaction' using errcode='PZ001';end if;
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(p_property,v_folio,'payment',p_amount,'Stripe folio payment',v_tx);
  update public.hotel_folio_payment_attempts set status='verified' where reference=p_reference;
  insert into public.audit_events(property_id,action,entity_type,entity_id,details)
  values(p_property,'payment.stripe_folio_settled','folio',v_folio,pg_catalog.jsonb_build_object('reference',p_reference,'amount_minor',p_amount,'currency',p_currency));
 exception when unique_violation or sqlstate 'PZ001' then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';
 end;
 return 'verified';
end $$;
revoke all on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) to service_role;

commit;
)),
 check(status='pending' or stripe_session_id is not null)
);
create unique index hotel_folio_one_unresolved_payment
 on public.hotel_folio_payment_attempts(property_id,folio_id)
 where status in ('pending','initialized');
alter table public.hotel_folio_payment_attempts enable row level security;
revoke all on public.hotel_folio_payment_attempts from public,anon,authenticated,service_role;
grant select,insert,update on public.hotel_folio_payment_attempts to service_role;

create table public.hotel_folio_stripe_captures (
 reference text primary key references public.hotel_folio_payment_attempts(reference),
 stripe_session_id text not null unique,
 stripe_intent_id text not null unique check(stripe_intent_id ~ '^pi_[A-Za-z0-9]+$'),
 stripe_charge_id text not null unique check(stripe_charge_id ~ '^ch_[A-Za-z0-9]+$'),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 environment text not null check(environment in ('test','live')),
 captured_at timestamptz not null check(isfinite(captured_at)),
 observed_at timestamptz not null default now()
);
alter table public.hotel_folio_stripe_captures enable row level security;
revoke all on public.hotel_folio_stripe_captures from public,anon,authenticated,service_role;
grant select,insert on public.hotel_folio_stripe_captures to service_role;

-- A staff-approved service charge is explicitly a positive adjustment. Historical
-- adjustments without this evidence, reversals and refunds have no universal sign
-- contract; do not automatically collect against such a folio.
create function hotel_private.collectible_folio_due(p_property uuid,p_folio uuid,p_currency text)
returns bigint language plpgsql stable security invoker set search_path='' as $$
declare v_due numeric;
begin
 if p_currency is distinct from 'NGN' then return null;end if;
 if exists(
  select 1 from public.folio_entries e
  where e.property_id=p_property and e.folio_id=p_folio and (
   e.kind in ('refund','reversal')
   or (e.kind='adjustment' and not exists(
    select 1 from public.hotel_folio_service_charges s where s.id=e.source_id and s.property_id=e.property_id
      and s.folio_id=e.folio_id and s.amount_minor=e.amount_minor and s.currency=p_currency))
   or (e.kind='payment' and not exists(
    select 1 from public.payment_transactions t where t.id=e.source_id and t.property_id=e.property_id
     and t.folio_id=e.folio_id and t.amount_minor=e.amount_minor and t.currency=p_currency
     and t.status='verified' and t.verified_at is not null))
  )
 ) then return null;end if;
 select coalesce(sum(case when kind in ('room_charge','restaurant_charge','adjustment') then amount_minor::numeric
                          when kind='payment' then -amount_minor::numeric else 0 end),0)
 into v_due from public.folio_entries where property_id=p_property and folio_id=p_folio;
 if v_due<0 or v_due>100000000000 then return null;end if;
 return v_due::bigint;
end $$;
revoke all on function hotel_private.collectible_folio_due(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.collectible_folio_due(uuid,uuid,text) to service_role;

-- The approved service order ID is a stable idempotency key, not a price supplied
-- by a guest. Staff must confirm the actual delivered/approved service and price.
-- This definer is necessary because ordinary staff have read-only folio table grants.
create function public.hotel_post_approved_service_charge(
 p_property uuid,p_reservation uuid,p_order uuid,p_category text,p_amount bigint,p_approval text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_folio uuid;v_existing public.hotel_folio_service_charges%rowtype;
begin
 if v_actor is null or not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_order is null or p_amount is null or p_amount not between 1 and 100000000000 or
    p_category is null or p_category not in ('laundry','spa','retail','cosmetics','transport','event','recreation','facility_appointment','other_service') or
    p_approval is null or length(btrim(p_approval)) not between 10 and 500 then
  raise exception 'Invalid approved service charge' using errcode='22023';end if;
 select f.id into v_folio from public.folios f
 join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
 join public.properties p on p.id=r.property_id
 where f.property_id=p_property and f.reservation_id=p_reservation and r.status in ('confirmed','checked_in','checked_out')
 and r.currency='NGN' and p.currency=r.currency for update of f;
 if not found then raise exception 'Eligible stay folio not found' using errcode='22023';end if;
 select * into v_existing from public.hotel_folio_service_charges where id=p_order;
 if found then
  if v_existing.property_id is distinct from p_property or v_existing.folio_id is distinct from v_folio or
     v_existing.category is distinct from p_category or v_existing.amount_minor is distinct from p_amount or
     v_existing.approval_note is distinct from btrim(p_approval) then
   raise exception 'Conflicting approved service order' using errcode='22023';end if;
  if not exists(select 1 from public.folio_entries where property_id=p_property and folio_id=v_folio
   and kind='adjustment' and source_id=p_order and amount_minor=p_amount) then
   raise exception 'Approved service charge requires review' using errcode='22023';end if;
  return p_order;
 end if;
 if not public.has_staff_role(p_property,array['owner','manager','accountant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 insert into public.hotel_folio_service_charges(id,property_id,folio_id,category,amount_minor,currency,approval_note,approved_by)
 values(p_order,p_property,v_folio,p_category,p_amount,'NGN',btrim(p_approval),v_actor);
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
 values(p_property,v_folio,'adjustment',p_amount,'Approved service: '||p_category,p_order);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'folio.service_charge.approved','folio',v_folio,
  pg_catalog.jsonb_build_object('order_id',p_order,'category',p_category,'amount_minor',p_amount,'currency','NGN'));
 return p_order;
end $$;
revoke all on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text) to authenticated;

-- Original booking credential is verified by the server; transferable read-only
-- codes and public payment references are not guest payment authorization.
create function hotel_private.folio_for_booking(p_property uuid,p_booking text)
returns uuid language sql stable security invoker set search_path='' as $$
 select f.id from public.hotel_checkout_sessions c
 join public.reservations r on r.property_id=c.property_id and r.id=c.reservation_id
 join public.properties p on p.id=r.property_id
 join public.folios f on f.property_id=r.property_id and f.reservation_id=r.id
 where c.property_id=p_property and c.reference=p_booking and c.status='verified'
 and r.status in ('confirmed','checked_in','checked_out') and r.currency='NGN' and p.currency=r.currency
$$;
revoke all on function hotel_private.folio_for_booking(uuid,text) from public,anon,authenticated,service_role;
grant execute on function hotel_private.folio_for_booking(uuid,text) to service_role;

create function public.hotel_quote_folio_payment(p_property uuid,p_booking text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_active public.hotel_folio_payment_attempts%rowtype;
begin
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 select * into v_active from public.hotel_folio_payment_attempts
 where property_id=p_property and folio_id=v_folio and status in ('pending','initialized','manual_review')
 order by (status='manual_review') desc,created_at,reference limit 1;
 return pg_catalog.jsonb_build_object('currency','NGN','amountMinor',v_due,'reviewRequired',v_due is null,
  'activeReference',v_active.reference,'activeStatus',v_active.status);
end $$;
revoke all on function public.hotel_quote_folio_payment(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_folio_payment(uuid,text) to service_role;

create function public.hotel_open_folio_payment(p_property uuid,p_booking text,p_reference text,p_amount bigint,p_environment text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_folio uuid;v_due bigint;v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 if p_reference is null or p_reference !~ '^folio-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or
    p_amount is null or p_amount not between 1 and 100000000000 or
    p_environment is null or p_environment not in ('live','test') then
  raise exception 'Invalid folio payment' using errcode='22023';end if;
 v_folio:=hotel_private.folio_for_booking(p_property,p_booking);
 if v_folio is null then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 if hotel_private.folio_for_booking(p_property,p_booking) is distinct from v_folio then return null;end if;
 select * into v_attempt from public.hotel_folio_payment_attempts where reference=p_reference;
 if found then
  if v_attempt.property_id is distinct from p_property or v_attempt.folio_id is distinct from v_folio or
     v_attempt.amount_minor is distinct from p_amount or v_attempt.environment is distinct from p_environment then
   return pg_catalog.jsonb_build_object('state','conflict');end if;
  return pg_catalog.to_jsonb(v_attempt);
 end if;
 if exists(select 1 from public.hotel_folio_payment_attempts where property_id=p_property and folio_id=v_folio
   and status in ('pending','initialized','manual_review')) then return pg_catalog.jsonb_build_object('state','active_payment');end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,'NGN');
 if v_due is null or v_due<>p_amount then return pg_catalog.jsonb_build_object('state','quote_changed');end if;
 insert into public.hotel_folio_payment_attempts(reference,property_id,folio_id,amount_minor,currency,environment,expires_at)
 values(p_reference,p_property,v_folio,p_amount,'NGN',p_environment,date_trunc('second',clock_timestamp())+interval '55 minutes')
 returning * into v_attempt;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_open_folio_payment(uuid,text,text,bigint,text) to service_role;

create function public.hotel_get_folio_payment(p_property uuid,p_booking text,p_reference text)
returns jsonb language sql stable security invoker set search_path='' as $$
 select pg_catalog.to_jsonb(a) from public.hotel_folio_payment_attempts a
 where a.property_id=p_property and a.reference=p_reference
 and a.folio_id=hotel_private.folio_for_booking(p_property,p_booking)
$$;
revoke all on function public.hotel_get_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_get_folio_payment(uuid,text,text) to service_role;

create function public.hotel_bind_folio_stripe_session(p_property uuid,p_reference text,p_session text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_attempt public.hotel_folio_payment_attempts%rowtype;
begin
 select * into v_attempt from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or p_session is null or p_session !~ ('^cs_'||v_attempt.environment||'_[A-Za-z0-9]+$') or
    (v_attempt.stripe_session_id is not null and v_attempt.stripe_session_id<>p_session) then return null;end if;
 if v_attempt.stripe_session_id is null then
  if v_attempt.status<>'pending' then return null;end if;
  update public.hotel_folio_payment_attempts set stripe_session_id=p_session,status='initialized'
  where reference=p_reference returning * into v_attempt;
 end if;
 return pg_catalog.to_jsonb(v_attempt);
end $$;
revoke all on function public.hotel_bind_folio_stripe_session(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_bind_folio_stripe_session(uuid,text,text) to service_role;

-- Only the server's independently retrieved expired/unpaid session can release
-- a payment attempt. Local clock expiry or a cancelled browser never releases it.
create function public.hotel_expire_folio_payment(p_property uuid,p_reference text,p_session text)
returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;
begin
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found or a.stripe_session_id is distinct from p_session or p_session is null then return 'unknown';end if;
 if a.status='initialized' and not exists(select 1 from public.hotel_folio_stripe_captures where reference=p_reference) then
  update public.hotel_folio_payment_attempts set status='expired' where reference=p_reference;return 'expired';end if;
 return a.status;
end $$;
revoke all on function public.hotel_expire_folio_payment(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_expire_folio_payment(uuid,text,text) to service_role;

-- Capture evidence is committed even if the payment cannot be safely applied.
-- The payment transaction, folio credit, attempt and audit update are atomic.
create function public.hotel_settle_folio_stripe(
 p_property uuid,p_reference text,p_session text,p_intent text,p_charge text,
 p_amount bigint,p_currency text,p_environment text,p_captured timestamptz,p_unadjusted boolean
) returns text language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;c public.hotel_folio_stripe_captures%rowtype;
 v_due bigint;v_tx uuid;v_folio uuid;
begin
 if p_intent is null or p_intent !~ '^pi_[A-Za-z0-9]+$' or p_charge is null or p_charge !~ '^ch_[A-Za-z0-9]+$' or
    p_captured is null or not isfinite(p_captured) or p_unadjusted is null then return 'manual_review';end if;
 select folio_id into v_folio from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference;
 if not found then return 'unknown';end if;
 perform 1 from public.folios where property_id=p_property and id=v_folio for update;
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 if not found then return 'unknown';end if;
 if p_session is null or a.stripe_session_id is distinct from p_session or a.amount_minor is distinct from p_amount or
    a.currency is distinct from p_currency or a.environment is distinct from p_environment then return 'manual_review';end if;
 -- Room and folio Checkout Sessions have disjoint metadata/reference scopes.
 if exists(select 1 from public.stripe_verified_charges where stripe_checkout_session_id=p_session or stripe_payment_intent_id=p_intent) then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end if;
 begin
  insert into public.hotel_folio_stripe_captures(reference,stripe_session_id,stripe_intent_id,stripe_charge_id,amount_minor,currency,environment,captured_at)
  values(p_reference,p_session,p_intent,p_charge,p_amount,p_currency,p_environment,p_captured) on conflict(reference) do nothing;
  select * into strict c from public.hotel_folio_stripe_captures where reference=p_reference;
  if c.stripe_session_id is distinct from p_session or c.stripe_intent_id is distinct from p_intent or
     c.stripe_charge_id is distinct from p_charge or c.amount_minor is distinct from p_amount or
     c.currency is distinct from p_currency or c.environment is distinct from p_environment or
     c.captured_at is distinct from p_captured then raise exception 'Conflicting provider evidence' using errcode='PZ001';end if;
 exception when unique_violation or sqlstate 'PZ001' then
  if a.status<>'verified' then update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;end if;
  return 'manual_review';
 end;
 if a.status='verified' then
  if not p_unadjusted then return 'manual_review';end if;
  if exists(select 1 from public.payment_transactions t join public.folio_entries e
   on e.property_id=t.property_id and e.folio_id=t.folio_id and e.kind='payment' and e.source_id=t.id and e.amount_minor=t.amount_minor
   where t.property_id=p_property and t.folio_id=v_folio and t.provider='stripe' and t.provider_reference=p_reference
     and t.amount_minor=p_amount and t.currency=p_currency and t.status='verified' and t.verified_at=p_captured) then return 'verified';end if;
  return 'manual_review';
 end if;
 v_due:=hotel_private.collectible_folio_due(p_property,v_folio,p_currency);
 -- A declined/reduced obligation is not silently overpaid; an additional charge
 -- may leave a remaining balance after this explicitly authorized partial amount.
 if not p_unadjusted or a.status<>'initialized' or p_environment<>'live' or
    v_due is null or v_due<p_amount or exists(select 1 from public.hotel_folio_payment_attempts x
     where x.property_id=p_property and x.folio_id=v_folio and x.reference<>p_reference and x.status='manual_review') or not exists(
     select 1 from public.folios f join public.reservations r on r.property_id=f.property_id and r.id=f.reservation_id
     where f.id=v_folio and f.property_id=p_property and r.status in ('confirmed','checked_in','checked_out') and r.currency=p_currency
    ) then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';end if;
 begin
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
  values(p_property,v_folio,'stripe',p_reference,p_amount,p_currency,'verified',p_captured)
  on conflict(provider,provider_reference) do nothing returning id into v_tx;
  if v_tx is null then raise exception 'Conflicting folio payment transaction' using errcode='PZ001';end if;
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
  values(p_property,v_folio,'payment',p_amount,'Stripe folio payment',v_tx);
  update public.hotel_folio_payment_attempts set status='verified' where reference=p_reference;
  insert into public.audit_events(property_id,action,entity_type,entity_id,details)
  values(p_property,'payment.stripe_folio_settled','folio',v_folio,pg_catalog.jsonb_build_object('reference',p_reference,'amount_minor',p_amount,'currency',p_currency));
 exception when unique_violation or sqlstate 'PZ001' then
  update public.hotel_folio_payment_attempts set status='manual_review' where reference=p_reference;return 'manual_review';
 end;
 return 'verified';
end $$;
revoke all on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean) to service_role;

commit;
