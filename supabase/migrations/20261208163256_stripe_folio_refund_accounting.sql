-- Apply after stripe_folio_service_payments.sql through the integrated migration sequence.
-- Stripe-only; no Paystack changes. All provider evidence is immutable.
begin;
create table public.hotel_folio_refund_claims (
 reference text primary key references public.hotel_folio_stripe_captures(reference),
 id uuid not null unique,property_id uuid not null,folio_id uuid not null,
 owner_id uuid not null references auth.users(id),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 reason text not null check(length(btrim(reason)) between 10 and 500),
 claimed_at timestamptz not null default now(),
 foreign key(property_id,folio_id) references public.folios(property_id,id)
);
create table public.hotel_folio_adjustment_observations (
 id uuid primary key default gen_random_uuid(),
 reference text not null references public.hotel_folio_stripe_captures(reference),
 snapshot jsonb not null check(jsonb_typeof(snapshot)='object'),
 fingerprint text not null,
 observed_at timestamptz not null default now(),unique(reference,fingerprint)
);
create table public.hotel_folio_refund_records (
 id uuid primary key default gen_random_uuid(),
 reference text not null references public.hotel_folio_stripe_captures(reference),
 provider_refund_id text not null unique check(provider_refund_id ~ '^re_[A-Za-z0-9]+$'),
 amount_minor bigint not null check(amount_minor between 1 and 100000000000),
 currency text not null check(currency='NGN'),
 posted_to_folio boolean not null,
 observed_at timestamptz not null default now()
);
alter table public.hotel_folio_refund_claims enable row level security;
alter table public.hotel_folio_adjustment_observations enable row level security;
alter table public.hotel_folio_refund_records enable row level security;
revoke all on public.hotel_folio_refund_claims,public.hotel_folio_adjustment_observations,public.hotel_folio_refund_records from public,anon,authenticated,service_role;
grant select,insert on public.hotel_folio_refund_claims,public.hotel_folio_adjustment_observations,public.hotel_folio_refund_records to service_role;

-- Only the authenticated server may call this after verifying the owner's JWT
-- and live provider capture. Recheck role and exact recorded financial identity
-- in the same database transaction as the immutable one-time dispatch claim.
create function public.hotel_claim_folio_refund(
 p_property uuid,p_reference text,p_request uuid,p_owner uuid,p_amount bigint,p_reason text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;c public.hotel_folio_stripe_captures%rowtype;
 claim public.hotel_folio_refund_claims%rowtype;f uuid;
begin
 if p_request is null or p_owner is null or p_amount is null or p_amount<=0 or
    p_reason is null or length(btrim(p_reason)) not between 10 and 500 then
  raise exception 'Invalid refund approval' using errcode='22023';end if;
 if not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_owner and active and role='owner') then
  raise exception 'Owner required' using errcode='42501';end if;
 select folio_id into f from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference;
 if not found then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=f for update;
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 select * into claim from public.hotel_folio_refund_claims where reference=p_reference;
 if found then
  if claim.property_id=p_property and claim.id=p_request and claim.owner_id=p_owner and claim.amount_minor=p_amount and claim.reason=btrim(p_reason) then
   return jsonb_build_object('state','existing','claimId',claim.id);end if;
  return jsonb_build_object('state','conflict');
 end if;
 select * into c from public.hotel_folio_stripe_captures where reference=p_reference;
 if not found or a.status<>'verified' or a.environment<>'live' or c.environment<>'live' or c.currency<>a.currency or
    c.amount_minor<>a.amount_minor or c.stripe_session_id is distinct from a.stripe_session_id or p_amount>a.amount_minor or
    exists(select 1 from public.hotel_folio_adjustment_observations where reference=p_reference) or
    exists(select 1 from public.hotel_folio_payment_attempts x where x.property_id=p_property and x.folio_id=f and x.reference<>p_reference and x.status in ('pending','initialized','manual_review')) or
    not exists(select 1 from public.payment_transactions t join public.folio_entries e
     on e.property_id=t.property_id and e.folio_id=t.folio_id and e.source_id=t.id and e.kind='payment' and e.amount_minor=t.amount_minor
     where t.property_id=p_property and t.folio_id=f and t.provider='stripe' and t.provider_reference=p_reference and t.status='verified'
       and t.amount_minor=a.amount_minor and t.currency=a.currency and t.verified_at=c.captured_at) then
  return jsonb_build_object('state','review');end if;
 if not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_owner and active and role='owner') then
  raise exception 'Owner access changed' using errcode='42501';end if;
 insert into public.hotel_folio_refund_claims(reference,id,property_id,folio_id,owner_id,amount_minor,currency,reason)
 values(p_reference,p_request,p_property,f,p_owner,p_amount,a.currency,btrim(p_reason)) on conflict do nothing returning * into claim;
 if claim.id is null then return jsonb_build_object('state','conflict');end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,p_owner,'payment.folio_refund.claimed','folio',f,jsonb_build_object('reference',p_reference,'claim_id',claim.id,'amount_minor',p_amount,'currency',a.currency));
 return jsonb_build_object('state','claimed','claimId',claim.id);
