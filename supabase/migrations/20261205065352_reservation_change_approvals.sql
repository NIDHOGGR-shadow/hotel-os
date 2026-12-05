-- Reservation approval candidate. Tested in disposable PostgreSQL before migration creation.
-- Never execute against the existing hotel database from CI.
begin;

create table public.reservation_change_policies (
 property_id uuid not null references public.properties(id),
 version integer not null check (version between 1 and 2147483646),
 arrival_time time without time zone not null,
 cancellation_notice_minutes integer not null check (cancellation_notice_minutes between 0 and 525600),
 reschedule_notice_minutes integer not null check (reschedule_notice_minutes between 0 and 525600),
 response_minutes integer not null check (response_minutes between 1 and 10080),
 cancellation_refund_bps integer not null check (cancellation_refund_bps between 0 and 10000),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 primary key(property_id,version)
);
alter table public.reservation_change_policies enable row level security;
revoke all on public.reservation_change_policies from public,anon,authenticated,service_role;
grant select on public.reservation_change_policies to authenticated;
create policy reservation_policy_staff_read on public.reservation_change_policies for select to authenticated
 using(public.has_staff_role(property_id,array['owner','manager','front_desk']));

create table hotel_private.reservation_policy_snapshots (
 property_id uuid not null,
 reservation_id uuid not null,
 policy_version integer not null,
 property_timezone text not null,
 primary key(property_id,reservation_id),
 foreign key(property_id,reservation_id) references public.reservations(property_id,id),
 foreign key(property_id,policy_version) references public.reservation_change_policies(property_id,version)
);
revoke all on hotel_private.reservation_policy_snapshots from public,anon,authenticated,service_role;

create table public.reservation_change_requests (
 property_id uuid not null,
 id uuid not null,
 reservation_id uuid not null,
 policy_version integer not null,
 requested_by uuid not null references auth.users(id),
 kind text not null check(kind in ('cancel','reschedule','no_show')),
 reason text not null check(length(reason) between 10 and 1000),
 status text not null default 'pending' check(status in ('pending','executing','executed','declined','expired','review_required')),
 original_room_id uuid not null,
 original_check_in date not null,
 original_check_out date not null,
 original_rate_minor bigint not null check(original_rate_minor>=0),
 original_total_minor bigint not null check(original_total_minor>=0),
 original_updated_at timestamptz not null,
 replacement_check_in date,
 replacement_check_out date,
 replacement_rate_minor bigint,
 replacement_total_minor bigint,
 replacement_room_id uuid,
 refund_estimate_minor bigint not null check(refund_estimate_minor>=0 and refund_estimate_minor<=original_total_minor),
 financial_review_required boolean not null default false,
 created_at timestamptz not null,
 expires_at timestamptz not null,
 decision text check(decision in ('approve','decline')),
 decided_by uuid references auth.users(id),
 decided_at timestamptz,
 decision_note text check(length(decision_note) between 10 and 1000),
 outcome_reason text,
 executed_at timestamptz,
 primary key(property_id,id),
 foreign key(property_id,reservation_id) references public.reservations(property_id,id),
 foreign key(property_id,policy_version) references public.reservation_change_policies(property_id,version),
 foreign key(property_id,original_room_id) references public.rooms(property_id,id),
 foreign key(property_id,replacement_room_id) references public.rooms(property_id,id),
 check(expires_at>created_at),
 check((kind='reschedule' and replacement_check_in is not null and replacement_check_out>replacement_check_in and replacement_rate_minor>0 and replacement_total_minor>0)
    or (kind<>'reschedule' and replacement_check_in is null and replacement_check_out is null and replacement_rate_minor is null and replacement_total_minor is null and replacement_room_id is null)),
 check((status in ('executing','executed') and decision='approve' and decided_by is not null and decided_at is not null)
    or status not in ('executing','executed')),
 check((status='executed')=(executed_at is not null))
);
create unique index reservation_one_pending_change on public.reservation_change_requests(property_id,reservation_id) where status in ('pending','executing');
create index reservation_change_queue on public.reservation_change_requests(property_id,status,expires_at);
alter table public.reservation_change_requests enable row level security;
revoke all on public.reservation_change_requests from public,anon,authenticated,service_role;
grant select on public.reservation_change_requests to authenticated;
create policy reservation_request_staff_read on public.reservation_change_requests for select to authenticated
 using(public.has_staff_role(property_id,array['owner','manager','front_desk','accountant']));

