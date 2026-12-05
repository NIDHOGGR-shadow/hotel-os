-- A guest must see and accept the exact server-calculated replacement room
-- total before requesting a reschedule. Hotel approval is still mandatory.
alter table public.reservation_change_requests
  add column guest_consented_replacement_total_minor bigint,
  add column guest_price_consented_at timestamptz,
  add constraint reservation_guest_price_consent_pair check (
    (guest_consented_replacement_total_minor is null)=(guest_price_consented_at is null)
    and (guest_consented_replacement_total_minor is null or guest_consented_replacement_total_minor>0)
  );

-- Protect pending guest requests created before this consent gate. The prior
-- decision implementation remains the canonical path for all other outcomes.
alter function public.hotel_decide_reservation_change(uuid,uuid,boolean,text)
  rename to hotel_decide_reservation_change_before_guest_price_consent;
revoke all on function public.hotel_decide_reservation_change_before_guest_price_consent(uuid,uuid,boolean,text)
  from public,anon,authenticated,service_role;
create function public.hotel_decide_reservation_change(
  p_property uuid,p_request uuid,p_approve boolean,p_note text
) returns text language plpgsql security definer set search_path='' as $$
declare v_request public.reservation_change_requests%rowtype;v_now timestamptz:=clock_timestamp();
begin
  if not public.has_staff_role(p_property,array['owner','manager']) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if p_request is null or p_approve is null or p_note is null or length(btrim(p_note)) not between 10 and 1000 then
    raise exception 'Invalid reservation decision' using errcode='22023';
  end if;
  select * into v_request from public.reservation_change_requests
    where property_id=p_property and id=p_request for update;
  if not found then raise exception 'Reservation change request not found' using errcode='22023';end if;
  if p_approve and v_request.status='pending' and v_now<v_request.expires_at
     and v_request.kind='reschedule' and v_request.requested_by is null
     and (v_request.guest_consented_replacement_total_minor is distinct from v_request.replacement_total_minor
       or v_request.guest_price_consented_at is null) then
    update public.reservation_change_requests set status='review_required',decision='approve',
      decided_by=auth.uid(),decided_at=v_now,decision_note=btrim(p_note),
      outcome_reason='Guest price consent is missing or does not match the quoted amount'
      where property_id=p_property and id=p_request;
    insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
      values(p_property,auth.uid(),'reservation.change_decided','reservation',v_request.reservation_id,
        jsonb_build_object('request_id',p_request,'decision','approve','status','review_required',
          'outcome','Guest price consent is missing or does not match the quoted amount',
          'guest_price_consent_valid',false,'refund_automatic',false));
    return 'review_required';
  end if;
  return public.hotel_decide_reservation_change_before_guest_price_consent(p_property,p_request,p_approve,p_note);
end $$;
revoke all on function public.hotel_decide_reservation_change(uuid,uuid,boolean,text)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_reservation_change(uuid,uuid,boolean,text) to authenticated;

create function public.hotel_quote_guest_reschedule(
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
  if not found or v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency<>'NGN' then
    raise exception 'Only a confirmed NGN reservation can be rescheduled' using errcode='22023';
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
  select nightly_rate_minor into v_rate from public.room_types
    where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate<=0 or v_rate>100000000000 then
    raise exception 'Replacement quote unavailable' using errcode='22023';
  end if;
  v_nights:=p_replacement_check_out-p_replacement_check_in;
  v_total:=v_rate*v_nights;
  if v_total>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
  return jsonb_build_object(
    'currency','NGN','originalTotalMinor',v_booking.total_minor,
    'replacementTotalMinor',v_total,'differenceMinor',v_total-v_booking.total_minor,
    'nightlyRateMinor',v_rate,'nights',v_nights
  );
end $$;
revoke all on function public.hotel_quote_guest_reschedule(uuid,text,date,date)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_guest_reschedule(uuid,text,date,date) to service_role;

drop function public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date);
create function public.hotel_request_guest_reservation_change(
  p_property uuid,p_reference text,p_request_key uuid,p_kind text,p_reason text,
  p_replacement_check_in date default null,p_replacement_check_out date default null,
  p_consented_replacement_total_minor bigint default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_reservation uuid;v_result uuid;v_request public.reservation_change_requests%rowtype;
begin
  if p_kind is null or p_kind not in ('cancel','reschedule')
     or (p_kind='reschedule' and (p_consented_replacement_total_minor is null or p_consented_replacement_total_minor<=0))
     or (p_kind='cancel' and p_consented_replacement_total_minor is not null) then
    raise exception 'Explicit replacement-price consent is required for rescheduling' using errcode='22023';
  end if;
  select reservation_id into v_reservation from public.hotel_checkout_sessions
    where property_id=p_property and reference=p_reference and status='verified';
  if v_reservation is null then raise exception 'Stay unavailable' using errcode='42501';end if;
  v_result:=hotel_private.request_reservation_change(p_property,v_reservation,p_request_key,p_kind,p_reason,
    p_replacement_check_in,p_replacement_check_out,null);
  select * into strict v_request from public.reservation_change_requests
    where property_id=p_property and id=v_result for update;
  if p_kind='reschedule' then
    if v_request.replacement_total_minor is distinct from p_consented_replacement_total_minor then
      raise exception 'Replacement price changed; review the latest quote and consent again' using errcode='40001';
    end if;
    if v_request.guest_consented_replacement_total_minor is not null
       and v_request.guest_consented_replacement_total_minor is distinct from p_consented_replacement_total_minor then
      raise exception 'Conflicting replacement-price consent' using errcode='23505';
    end if;
    if v_request.guest_consented_replacement_total_minor is null and v_request.status<>'pending' then
      raise exception 'Request is no longer awaiting review' using errcode='23505';
    end if;
    update public.reservation_change_requests set
      guest_consented_replacement_total_minor=p_consented_replacement_total_minor,
      guest_price_consented_at=coalesce(guest_price_consented_at,clock_timestamp())
      where property_id=p_property and id=v_result;
  end if;
  return v_result;
end $$;
revoke all on function public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date,bigint)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date,bigint)
  to service_role;
