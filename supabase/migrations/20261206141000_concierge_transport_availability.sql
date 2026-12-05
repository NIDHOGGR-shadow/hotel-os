begin;

-- Concierge and transport share the same slot and capacity ledger as events and facilities.
alter table public.hotel_service_resources
  drop constraint hotel_service_resources_department_check,
  drop constraint hotel_service_resources_check,
  add constraint hotel_service_resources_department_check check(department in ('events','facilities','concierge','transport')),
  add constraint hotel_service_resources_party_limit_check check(
    (department in ('events','transport') and party_limit is not null and party_limit between 1 and 5000)
    or (department in ('facilities','concierge') and (party_limit is null or party_limit between 1 and 5000))
  );

create function hotel_private.service_enquiry_department(p_kind text,p_topic text)
returns text language sql immutable set search_path='' as $$
  select case when p_kind='event' then 'events'
    when p_kind='service' and p_topic='facility_appointment' then 'facilities'
    when p_kind='service' and p_topic in ('concierge','transport') then p_topic end;
$$;
revoke all on function hotel_private.service_enquiry_department(text,text) from public,anon,authenticated,service_role;

create policy concierge_resources_read on public.hotel_service_resources for select to authenticated using(
 department in ('concierge','transport') and public.has_staff_role(property_id,array['concierge'])
);
create policy concierge_slots_read on public.hotel_service_availability_slots for select to authenticated using(
 public.has_staff_role(property_id,array['concierge']) and exists(
  select 1 from public.hotel_service_resources r where r.property_id=hotel_service_availability_slots.property_id
   and r.id=hotel_service_availability_slots.resource_id and r.department in ('concierge','transport'))
);
create policy concierge_bookings_read on public.hotel_service_bookings for select to authenticated using(
 public.has_staff_role(property_id,array['concierge']) and exists(
  select 1 from public.guest_enquiries e where e.property_id=hotel_service_bookings.property_id
   and e.id=hotel_service_bookings.enquiry_id and e.assigned_to=auth.uid()
   and e.kind='service' and e.topic in ('concierge','transport'))
);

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
  (public.has_staff_role(e.property_id,array['owner','manager']) or (e.kind<>'event' and public.has_staff_role(e.property_id,array['front_desk'])))
  or (e.kind='event' and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['events']))
  or (e.kind='dining' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic='room_service' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic in ('housekeeping','laundry') and public.has_staff_role(e.property_id,array['housekeeping']))
  or (e.kind='service' and e.topic in ('concierge','transport') and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['concierge']))
  or (e.kind='service' and e.topic='facility_appointment' and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['facilities']))
 ) for update;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if v_record.status=p_status and v_record.staff_note=p_note then return v_record.id;end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 if hotel_private.service_enquiry_department(v_record.kind,v_record.topic) is not null and (
  v_record.preferred_date is not null or v_record.kind='event' or v_record.topic='facility_appointment'
  or exists(select 1 from public.hotel_service_bookings b where b.property_id=p_property and b.enquiry_id=p_enquiry)
 ) then
  if p_status='resolved' and not exists(select 1 from public.hotel_service_bookings b where b.property_id=p_property and b.enquiry_id=p_enquiry and b.status='completed') then
   raise exception 'Confirm and complete the scheduled arrangement before resolving this enquiry' using errcode='22023';end if;
  if p_status='cancelled' and exists(select 1 from public.hotel_service_bookings b where b.property_id=p_property and b.enquiry_id=p_enquiry) then
   raise exception 'A confirmed arrangement needs manager review before the enquiry can be cancelled' using errcode='22023';end if;
 end if;
 update public.guest_enquiries set status=p_status,staff_note=p_note,handled_by=v_actor,updated_at=now(),version=version+1 where id=v_record.id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'guest_enquiry.updated','guest_enquiry',v_record.id,pg_catalog.jsonb_build_object('from',v_record.status,'to',p_status));
 return v_record.id;
end $$;

