-- Staff-reviewed facility appointment lifecycle. No schedule, capacity, opening-hours,
-- duration or resource policy is inferred here. A staff confirmation is an explicit
-- recorded hotel decision; it does not create a reusable facility calendar slot.
alter table public.guest_enquiries
  add column facility_appointment_state text,
  add column facility_proposed_date date,
  add column facility_proposed_time time,
  add column facility_confirmed_date date,
  add column facility_confirmed_time time,
  add column facility_availability_reviewed_at timestamptz,
  add column facility_availability_reviewed_by uuid references auth.users(id);

update public.guest_enquiries
set facility_appointment_state=case when status='cancelled' then 'cancelled' when status='resolved' then 'closed' else 'requested' end
where kind='service' and topic='facility_appointment';

alter table public.guest_enquiries
  add constraint guest_enquiries_facility_state_check check (
    facility_appointment_state is null or facility_appointment_state in
      ('requested','checking','proposed','confirmed','unavailable','completed','cancelled','closed')
  ),
  add constraint guest_enquiries_facility_fields_check check (
    (facility_appointment_state is null and facility_proposed_date is null and facility_proposed_time is null
      and facility_confirmed_date is null and facility_confirmed_time is null
      and facility_availability_reviewed_at is null and facility_availability_reviewed_by is null)
    or
    (kind='service' and topic='facility_appointment'
      and ((facility_proposed_date is null)=(facility_proposed_time is null))
      and ((facility_confirmed_date is null)=(facility_confirmed_time is null))
      and ((facility_availability_reviewed_at is null)=(facility_availability_reviewed_by is null))
      and (facility_appointment_state not in ('proposed','confirmed') or facility_proposed_date is not null)
      and (facility_appointment_state <> 'confirmed' or facility_confirmed_date is not null)
    )
  );

create function public.initialize_facility_appointment_state()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.kind='service' and new.topic='facility_appointment' and new.facility_appointment_state is null then
    new.facility_appointment_state:=case when new.status='cancelled' then 'cancelled' when new.status='resolved' then 'closed' else 'requested' end;
  end if;
  return new;
end $$;
create trigger guest_enquiry_facility_state_init
before insert on public.guest_enquiries
for each row execute function public.initialize_facility_appointment_state();
revoke all on function public.initialize_facility_appointment_state() from public,anon,authenticated,service_role;

create table hotel_private.facility_appointment_commands (
  property_id uuid not null,
  enquiry_id uuid not null,
  request_key uuid not null,
  actor_user_id uuid not null,
  action text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  primary key(property_id,enquiry_id,request_key)
);
alter table hotel_private.facility_appointment_commands enable row level security;
revoke all on hotel_private.facility_appointment_commands from public,anon,authenticated,service_role;

-- The older generic update path must not bypass the appointment-specific state
-- machine by resolving or cancelling a facility enquiry directly.
create or replace function public.hotel_update_enquiry(
 p_property uuid,p_enquiry uuid,p_status text,p_note text,p_version integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_record public.guest_enquiries%rowtype;
begin
 if v_actor is null then raise exception 'Forbidden' using errcode='42501';end if;
 if p_status is null or p_status not in ('open','in_progress','resolved','cancelled')
  or p_note is null or length(p_note)>2000 or p_version is null or p_version<1 then
  raise exception 'Invalid enquiry update' using errcode='22023';end if;
 select * into v_record from public.guest_enquiries e where e.id=p_enquiry and e.property_id=p_property and (
  public.has_staff_role(e.property_id,array['owner','manager','front_desk'])
  or (e.kind='dining' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic='room_service' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic in ('housekeeping','laundry') and public.has_staff_role(e.property_id,array['housekeeping']))
  or (e.kind='service' and e.topic in ('concierge','transport') and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['concierge']))
  or (e.kind='service' and e.topic='facility_appointment' and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['facilities']))
 ) for update;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if v_record.kind='service' and v_record.topic='facility_appointment' then
  raise exception 'Use facility appointment fulfillment controls' using errcode='42501';
 end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 if v_record.status=p_status and v_record.staff_note=p_note then return v_record.id;end if;
 update public.guest_enquiries set status=p_status,staff_note=p_note,handled_by=v_actor,updated_at=now(),version=version+1 where id=v_record.id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'guest_enquiry.updated','guest_enquiry',v_record.id,pg_catalog.jsonb_build_object('from',v_record.status,'to',p_status));
 return v_record.id;
end $$;
revoke all on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) from public,anon;
grant execute on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) to authenticated;

