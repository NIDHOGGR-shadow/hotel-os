-- Both staff and verified checkout guests create requests through the same
-- transactional policy, quote, and idempotency checks. NULL indicates a guest
-- checkout request whose booking association was verified by the wrapper.
alter table public.reservation_change_requests alter column requested_by drop not null;

create function hotel_private.request_reservation_change(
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
 if v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency<>'NGN' then
  raise exception 'Only a confirmed NGN reservation can be changed' using errcode='22023';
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
  select nightly_rate_minor into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate<=0 or v_rate>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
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
 replacement_check_in,replacement_check_out,replacement_rate_minor,replacement_total_minor,refund_estimate_minor,financial_review_required,created_at,expires_at)
 values(p_property,p_request_key,p_reservation,v_snapshot.policy_version,p_actor,p_kind,btrim(p_reason),
 v_booking.room_id,v_booking.check_in,v_booking.check_out,v_booking.nightly_rate_minor,v_booking.total_minor,v_booking.updated_at,
 p_replacement_check_in,p_replacement_check_out,v_rate,v_total,v_refund,
 (p_kind in ('cancel','no_show') and v_booking.total_minor>0) or (p_kind='reschedule' and v_total<>v_booking.total_minor),
 v_now,v_expiry);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,p_actor,'reservation.change_requested','reservation',p_reservation,jsonb_build_object('request_id',p_request_key,'source',case when p_actor is null then 'guest_checkout' else 'staff' end,'kind',p_kind,'policy_version',v_snapshot.policy_version,'expires_at',v_expiry));
 return p_request_key;
end $$;
revoke all on function hotel_private.request_reservation_change(uuid,uuid,uuid,text,text,date,date,uuid)
 from public,anon,authenticated,service_role;

create or replace function public.hotel_request_reservation_change(
 p_property uuid,p_reservation uuid,p_request_key uuid,p_kind text,p_reason text,
 p_replacement_check_in date default null,p_replacement_check_out date default null
) returns uuid language plpgsql security definer set search_path='' as $$
begin
 if not public.has_staff_role(p_property,array['owner','manager','front_desk'])
 then raise exception 'Forbidden' using errcode='42501';end if;
 return hotel_private.request_reservation_change(p_property,p_reservation,p_request_key,p_kind,p_reason,
  p_replacement_check_in,p_replacement_check_out,auth.uid());
end $$;

create function public.hotel_request_guest_reservation_change(
 p_property uuid,p_reference text,p_request_key uuid,p_kind text,p_reason text,
 p_replacement_check_in date default null,p_replacement_check_out date default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_reservation uuid;
begin
 if p_kind is null or p_kind not in ('cancel','reschedule') then
  raise exception 'Invalid reservation change request' using errcode='22023';
 end if;
 select reservation_id into v_reservation from public.hotel_checkout_sessions
  where property_id=p_property and reference=p_reference and status='verified';
 if v_reservation is null then raise exception 'Stay unavailable' using errcode='42501';end if;
 return hotel_private.request_reservation_change(p_property,v_reservation,p_request_key,p_kind,p_reason,
  p_replacement_check_in,p_replacement_check_out,null);
end $$;
revoke all on function public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date)
 from public,anon,authenticated,service_role;
grant execute on function public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date) to service_role;

grant select (property_id,reservation_id,requested_by,kind,status,created_at)
 on public.reservation_change_requests to service_role;