create or replace function public.hotel_create_service_resource(p_property uuid,p_department text,p_name text,p_party_limit integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_department is null or p_department not in ('events','facilities','concierge','transport') or p_name is null or length(btrim(p_name)) not between 2 and 120
  or (p_department in ('events','transport') and (p_party_limit is null or p_party_limit<1 or p_party_limit>5000))
  or (p_department in ('facilities','concierge') and p_party_limit is not null and (p_party_limit<1 or p_party_limit>5000)) then
  raise exception 'Invalid service resource' using errcode='22023';end if;
 insert into public.hotel_service_resources(property_id,department,name,party_limit)
 values(p_property,p_department,btrim(p_name),p_party_limit) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'service_resource.created','hotel_service_resource',v_id,
  pg_catalog.jsonb_build_object('department',p_department,'party_limit',p_party_limit));
 return v_id;
end $$;

create or replace function public.hotel_create_service_slot(p_property uuid,p_resource uuid,p_date date,p_start time,p_end time,p_max_bookings integer default 1)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_resource public.hotel_service_resources%rowtype;v_id uuid;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_date is null or p_start is null or p_end is null or p_end<=p_start
  or p_max_bookings is null or p_max_bookings<1 or p_max_bookings>100 then raise exception 'Invalid availability slot' using errcode='22023';end if;
 select * into v_resource from public.hotel_service_resources where property_id=p_property and id=p_resource for update;
 if not found or not v_resource.active then raise exception 'Service resource unavailable' using errcode='22023';end if;
 if v_resource.department='events' and p_max_bookings<>1 then raise exception 'An event venue can have only one booking per slot' using errcode='22023';end if;
 if v_resource.department='transport' and p_max_bookings<>1 then raise exception 'A vehicle can have only one trip per slot' using errcode='22023';end if;
 if exists(select 1 from public.hotel_service_availability_slots s where s.property_id=p_property and s.resource_id=p_resource and s.service_date=p_date
  and s.active and s.starts_at<p_end and s.ends_at>p_start) then raise exception 'Availability overlaps an existing slot' using errcode='23505';end if;
 insert into public.hotel_service_availability_slots(property_id,resource_id,service_date,starts_at,ends_at,max_bookings)
 values(p_property,p_resource,p_date,p_start,p_end,p_max_bookings) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'service_slot.created','hotel_service_slot',v_id,
  pg_catalog.jsonb_build_object('resource_id',p_resource,'service_date',p_date,'starts_at',p_start,'ends_at',p_end,'max_bookings',p_max_bookings));
 return v_id;
end $$;

create or replace function public.hotel_confirm_service_booking(
 p_property uuid,p_enquiry uuid,p_resource uuid,p_slot uuid,p_request_key uuid,p_version integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_enquiry public.guest_enquiries%rowtype;v_resource public.hotel_service_resources%rowtype;
 v_slot public.hotel_service_availability_slots%rowtype;v_existing public.hotel_service_bookings%rowtype;v_id uuid;v_department text;
begin
 if v_actor is null or p_property is null or p_request_key is null then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_enquiry from public.guest_enquiries where property_id=p_property and id=p_enquiry for update;
 if not found then raise exception 'Enquiry unavailable' using errcode='42501';end if;
 v_department:=hotel_private.service_enquiry_department(v_enquiry.kind,v_enquiry.topic);
 if v_department is null or not (
  public.has_staff_role(p_property,array['owner','manager'])
  or (v_enquiry.assigned_to=v_actor and public.has_staff_role(p_property,array[case when v_department='transport' then 'concierge' else v_department end]))
 ) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid enquiry version' using errcode='22023';end if;
 select * into v_existing from public.hotel_service_bookings where property_id=p_property and enquiry_id=p_enquiry for update;
 if found then
  if v_existing.request_key=p_request_key and v_existing.resource_id=p_resource and v_existing.slot_id=p_slot then
   return pg_catalog.jsonb_build_object('bookingId',v_existing.id,'status',v_existing.status,'version',v_existing.version);
  end if;
  raise exception 'This enquiry already has a confirmed arrangement' using errcode='23505';
 end if;
 if v_enquiry.status in ('resolved','cancelled') then raise exception 'Enquiry is no longer active' using errcode='22023';end if;
 if v_enquiry.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 select * into v_resource from public.hotel_service_resources where property_id=p_property and id=p_resource and department=v_department and active;
 if not found then raise exception 'Resource unavailable for this department' using errcode='22023';end if;
 select * into v_slot from public.hotel_service_availability_slots where property_id=p_property and id=p_slot and resource_id=p_resource and active for update;
 if not found or v_slot.service_date<>v_enquiry.preferred_date
  or (v_department in ('transport','concierge') and v_slot.service_date<(select (now() at time zone timezone)::date from public.properties where id=p_property))
  or (v_department='transport' and v_enquiry.party_size is null)
  or (v_enquiry.preferred_time is not null and not (v_slot.starts_at<=v_enquiry.preferred_time and v_slot.ends_at>v_enquiry.preferred_time))
  or (v_resource.party_limit is not null and v_enquiry.party_size>v_resource.party_limit) then
  raise exception 'Selected availability does not match this request' using errcode='22023';end if;
 if v_slot.reserved_bookings>=v_slot.max_bookings then raise exception 'Selected availability is no longer available' using errcode='40001';end if;
 update public.hotel_service_availability_slots set reserved_bookings=reserved_bookings+1,version=version+1 where property_id=p_property and id=p_slot;
 insert into public.hotel_service_bookings(property_id,enquiry_id,request_key,resource_id,slot_id,confirmed_by)
 values(p_property,p_enquiry,p_request_key,p_resource,p_slot,v_actor) returning id into v_id;
 update public.guest_enquiries set status='in_progress',handled_by=v_actor,updated_at=now(),version=version+1
  where property_id=p_property and id=p_enquiry;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'service_arrangement.confirmed','guest_enquiry',p_enquiry,
  pg_catalog.jsonb_build_object('booking_id',v_id,'resource_id',p_resource,'slot_id',p_slot,'department',v_department));
 return pg_catalog.jsonb_build_object('bookingId',v_id,'status','confirmed','version',1);