create function public.hotel_fulfill_facility_appointment(
 p_property uuid,p_enquiry uuid,p_action text,p_note text,p_version integer,p_request_key uuid,
 p_proposed_date date default null,p_proposed_time time default null,p_capacity_checked boolean default false
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid(); v_record public.guest_enquiries%rowtype;
 v_payload jsonb; v_existing hotel_private.facility_appointment_commands%rowtype;
 v_from text; v_to text;
begin
 if v_actor is null or p_property is null or p_enquiry is null or p_action is null or p_action not in
   ('start_review','propose','mark_unavailable','confirm','complete','cancel')
   or p_note is null or length(p_note)>2000 or p_version is null or p_version<1 or p_request_key is null
   or p_capacity_checked is null then
  raise exception 'Invalid facility appointment update' using errcode='22023';
 end if;
 if not (public.has_staff_role(p_property,array['owner','manager','front_desk']) or exists(
   select 1 from public.staff_memberships m where m.property_id=p_property and m.user_id=v_actor
     and m.role='facilities' and m.active
 )) then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into v_record from public.guest_enquiries e
  where e.property_id=p_property and e.id=p_enquiry and e.kind='service' and e.topic='facility_appointment'
    and (public.has_staff_role(e.property_id,array['owner','manager','front_desk']) or e.assigned_to=v_actor)
  for update;
 if not found then raise exception 'Forbidden' using errcode='42501'; end if;
 v_payload:=pg_catalog.jsonb_build_object('action',p_action,'note',p_note,'proposed_date',p_proposed_date,'proposed_time',p_proposed_time,'capacity_checked',p_capacity_checked);
 select * into v_existing from hotel_private.facility_appointment_commands c
  where c.property_id=p_property and c.enquiry_id=p_enquiry and c.request_key=p_request_key;
 if found then
  if v_existing.actor_user_id<>v_actor or v_existing.action<>p_action or v_existing.payload<>v_payload then
   raise exception 'Request key was already used for a different update' using errcode='22023';
  end if;
  return p_enquiry;
 end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001'; end if;
 v_from:=coalesce(v_record.facility_appointment_state,'requested'); v_to:=v_from;
 if p_action='start_review' then
  if v_from not in ('requested','unavailable') or v_record.status in ('resolved','cancelled') then raise exception 'Start review is unavailable for this appointment' using errcode='22023'; end if;
  v_to:='checking';
 elsif p_action='propose' then
  if v_from<>'checking' or p_proposed_date is null or p_proposed_time is null or not p_capacity_checked then
   raise exception 'Review availability and provide a proposed date and time' using errcode='22023'; end if;
  v_to:='proposed';
 elsif p_action='mark_unavailable' then
  if v_from<>'checking' or not p_capacity_checked then raise exception 'Review availability before marking unavailable' using errcode='22023'; end if;
  v_to:='unavailable';
 elsif p_action='confirm' then
  if v_from<>'proposed' or not p_capacity_checked or p_proposed_date is distinct from v_record.facility_proposed_date
    or p_proposed_time is distinct from v_record.facility_proposed_time then
   raise exception 'Confirm only the proposed time after checking capacity' using errcode='22023'; end if;
  v_to:='confirmed';
 elsif p_action='complete' then
  if v_from<>'confirmed' then raise exception 'Only a confirmed appointment can be completed' using errcode='22023'; end if;
  v_to:='completed';
 elsif p_action='cancel' then
  if v_from in ('completed','cancelled','closed') then raise exception 'Appointment is already closed' using errcode='22023'; end if;
  v_to:='cancelled';
 end if;
 update public.guest_enquiries set facility_appointment_state=v_to,
  facility_proposed_date=case when p_action='propose' then p_proposed_date when p_action='start_review' then null else facility_proposed_date end,
  facility_proposed_time=case when p_action='propose' then p_proposed_time when p_action='start_review' then null else facility_proposed_time end,
  facility_confirmed_date=case when p_action='confirm' then v_record.facility_proposed_date else facility_confirmed_date end,
  facility_confirmed_time=case when p_action='confirm' then v_record.facility_proposed_time else facility_confirmed_time end,
  facility_availability_reviewed_at=case when p_action in ('propose','mark_unavailable','confirm') then now() when p_action='start_review' then null else facility_availability_reviewed_at end,
  facility_availability_reviewed_by=case when p_action in ('propose','mark_unavailable','confirm') then v_actor when p_action='start_review' then null else facility_availability_reviewed_by end,
  status=case when p_action='start_review' then 'in_progress' when p_action='complete' then 'resolved' when p_action='cancel' then 'cancelled' else status end,
  staff_note=p_note,handled_by=v_actor,updated_at=now(),version=version+1
 where property_id=p_property and id=p_enquiry;
 insert into hotel_private.facility_appointment_commands(property_id,enquiry_id,request_key,actor_user_id,action,payload)
 values(p_property,p_enquiry,p_request_key,v_actor,p_action,v_payload);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'facility_appointment.'||p_action,'guest_enquiry',p_enquiry,
  pg_catalog.jsonb_build_object('from',v_from,'to',v_to,'version',v_record.version+1,
   'proposed_date',case when p_action='propose' then p_proposed_date else v_record.facility_proposed_date end,
   'proposed_time',case when p_action='propose' then p_proposed_time else v_record.facility_proposed_time end,
   'capacity_checked',p_capacity_checked));
 return p_enquiry;
end $$;
revoke all on function public.hotel_fulfill_facility_appointment(uuid,uuid,text,text,integer,uuid,date,time,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_fulfill_facility_appointment(uuid,uuid,text,text,integer,uuid,date,time,boolean) to authenticated;