end $$;
revoke all on function public.hotel_claim_folio_refund(uuid,text,uuid,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_claim_folio_refund(uuid,text,uuid,uuid,bigint,text) to service_role;

-- Only accept independently retrieved complete normalized provider lists. A
-- successful refund is an outflow, not a negative service charge; retain the
-- original gross receipt and append a distinct refund entry exactly once.
-- Disputes, failed/reversed refund observations and unposted captures require
-- accounting review. Do not infer a debt or remove an existing journal entry.
create function public.hotel_sync_folio_adjustments(
 p_property uuid,p_reference text,p_intent text,p_charge text,p_refunds jsonb,p_disputes jsonb,p_refunded_minor bigint
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.hotel_folio_payment_attempts%rowtype;c public.hotel_folio_stripe_captures%rowtype;
 rr public.hotel_folio_refund_records%rowtype;f uuid;v jsonb;v_amount bigint;v_status text;v_id text;
 gross numeric:=0;pending numeric:=0;posted boolean;record_count integer:=0;v_snapshot jsonb;v_hash text;
 v_existing_total numeric;v_conflict boolean:=false;
begin
 if p_refunds is null or jsonb_typeof(p_refunds)<>'array' or jsonb_array_length(p_refunds)>100 or
    p_disputes is null or jsonb_typeof(p_disputes)<>'array' or jsonb_array_length(p_disputes)>100 or
    p_refunded_minor is null or p_refunded_minor<0 then raise exception 'Invalid provider adjustment evidence' using errcode='22023';end if;
 select folio_id into f from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference;
 if not found then return null;end if;
 perform 1 from public.folios where property_id=p_property and id=f for update;
 select * into a from public.hotel_folio_payment_attempts where property_id=p_property and reference=p_reference for update;
 select * into c from public.hotel_folio_stripe_captures where reference=p_reference;
 if not found or a.environment<>'live' or c.environment<>'live' or c.stripe_intent_id is distinct from p_intent or
    c.stripe_charge_id is distinct from p_charge or c.currency<>a.currency or c.amount_minor<>a.amount_minor or
    c.stripe_session_id is distinct from a.stripe_session_id then
  raise exception 'Capture identity mismatch' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_refunds) x group by x->>'id' having count(*)>1) or
    exists(select 1 from jsonb_array_elements(p_disputes) x group by x->>'id' having count(*)>1) then
  raise exception 'Duplicate adjustment evidence' using errcode='22023';end if;
 for v in select value from jsonb_array_elements(p_refunds) loop
  if jsonb_typeof(v)<>'object' or coalesce(v->>'id','') !~ '^re_[A-Za-z0-9]+$' or
     coalesce(v->>'status','') not in ('succeeded','pending','requires_action','failed','canceled') or
     coalesce(v->>'amountMinor','') !~ '^[1-9][0-9]{0,11}$' then raise exception 'Invalid refund observation' using errcode='22023';end if;
  v_amount:=(v->>'amountMinor')::bigint;
  if v_amount>c.amount_minor then raise exception 'Invalid refund amount' using errcode='22023';end if;
  if v->>'status'='succeeded' then gross:=gross+v_amount;
  elsif v->>'status' in ('pending','requires_action') then pending:=pending+v_amount;end if;
 end loop;
 for v in select value from jsonb_array_elements(p_disputes) loop
  if jsonb_typeof(v)<>'object' or coalesce(v->>'id','') !~ '^du_[A-Za-z0-9]+$' or
     coalesce(v->>'status','') not in ('won','lost','warning_closed','prevented','needs_response','under_review','warning_needs_response','warning_under_review') or
     coalesce(v->>'amountMinor','') !~ '^[1-9][0-9]{0,11}$' or (v->>'amountMinor')::bigint>c.amount_minor then
   raise exception 'Invalid dispute observation' using errcode='22023';end if;
 end loop;
 if gross<>p_refunded_minor or gross+pending>c.amount_minor then raise exception 'Adjustment totals conflict' using errcode='22023';end if;
 -- Never use mutable provider metadata to decide whether a real outflow exists.
 -- Freeze on any nonempty provider history, including pending or failed refunds.
 if jsonb_array_length(p_refunds)>0 or jsonb_array_length(p_disputes)>0 then
  v_snapshot:=jsonb_build_object('refunds',p_refunds,'disputes',p_disputes,'refundedMinor',p_refunded_minor);
  v_hash:=md5(v_snapshot::text);
  insert into public.hotel_folio_adjustment_observations(reference,snapshot,fingerprint)
  values(p_reference,v_snapshot,v_hash) on conflict(reference,fingerprint) do nothing;
 end if;
 posted:=exists(select 1 from public.payment_transactions t join public.folio_entries e
  on e.property_id=t.property_id and e.folio_id=t.folio_id and e.source_id=t.id and e.kind='payment' and e.amount_minor=t.amount_minor
  where t.property_id=p_property and t.folio_id=f and t.provider='stripe' and t.provider_reference=p_reference and t.status in ('verified','refunded')
    and t.amount_minor=a.amount_minor and t.currency=a.currency and t.verified_at=c.captured_at);
 if a.status='verified' and not posted then
  return jsonb_build_object('state','review','refundedMinor',p_refunded_minor,'postedCount',0,'issue','missing_original_posting');end if;
 -- An already recorded success that disappears or changes state/amount is an
 -- exception requiring a compensating accounting decision; never overwrite it.
 if exists(select 1 from public.hotel_folio_refund_records r where r.reference=p_reference and
  not exists(select 1 from jsonb_array_elements(p_refunds) x where x->>'id'=r.provider_refund_id and x->>'status'='succeeded' and
    (x->>'amountMinor')::bigint=r.amount_minor)) then
  return jsonb_build_object('state','review','refundedMinor',p_refunded_minor,'postedCount',0,'issue','historical_refund_changed');end if;
 for v in select value from jsonb_array_elements(p_refunds) where value->>'status'='succeeded' loop
  v_id:=v->>'id';v_amount:=(v->>'amountMinor')::bigint;
  insert into public.hotel_folio_refund_records(reference,provider_refund_id,amount_minor,currency,posted_to_folio)
   values(p_reference,v_id,v_amount,c.currency,posted) on conflict(provider_refund_id) do nothing returning * into rr;
  if rr.id is null then
   select * into rr from public.hotel_folio_refund_records where provider_refund_id=v_id;
   if rr.reference is distinct from p_reference or rr.amount_minor is distinct from v_amount or rr.currency is distinct from c.currency or rr.posted_to_folio is distinct from posted then
    raise exception 'Conflicting refund identity' using errcode='22023';end if;
  else
   if posted then
    insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
     values(p_property,f,'refund',v_amount,'Verified Stripe refund',rr.id);
   end if;
   insert into public.audit_events(property_id,action,entity_type,entity_id,details)
    values(p_property,'payment.folio_refund.observed','folio',f,jsonb_build_object('reference',p_reference,'provider_refund_id',v_id,'amount_minor',v_amount,'currency',c.currency,'posted_to_folio',posted));
   record_count:=record_count+1;
  end if;
  if posted and not exists(select 1 from public.folio_entries where property_id=p_property and folio_id=f and kind='refund' and source_id=rr.id and amount_minor=v_amount) then
   raise exception 'Missing refund posting' using errcode='22023';end if;
 end loop;
 return jsonb_build_object('state',case when jsonb_array_length(p_disputes)>0 or pending>0 or not posted or
   jsonb_array_length(p_refunds)>0 then 'review' else 'unchanged' end,'refundedMinor',p_refunded_minor,
   'newRecords',record_count,'postedToFolio',posted);
end $$;
revoke all on function public.hotel_sync_folio_adjustments(uuid,text,text,text,jsonb,jsonb,bigint) from public,anon,authenticated,service_role;
grant execute on function public.hotel_sync_folio_adjustments(uuid,text,text,text,jsonb,jsonb,bigint) to service_role;

create or replace function hotel_private.collectible_folio_due(p_property uuid,p_folio uuid,p_currency text)
returns bigint language plpgsql stable security invoker set search_path='' as $$
declare v_due numeric;
begin
 if p_currency is distinct from 'NGN' then return null;end if;
 -- Refunds and disputes need a separate business-credit decision. Never
 -- automatically recharge refunded money or collect while a claim is uncertain.
 if exists(select 1 from public.hotel_folio_payment_attempts a
   where a.property_id=p_property and a.folio_id=p_folio and
    (exists(select 1 from public.hotel_folio_refund_claims c where c.reference=a.reference)
     or exists(select 1 from public.hotel_folio_adjustment_observations o where o.reference=a.reference))) then
  return null;end if;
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


commit;