end $$;

create or replace function public.hotel_transition_service_booking(
 p_property uuid,p_booking uuid,p_status text,p_note text,p_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_booking public.hotel_service_bookings%rowtype;v_enquiry public.guest_enquiries%rowtype;v_department text;v_next text;
begin
 if p_status is null or p_status not in ('in_progress','exception','completed')
  or p_note is null or length(p_note)>1000 or (p_status='exception' and length(btrim(p_note))<5)
  or p_version is null or p_version<1 then raise exception 'Invalid arrangement update' using errcode='22023';end if;
 select * into v_booking from public.hotel_service_bookings where property_id=p_property and id=p_booking;
 if not found then raise exception 'Arrangement unavailable' using errcode='42501';end if;
 select * into v_enquiry from public.guest_enquiries where property_id=p_property and id=v_booking.enquiry_id for update;
 v_department:=hotel_private.service_enquiry_department(v_enquiry.kind,v_enquiry.topic);
 if v_actor is null or not (public.has_staff_role(p_property,array['owner','manager'])
  or (v_enquiry.assigned_to=v_actor and public.has_staff_role(p_property,array[case when v_department='transport' then 'concierge' else v_department end]))) then
  raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_booking from public.hotel_service_bookings where property_id=p_property and id=p_booking for update;
 if v_booking.status=p_status and (p_status<>'exception' or v_booking.exception_note=btrim(p_note)) then return v_booking.status;end if;
 if v_booking.version<>p_version then raise exception 'Arrangement changed. Refresh before saving.' using errcode='40001';end if;
 v_next:=case when v_booking.status='confirmed' and p_status in ('in_progress','exception') then p_status
  when v_booking.status='in_progress' and p_status in ('exception','completed') then p_status
  when v_booking.status='exception' and p_status='in_progress' then p_status else null end;
 if v_next is null then raise exception 'Invalid arrangement transition' using errcode='22023';end if;
 update public.hotel_service_bookings set status=v_next,exception_note=case when v_next='exception' then btrim(p_note) else exception_note end,
  completed_at=case when v_next='completed' then now() else completed_at end,updated_at=now(),version=version+1
  where property_id=p_property and id=p_booking;
 if v_next='completed' then
  update public.guest_enquiries set status='resolved',handled_by=v_actor,updated_at=now(),version=version+1
   where property_id=p_property and id=v_booking.enquiry_id;
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'service_arrangement.updated','guest_service_booking',p_booking,
  pg_catalog.jsonb_build_object('from',v_booking.status,'to',v_next,'note',case when v_next='exception' then btrim(p_note) else null end));
 return v_next;
end $$;

commit;
