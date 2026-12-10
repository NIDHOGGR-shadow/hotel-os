begin;

-- Public room pricing can use independently stored dollar rates. Existing
-- room rates remain the system of record for NGN and staff-created bookings.
alter table public.room_types add column nightly_rate_usd_minor bigint
 check (nightly_rate_usd_minor between 200 and 3333333333);
grant select (nightly_rate_usd_minor) on public.room_types to service_role;

CREATE FUNCTION hotel_private.create_room_checkout(p_property uuid, p_room_type uuid, p_check_in date, p_check_out date, p_guests integer, p_name text, p_email text, p_phone text, p_reference text, p_currency text)
 RETURNS TABLE(reference text, amount_minor bigint, currency text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rate bigint; v_capacity integer; v_currency text;
  v_room uuid;v_guest uuid;v_reservation uuid;v_amount bigint;
begin
  if p_property is null or p_room_type is null or p_check_in is null or p_check_out is null
    or p_check_out <= p_check_in
    or p_check_out > p_check_in + 30 or p_guests<1 or p_guests>8
    or p_name is null or length(btrim(p_name)) not between 2 and 140
    or p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_reference !~ '^hotel-[a-f0-9-]{36}$'
    or length(coalesce(p_phone,''))>25 then
    raise exception 'Invalid checkout input' using errcode='22023';
  end if;
  if p_check_in < hotel_private.property_booking_today(p_property) then raise exception 'Invalid hotel-local stay dates' using errcode='22023';end if;
  select p.currency into v_currency from public.properties p where p.id=p_property;
  if v_currency is distinct from 'NGN' or p_currency is null or p_currency not in ('NGN','USD') then raise exception 'Unsupported property currency' using errcode='22023'; end if;
  select case p_currency when 'USD' then t.nightly_rate_usd_minor else t.nightly_rate_minor end,t.capacity into v_rate,v_capacity from public.room_types t
   where t.id=p_room_type and t.property_id=p_property and t.active=true;
  if v_rate is null or v_rate<=0 or p_guests>v_capacity then
    raise exception 'Room type unavailable' using errcode='22023';
  end if;

  -- Release expired unpaid holds using the same lock order as the payment webhook.
  perform public.hotel_expire_checkout_holds(p_property,250);

  select r.id into v_room from public.rooms r
   where r.property_id=p_property and r.room_type_id=p_room_type
     and r.active=true
     and not exists(
      select 1 from public.reservations b
       where b.room_id=r.id and b.status in ('payment_pending','confirmed','checked_in')
         and b.check_in<p_check_out and b.check_out>p_check_in
     )
   order by r.room_number
   for update of r skip locked
   limit 1;
  if v_room is null then
    raise exception 'No available room for these dates' using errcode='P0001';
  end if;
  v_amount:=v_rate*(p_check_out-p_check_in);
  if v_amount<=0 or v_amount>100000000000 or (p_currency='USD' and v_amount<200) then
    raise exception 'Invalid room charge' using errcode='22023';
  end if;
  insert into public.guests(property_id,full_name,email,phone)
    values(p_property,btrim(p_name),lower(btrim(p_email)),nullif(btrim(coalesce(p_phone,'')),''))
    returning id into v_guest;
  insert into public.reservations(
    property_id,guest_id,room_type_id,room_id,check_in,check_out,status,
    nightly_rate_minor,total_minor,currency,request_key
  ) values(
    p_property,v_guest,p_room_type,v_room,p_check_in,p_check_out,'payment_pending',
    v_rate,v_amount,p_currency,gen_random_uuid()
  ) returning id into v_reservation;
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency)
    values(p_reference,p_property,v_reservation,v_amount,p_currency);
  return query select p_reference,v_amount,p_currency;
end $function$;

revoke all on function hotel_private.create_room_checkout(uuid,uuid,date,date,integer,text,text,text,text,text)
 from public,anon,authenticated,service_role;

create or replace function public.hotel_create_checkout(
 p_property uuid,p_room_type uuid,p_check_in date,p_check_out date,p_guests integer,
 p_name text,p_email text,p_phone text,p_reference text
) returns table(reference text,amount_minor bigint,currency text)
language sql security definer set search_path='' as $$
 select * from hotel_private.create_room_checkout(
  p_property,p_room_type,p_check_in,p_check_out,p_guests,p_name,p_email,p_phone,p_reference,'NGN'
 );