-- Version publication is owner-only and serialized per property. No default
-- refund or time window is assumed. Existing bookings retain their snapshots.
create function public.hotel_publish_reservation_policy(
 p_property uuid,p_expected_version integer,p_arrival_time text,
 p_cancellation_notice_minutes integer,p_reschedule_notice_minutes integer,
 p_response_minutes integer,p_cancellation_refund_bps integer
) returns integer language plpgsql security definer set search_path='' as $$
declare v_version integer;
begin
 if not public.has_staff_role(p_property,array['owner']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483646 or
    p_arrival_time is null or p_arrival_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
    p_cancellation_notice_minutes is null or p_cancellation_notice_minutes not between 0 and 525600 or
    p_reschedule_notice_minutes is null or p_reschedule_notice_minutes not between 0 and 525600 or
    p_response_minutes is null or p_response_minutes not between 1 and 10080 or
    p_cancellation_refund_bps is null or p_cancellation_refund_bps not between 0 and 10000 then
   raise exception 'Invalid reservation policy' using errcode='22023';
 end if;
 perform 1 from public.properties where id=p_property and currency='NGN' for update;
 if not found then raise exception 'Invalid property currency' using errcode='22023';end if;
 select coalesce(max(version),0) into v_version from public.reservation_change_policies where property_id=p_property;
 if v_version<>p_expected_version then raise exception 'Policy version changed' using errcode='40001';end if;
 v_version:=v_version+1;
 insert into public.reservation_change_policies(property_id,version,arrival_time,cancellation_notice_minutes,reschedule_notice_minutes,response_minutes,cancellation_refund_bps,created_by)
 values(p_property,v_version,p_arrival_time::time,p_cancellation_notice_minutes,p_reschedule_notice_minutes,p_response_minutes,p_cancellation_refund_bps,auth.uid());
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
 values(p_property,auth.uid(),'reservation.policy_published','reservation_policy',jsonb_build_object('version',v_version));
 return v_version;
end $$;
revoke all on function public.hotel_publish_reservation_policy(uuid,integer,text,integer,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_publish_reservation_policy(uuid,integer,text,integer,integer,integer,integer) to authenticated;

create function hotel_private.capture_reservation_policy() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 -- Snapshot at booking creation, not at a later cancellation or payment.
 insert into hotel_private.reservation_policy_snapshots(property_id,reservation_id,policy_version,property_timezone)
 select new.property_id,new.id,p.version,h.timezone
 from public.reservation_change_policies p join public.properties h on h.id=p.property_id
 where p.property_id=new.property_id order by p.version desc limit 1;
 return new;
end $$;
revoke all on function hotel_private.capture_reservation_policy() from public,anon,authenticated,service_role;
create trigger reservation_policy_capture after insert on public.reservations
for each row execute function hotel_private.capture_reservation_policy();

-- Intake is currently restricted to authenticated hotel staff recording a
-- guest's request or a hotel-initiated change. No unauthenticated guest access.
create function public.hotel_request_reservation_change(
 p_property uuid,p_reservation uuid,p_request_key uuid,p_kind text,p_reason text,
 p_replacement_check_in date default null,p_replacement_check_out date default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_booking public.reservations%rowtype;
 v_existing public.reservation_change_requests%rowtype;
 v_policy public.reservation_change_policies%rowtype;
 v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
 v_now timestamptz:=clock_timestamp();v_arrival timestamptz;v_expiry timestamptz;v_cutoff integer;
 v_rate bigint;v_total bigint;v_refund bigint:=0;
begin
 if not public.has_staff_role(p_property,array['owner','manager','front_desk']) then raise exception 'Forbidden' using errcode='42501';end if;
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
  if v_existing.reservation_id is distinct from p_reservation or v_existing.requested_by is distinct from auth.uid() or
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
 values(p_property,p_request_key,p_reservation,v_snapshot.policy_version,auth.uid(),p_kind,btrim(p_reason),
 v_booking.room_id,v_booking.check_in,v_booking.check_out,v_booking.nightly_rate_minor,v_booking.total_minor,v_booking.updated_at,
 p_replacement_check_in,p_replacement_check_out,v_rate,v_total,v_refund,
 (p_kind in ('cancel','no_show') and v_booking.total_minor>0) or (p_kind='reschedule' and v_total<>v_booking.total_minor),
 v_now,v_expiry);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'reservation.change_requested','reservation',p_reservation,jsonb_build_object('request_id',p_request_key,'kind',p_kind,'policy_version',v_snapshot.policy_version,'expires_at',v_expiry));
 return p_request_key;
end $$;
revoke all on function public.hotel_request_reservation_change(uuid,uuid,uuid,text,text,date,date) from public,anon,authenticated,service_role;
grant execute on function public.hotel_request_reservation_change(uuid,uuid,uuid,text,text,date,date) to authenticated;

-- Guard the row itself, including calls to older RPCs. Pending unpaid checkout
-- expiry and successful check-in/check-out remain legal. Only the decision
-- function creates the transient executing row inside the same transaction.
create function hotel_private.guard_reservation_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.status in ('confirmed','checked_in') and (
     new.status in ('cancelled','no_show') or new.room_id is distinct from old.room_id or
     new.room_type_id is distinct from old.room_type_id or new.check_in is distinct from old.check_in or
     new.check_out is distinct from old.check_out or new.nightly_rate_minor is distinct from old.nightly_rate_minor or
     new.total_minor is distinct from old.total_minor or new.currency is distinct from old.currency or new.guest_id is distinct from old.guest_id
 ) then
  if old.status<>'confirmed' or not exists (
    select 1 from public.reservation_change_requests q
    where q.property_id=old.property_id and q.reservation_id=old.id and q.status='executing' and q.decision='approve'
      and q.original_updated_at=old.updated_at and q.original_room_id=old.room_id
      and q.original_check_in=old.check_in and q.original_check_out=old.check_out
      and q.original_rate_minor=old.nightly_rate_minor and q.original_total_minor=old.total_minor
      and new.property_id=old.property_id and new.id=old.id and new.guest_id=old.guest_id
      and new.room_type_id=old.room_type_id and new.currency=old.currency and new.total_minor=old.total_minor
      and ((q.kind in ('cancel','no_show') and new.status=case when q.kind='cancel' then 'cancelled' else 'no_show' end
             and new.room_id=old.room_id and new.check_in=old.check_in and new.check_out=old.check_out and new.nightly_rate_minor=old.nightly_rate_minor)
           or (q.kind='reschedule' and new.status='confirmed' and new.room_id=q.replacement_room_id
             and new.check_in=q.replacement_check_in and new.check_out=q.replacement_check_out and new.nightly_rate_minor=q.replacement_rate_minor))
   ) then raise exception 'Hotel approval request required for reservation change' using errcode='42501';end if;
 end if;
 return new;
end $$;
revoke all on function hotel_private.guard_reservation_change() from public,anon,authenticated,service_role;
create trigger reservation_change_guard before update on public.reservations
for each row execute function hotel_private.guard_reservation_change();

-- Approve and execute equal-total date changes or cancellation atomically.
-- Price-changing replacements go to review with original booking preserved.
-- No payment gateway operation is performed by this RPC.
create function public.hotel_decide_reservation_change(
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
       v_booking.total_minor<>v_request.original_total_minor or v_booking.nightly_rate_minor<>v_request.original_rate_minor or v_booking.currency<>'NGN' then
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
   select nightly_rate_minor into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active for share;
   if not found or v_rate<>v_request.replacement_rate_minor then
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
revoke all on function public.hotel_decide_reservation_change(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_reservation_change(uuid,uuid,boolean,text) to authenticated;

-- The database, not a stale API read, arbitrates cancellation versus
-- redemption. Both paths acquire the same reservation row lock.
create function hotel_private.guard_room_redemption() returns trigger
language plpgsql security definer set search_path='' as $room_redemption$
declare v_session public.hotel_checkout_sessions%rowtype;v_booking public.reservations%rowtype;
begin
 if new.reference not like 'hotel-%' then return new;end if;
 select * into v_session from public.hotel_checkout_sessions where property_id=new.property_id and reference=new.reference;
 if not found or v_session.status<>'verified' or v_session.currency<>'NGN' then raise exception 'Room payment is not verified' using errcode='22023';end if;
 select * into v_booking from public.reservations where property_id=new.property_id and id=v_session.reservation_id for update;
 if not found or v_booking.status not in ('confirmed','checked_in') or v_booking.currency<>'NGN' or v_booking.total_minor<>v_session.amount_minor then
  raise exception 'Reservation no longer authorizes room fulfillment' using errcode='22023';
 end if;
 return new;
end $room_redemption$;
revoke all on function hotel_private.guard_room_redemption() from public,anon,authenticated,service_role;
create trigger room_redemption_requires_current_stay before insert on public.hotel_receipt_redemptions
for each row execute function hotel_private.guard_room_redemption();

commit;