$$;

create function public.hotel_public_usd_availability(p_property uuid,p_check_in date,p_check_out date,p_guests integer)
returns table(id uuid,name text,capacity integer,nightly_rate_minor bigint,available_rooms bigint)
language sql security definer set search_path='' as $$
 select a.id,a.name,a.capacity,t.nightly_rate_usd_minor,a.available_rooms
 from public.hotel_public_availability(p_property,p_check_in,p_check_out,p_guests) a
 join public.room_types t on t.property_id=p_property and t.id=a.id and t.active
 where t.nightly_rate_usd_minor is not null
 order by t.nightly_rate_usd_minor,a.name;
$$;
revoke all on function public.hotel_public_usd_availability(uuid,date,date,integer) from public,anon,authenticated;
grant execute on function public.hotel_public_usd_availability(uuid,date,date,integer) to service_role;

create function public.hotel_create_usd_quoted_checkout(
 p_property uuid,p_room_type uuid,p_check_in date,p_check_out date,p_guests integer,
 p_name text,p_email text,p_phone text,p_reference text,p_quoted_rate_minor bigint
) returns table(reference text,amount_minor bigint,currency text)
language plpgsql security definer set search_path='' as $$
declare v_rate bigint;
begin
 select t.nightly_rate_usd_minor into v_rate from public.room_types t
 where t.property_id=p_property and t.id=p_room_type and t.active for share of t;
 if v_rate is null or p_quoted_rate_minor is distinct from v_rate then
  raise exception 'Room price changed' using errcode='P0001';
 end if;
 return query select * from hotel_private.create_room_checkout(
  p_property,p_room_type,p_check_in,p_check_out,p_guests,p_name,p_email,p_phone,p_reference,'USD'
 );
end;
$$;
revoke all on function public.hotel_create_usd_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint)
 from public,anon,authenticated;
grant execute on function public.hotel_create_usd_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint) to service_role;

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
  or p_currency not in ('NGN','USD') or v_charge.environment not in ('test','live')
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

create or replace function hotel_private.queue_verified_room_receipt(p_property uuid,p_reference text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype;v_email text;v_provider text;v_paid_at timestamptz;
begin
 select * into v_session from public.hotel_checkout_sessions
  where property_id=p_property and reference=p_reference and status='verified';
 if not found or v_session.currency not in ('NGN','USD') or v_session.paid_at is null or
    v_session.paid_at<=clock_timestamp()-interval '23 hours' then return null;end if;
 select lower(btrim(g.email)) into v_email from public.reservations r join public.guests g
  on g.property_id=r.property_id and g.id=r.guest_id
  where r.property_id=p_property and r.id=v_session.reservation_id and r.status in ('confirmed','checked_in');
 if v_email is null or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then return null;end if;
 v_provider:=coalesce(v_session.payment_provider,'paystack');
 if v_provider='stripe' then
  select paid_at into v_paid_at from public.stripe_verified_charges where reference=p_reference and environment='live'
   and stripe_checkout_session_id=v_session.provider_session_id and amount_minor=v_session.amount_minor and currency=v_session.currency;
 else
  select paid_at into v_paid_at from public.paystack_verified_charges where reference=p_reference and environment='live'
   and amount_minor=v_session.amount_minor and currency=v_session.currency;
 end if;
 if v_paid_at is distinct from v_session.paid_at or not hotel_private.room_payment_finance_matches(p_property,v_session.reservation_id,v_provider,p_reference,v_session.amount_minor,v_session.currency) then return null;end if;
 return hotel_private.enqueue_notification(p_property,'receipt:'||p_reference,'booking_receipt',
  pg_catalog.jsonb_build_object('reference',p_reference,'amountMinor',v_session.amount_minor,'to',v_email,'isDemo',false)
  || case when v_session.currency='USD' then pg_catalog.jsonb_build_object('currency','USD') else '{}'::jsonb end,
  v_paid_at+interval '23 hours');
end $$;
revoke all on function hotel_private.queue_verified_room_receipt(uuid,text) from public,anon,authenticated,service_role;

-- Historical requests are all NGN. Keep future approvals in the currency
-- of the original reservation, including when the storefront is changed back.
alter table public.reservation_change_requests add column currency text not null default 'NGN'
 check(currency in ('NGN','USD'));

create or replace function hotel_private.request_reservation_change(
 p_property uuid,p_reservation uuid,p_request_key uuid,p_kind text,p_reason text,
 p_replacement_check_in date,p_replacement_check_out date,p_actor uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_booking public.reservations%rowtype;
 v_existing public.reservation_change_requests%rowtype;
 v_policy public.reservation_change_policies%rowtype;
 v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
 v_now timestamptz:=clock_timestamp();v_arrival timestamptz;v_expiry timestamptz;v_cutoff integer;
 v_rate bigint;v_total bigint;v_refund bigint:=0;
begin
 if p_reservation is null or p_request_key is null or p_kind is null or p_kind not in ('cancel','reschedule','no_show') or
    p_reason is null or length(btrim(p_reason)) not between 10 and 1000 or
    (p_kind='reschedule' and (p_replacement_check_in is null or p_replacement_check_out is null or p_replacement_check_out<=p_replacement_check_in or p_replacement_check_out-p_replacement_check_in>30)) or
    (p_kind<>'reschedule' and (p_replacement_check_in is not null or p_replacement_check_out is not null)) then
   raise exception 'Invalid reservation change request' using errcode='22023';
 end if;
 select * into v_booking from public.reservations where property_id=p_property and id=p_reservation for update;
 if not found then raise exception 'Reservation not found' using errcode='22023';end if;
 select * into v_existing from public.reservation_change_requests where property_id=p_property and id=p_request_key;
 if found then
  if v_existing.reservation_id is distinct from p_reservation or v_existing.requested_by is distinct from p_actor or
     v_existing.kind is distinct from p_kind or v_existing.reason is distinct from btrim(p_reason) or
     v_existing.replacement_check_in is distinct from p_replacement_check_in or v_existing.replacement_check_out is distinct from p_replacement_check_out then
   raise exception 'Conflicting reservation request key' using errcode='23505';
  end if;
  return p_request_key;
 end if;
 if v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency not in ('NGN','USD') then
  raise exception 'Only a confirmed reservation in a supported currency can be changed' using errcode='22023';
 end if;
 select * into v_snapshot from hotel_private.reservation_policy_snapshots where property_id=p_property and reservation_id=p_reservation;
 if not found then raise exception 'No original policy snapshot; manual review required' using errcode='22023';end if;
 select * into strict v_policy from public.reservation_change_policies where property_id=p_property and version=v_snapshot.policy_version;
 v_now:=clock_timestamp();
 v_arrival:=(v_booking.check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone;
 if p_kind='no_show' then
  if v_now<v_arrival then raise exception 'Cannot request no-show before scheduled arrival' using errcode='22023';end if;
  v_expiry:=v_now+make_interval(mins=>v_policy.response_minutes);
 else
  v_cutoff:=case when p_kind='cancel' then v_policy.cancellation_notice_minutes else v_policy.reschedule_notice_minutes end;
  if v_now>v_arrival-make_interval(mins=>v_cutoff) or v_now>=v_arrival then
   raise exception 'Outside the original reservation change window' using errcode='22023';
  end if;
  v_expiry:=least(v_arrival,v_now+make_interval(mins=>v_policy.response_minutes));
 end if;
 if p_kind='reschedule' then
  if p_replacement_check_in<(v_now at time zone v_snapshot.property_timezone)::date or
     (p_replacement_check_in=v_booking.check_in and p_replacement_check_out=v_booking.check_out) or
     (p_replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
   raise exception 'Invalid replacement stay' using errcode='22023';
  end if;
  select case v_booking.currency when 'USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate is null or v_rate<=0 or v_rate>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
  v_total:=v_rate*(p_replacement_check_out-p_replacement_check_in);
  if v_total>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
 elsif p_kind='cancel' then
  -- Booked-price policy estimate, NOT a captured-payment refund entitlement.
  v_refund:=floor(v_booking.total_minor::numeric*v_policy.cancellation_refund_bps/10000)::bigint;
 end if;
 update public.reservation_change_requests set status='expired',outcome_reason='Response deadline elapsed'
  where property_id=p_property and reservation_id=p_reservation and status='pending' and expires_at<=v_now;
 if exists(select 1 from public.reservation_change_requests where property_id=p_property and reservation_id=p_reservation and status in ('pending','executing')) then
  raise exception 'A reservation change already awaits review' using errcode='23505';
 end if;
 insert into public.reservation_change_requests(property_id,id,reservation_id,policy_version,requested_by,kind,reason,
 original_room_id,original_check_in,original_check_out,original_rate_minor,original_total_minor,original_updated_at,
 replacement_check_in,replacement_check_out,replacement_rate_minor,replacement_total_minor,refund_estimate_minor,financial_review_required,created_at,expires_at,currency)
 values(p_property,p_request_key,p_reservation,v_snapshot.policy_version,p_actor,p_kind,btrim(p_reason),
 v_booking.room_id,v_booking.check_in,v_booking.check_out,v_booking.nightly_rate_minor,v_booking.total_minor,v_booking.updated_at,
 p_replacement_check_in,p_replacement_check_out,v_rate,v_total,v_refund,
 (p_kind in ('cancel','no_show') and v_booking.total_minor>0) or (p_kind='reschedule' and v_total<>v_booking.total_minor),
 v_now,v_expiry,v_booking.currency);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,p_actor,'reservation.change_requested','reservation',p_reservation,jsonb_build_object('request_id',p_request_key,'source',case when p_actor is null then 'guest_checkout' else 'staff' end,'kind',p_kind,'policy_version',v_snapshot.policy_version,'expires_at',v_expiry));
 return p_request_key;
end $$;
revoke all on function hotel_private.request_reservation_change(uuid,uuid,uuid,text,text,date,date,uuid)
 from public,anon,authenticated,service_role;

create or replace function public.hotel_decide_reservation_change_before_guest_price_consent(
 p_property uuid,p_request uuid,p_approve boolean,p_note text
) returns text language plpgsql security definer set search_path='' as $$
declare
 v_request public.reservation_change_requests%rowtype;v_booking public.reservations%rowtype;
 v_reservation uuid;v_room uuid;v_rate bigint;v_now timestamptz;
 v_policy public.reservation_change_policies%rowtype;v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
 v_outcome text;v_reason text;v_decision text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_request is null or p_approve is null or p_note is null or length(btrim(p_note)) not between 10 and 1000 then raise exception 'Invalid reservation decision' using errcode='22023';end if;
 v_decision:=case when p_approve then 'approve' else 'decline' end;
 select reservation_id into v_reservation from public.reservation_change_requests where property_id=p_property and id=p_request;
 if not found then raise exception 'Reservation change request not found' using errcode='22023';end if;
 select * into strict v_booking from public.reservations where property_id=p_property and id=v_reservation for update;
 select * into strict v_request from public.reservation_change_requests where property_id=p_property and id=p_request for update;
 if v_request.status<>'pending' then
  if v_request.status='expired' then return 'expired';end if;
  if v_request.decision=v_decision and v_request.decision_note=btrim(p_note) then return v_request.status;end if;
  raise exception 'Reservation decision already recorded' using errcode='23505';
 end if;
 v_now:=clock_timestamp();
 if v_now>=v_request.expires_at then
  update public.reservation_change_requests set status='expired',outcome_reason='Response deadline elapsed' where property_id=p_property and id=p_request;
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,auth.uid(),'reservation.change_expired','reservation',v_reservation,jsonb_build_object('request_id',p_request));
  return 'expired';
 end if;
 if not p_approve then
  v_outcome:='declined';v_reason:='Hotel declined request';
 elsif v_booking.status<>'confirmed' or v_booking.updated_at is distinct from v_request.original_updated_at or
       v_booking.room_id is distinct from v_request.original_room_id or v_booking.check_in<>v_request.original_check_in or v_booking.check_out<>v_request.original_check_out or
       v_booking.total_minor<>v_request.original_total_minor or v_booking.nightly_rate_minor<>v_request.original_rate_minor or v_booking.currency is distinct from v_request.currency then
  v_outcome:='review_required';v_reason:='Original reservation changed';
 elsif v_request.kind in ('cancel','no_show') and exists(
  select 1 from public.hotel_checkout_sessions s join public.hotel_receipt_redemptions d
    on d.reference=s.reference and d.property_id=s.property_id
  where s.property_id=p_property and s.reservation_id=v_reservation
 ) then
  v_outcome:='review_required';v_reason:='Receipt already redeemed; manual review required';
 elsif v_request.kind='reschedule' then
  select * into strict v_snapshot from hotel_private.reservation_policy_snapshots where property_id=p_property and reservation_id=v_reservation;
  select * into strict v_policy from public.reservation_change_policies where property_id=p_property and version=v_request.policy_version;
  if (v_request.replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
   v_outcome:='review_required';v_reason:='Replacement arrival has passed';
  else
   select case v_request.currency when 'USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active for share;
   if not found or v_rate is distinct from v_request.replacement_rate_minor then
    v_outcome:='review_required';v_reason:='Replacement price changed';
   elsif v_request.replacement_total_minor<>v_booking.total_minor then
    v_outcome:='review_required';v_reason:='Price difference requires separate financial approval';
   else
    select r.id into v_room from public.rooms r
    where r.property_id=p_property and r.room_type_id=v_booking.room_type_id and r.active and r.condition<>'maintenance'
      and not exists(select 1 from public.reservations b where b.property_id=p_property and b.room_id=r.id and b.id<>v_reservation
        and b.status in ('payment_pending','confirmed','checked_in') and b.check_in<v_request.replacement_check_out and b.check_out>v_request.replacement_check_in)
    order by (r.id=v_booking.room_id) desc,r.room_number for update of r skip locked limit 1;
    if v_room is null then v_outcome:='review_required';v_reason:='Replacement room unavailable';end if;
   end if;
  end if;
 end if;
 if v_outcome is null then
  -- This subtransaction rolls back the executing claim and any booking update
  -- on a real exclusion/unique conflict. The old stay is never released first.
  begin
   update public.reservation_change_requests set status='executing',decision='approve',decided_by=auth.uid(),decided_at=v_now,
       decision_note=btrim(p_note),replacement_room_id=v_room where property_id=p_property and id=p_request;
   if v_request.kind='reschedule' then
    update public.reservations set room_id=v_room,check_in=v_request.replacement_check_in,check_out=v_request.replacement_check_out,
      nightly_rate_minor=v_request.replacement_rate_minor,updated_at=clock_timestamp() where property_id=p_property and id=v_reservation;
   else
    update public.reservations set status=case when v_request.kind='cancel' then 'cancelled' else 'no_show' end,updated_at=clock_timestamp()
      where property_id=p_property and id=v_reservation;
   end if;
   update public.reservation_change_requests set status='executed',executed_at=clock_timestamp(),outcome_reason='Approved reservation change applied'
      where property_id=p_property and id=p_request;
   v_outcome:='executed';v_reason:='Approved reservation change applied';
  exception when exclusion_violation or unique_violation then
   v_outcome:='review_required';v_reason:='Replacement inventory conflict';
  end;
 end if;
 if v_outcome<>'executed' then
  update public.reservation_change_requests set status=v_outcome,decision=v_decision,decided_by=auth.uid(),decided_at=v_now,
      decision_note=btrim(p_note),outcome_reason=v_reason where property_id=p_property and id=p_request;
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'reservation.change_decided','reservation',v_reservation,jsonb_build_object('request_id',p_request,'decision',v_decision,'status',v_outcome,'outcome',v_reason,'refund_automatic',false,'financial_review_required',v_request.financial_review_required));
 return v_outcome;
end $$;
create or replace function public.hotel_quote_guest_reschedule(
  p_property uuid,p_reference text,p_replacement_check_in date,p_replacement_check_out date
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_reservation uuid;v_booking public.reservations%rowtype;
  v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
  v_policy public.reservation_change_policies%rowtype;
  v_now timestamptz:=clock_timestamp();v_arrival timestamptz;v_cutoff integer;
  v_rate bigint;v_nights integer;v_total bigint;
begin
  if p_property is null or p_reference is null
     or p_reference !~ '^hotel-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or p_replacement_check_in is null or p_replacement_check_out is null
     or p_replacement_check_out<=p_replacement_check_in
     or p_replacement_check_out-p_replacement_check_in>30 then
    raise exception 'Invalid replacement quote request' using errcode='22023';
  end if;
  select reservation_id into v_reservation from public.hotel_checkout_sessions
    where property_id=p_property and reference=p_reference and status='verified';
  if v_reservation is null then raise exception 'Stay unavailable' using errcode='42501';end if;
  select * into v_booking from public.reservations where property_id=p_property and id=v_reservation;
  if not found or v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency not in ('NGN','USD') then
    raise exception 'Only a confirmed reservation in a supported currency can be rescheduled' using errcode='22023';
  end if;
  select * into v_snapshot from hotel_private.reservation_policy_snapshots
    where property_id=p_property and reservation_id=v_reservation;
  if not found then raise exception 'No original policy snapshot; manual review required' using errcode='22023';end if;
  select * into strict v_policy from public.reservation_change_policies
    where property_id=p_property and version=v_snapshot.policy_version;
  v_arrival:=(v_booking.check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone;
  v_cutoff:=v_policy.reschedule_notice_minutes;
  if v_now>v_arrival-make_interval(mins=>v_cutoff) or v_now>=v_arrival then
    raise exception 'Outside the original reservation change window' using errcode='22023';
  end if;
  if p_replacement_check_in<(v_now at time zone v_snapshot.property_timezone)::date
     or (p_replacement_check_in=v_booking.check_in and p_replacement_check_out=v_booking.check_out)
     or (p_replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
    raise exception 'Invalid replacement stay' using errcode='22023';
  end if;
  select case v_booking.currency when 'USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types
    where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate is null or v_rate<=0 or v_rate>100000000000 then
    raise exception 'Replacement quote unavailable' using errcode='22023';
  end if;
  v_nights:=p_replacement_check_out-p_replacement_check_in;
  v_total:=v_rate*v_nights;
  if v_total>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
  return jsonb_build_object(
    'currency',v_booking.currency,'originalTotalMinor',v_booking.total_minor,
    'replacementTotalMinor',v_total,'differenceMinor',v_total-v_booking.total_minor,
    'nightlyRateMinor',v_rate,'nights',v_nights
  );
end $$;
revoke all on function public.hotel_quote_guest_reschedule(uuid,text,date,date)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_guest_reschedule(uuid,text,date,date) to service_role;

create or replace function hotel_private.guard_room_redemption() returns trigger
language plpgsql security definer set search_path='' as $room_redemption$
declare v_session public.hotel_checkout_sessions%rowtype;v_booking public.reservations%rowtype;
begin
 if new.reference not like 'hotel-%' then return new;end if;
 -- Lock the matching active membership until the attendance transaction ends.
 -- Revocation or a role change cannot slip between this check and insertion.
 perform 1 from public.staff_memberships where property_id=new.property_id and user_id=new.staff_user_id
  and active and role in ('owner','manager','front_desk') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_session from public.hotel_checkout_sessions where property_id=new.property_id and reference=new.reference;
 if not found or v_session.status<>'verified' or v_session.currency not in ('NGN','USD') then raise exception 'Room payment is not verified' using errcode='22023';end if;
 select * into v_booking from public.reservations where property_id=new.property_id and id=v_session.reservation_id for update;
 if not found or v_booking.status not in ('confirmed','checked_in') or v_booking.currency is distinct from v_session.currency or v_booking.total_minor<>v_session.amount_minor then
  raise exception 'Reservation no longer authorizes room fulfillment' using errcode='22023';
 end if;
 return new;
end $room_redemption$;
revoke all on function hotel_private.guard_room_redemption() from public,anon,authenticated,service_role;
-- NGN restaurant prices require a separate order when the room folio is in USD.
create function hotel_private.guard_room_folio_currency() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.kind='restaurant_charge' and exists(
  select 1 from public.folios f join public.reservations r
   on r.property_id=f.property_id and r.id=f.reservation_id
  where f.property_id=new.property_id and f.id=new.folio_id and r.currency='USD'
 ) then
  raise exception 'Pay the NGN restaurant order separately from the USD room folio' using errcode='22023';
 end if;
 return new;
end $$;
revoke all on function hotel_private.guard_room_folio_currency() from public,anon,authenticated,service_role;
create trigger room_folio_currency_guard before insert or update on public.folio_entries
 for each row execute function hotel_private.guard_room_folio_currency();

commit;
