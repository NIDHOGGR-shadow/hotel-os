begin;

-- Events is a narrow operational role. Existing owners retain invitation control.
alter table public.staff_memberships drop constraint if exists staff_memberships_role_check;
alter table public.staff_memberships add constraint staff_memberships_role_check
 check(role in ('owner','manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'));
alter table hotel_private.staff_invites drop constraint if exists staff_invites_role_check;
alter table hotel_private.staff_invites add constraint staff_invites_role_check
 check(role in ('manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'));

create or replace function public.hotel_invite_staff(p_property uuid,p_email text,p_role text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_email text:=lower(btrim(coalesce(p_email,'')));v_id uuid;
begin
 if v_user is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(v_email)>254
  or p_role not in ('manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant') then
  raise exception 'Invalid staff invitation' using errcode='22023';end if;
 insert into hotel_private.staff_invites(property_id,email,role,invited_by,invited_at,expires_at)
 values(p_property,v_email,p_role,v_user,now(),now()+interval '7 days')
 on conflict(property_id,email) do update set role=excluded.role,invited_by=excluded.invited_by,
  invited_at=now(),expires_at=now()+interval '7 days',claimed_by=null,claimed_at=null,
  revoked_at=null,revoked_by=null returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_user,'staff.invited','staff_invite',v_id,pg_catalog.jsonb_build_object('role',p_role));
 return v_id;
end $$;

create or replace function public.hotel_update_staff_access(
 p_property uuid,p_user uuid,p_expected_role text,p_expected_active boolean,
 p_role text,p_active boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_target public.staff_memberships%rowtype;
begin
 if v_actor is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_user is null or p_expected_active is null or p_active is null or
    p_expected_role not in ('manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant') or
    p_role not in ('manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant') then
  raise exception 'Invalid staff access update' using errcode='22023';end if;
 select * into v_target from public.staff_memberships
  where property_id=p_property and user_id=p_user for update;
 if not found then raise exception 'Staff access not found' using errcode='22023';end if;
 if v_target.role='owner' then raise exception 'Owner access cannot be changed here' using errcode='42501';end if;
 if v_target.role is distinct from p_expected_role or v_target.active is distinct from p_expected_active then
  raise exception 'Staff access changed' using errcode='40001';end if;
 if v_target.role=p_role and v_target.active=p_active then
  return pg_catalog.jsonb_build_object('changed',false,'role',v_target.role,'active',v_target.active);end if;
 update public.staff_memberships set role=p_role,active=p_active
  where property_id=p_property and user_id=p_user;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,v_actor,'staff.access_updated','staff_membership',p_user,
   pg_catalog.jsonb_build_object('role_from',v_target.role,'role_to',p_role,'active_from',v_target.active,'active_to',p_active));
 return pg_catalog.jsonb_build_object('changed',true,'role',p_role,'active',p_active);
end $$;
revoke all on function public.hotel_update_staff_access(uuid,uuid,text,boolean,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_staff_access(uuid,uuid,text,boolean,text,boolean) to authenticated;

-- Departmental resources and local-time availability. Only managers configure
-- calendars; assigned department staff confirm a specific slot.
alter table public.guest_enquiries add constraint guest_enquiries_property_id_key unique(property_id,id);

create table public.hotel_service_resources(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 department text not null check(department in ('events','facilities')),
 name text not null check(length(btrim(name)) between 2 and 120),
 party_limit integer,
 active boolean not null default true,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(property_id,id),
 check((department='events' and party_limit is not null and party_limit between 1 and 5000)
   or (department='facilities' and (party_limit is null or party_limit between 1 and 5000)))
);
create index hotel_service_resources_department on public.hotel_service_resources(property_id,department,active,name);

create table public.hotel_service_availability_slots(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null,
 resource_id uuid not null,
 service_date date not null,
 starts_at time not null,
 ends_at time not null,
 max_bookings integer not null default 1 check(max_bookings between 1 and 100),
 reserved_bookings integer not null default 0 check(reserved_bookings>=0 and reserved_bookings<=max_bookings),
 active boolean not null default true,
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 unique(property_id,id),
 unique(property_id,resource_id,service_date,starts_at,ends_at),
 foreign key(property_id,resource_id) references public.hotel_service_resources(property_id,id) on delete cascade,
 check(ends_at>starts_at)
);
create index hotel_service_slots_lookup on public.hotel_service_availability_slots(property_id,resource_id,service_date,starts_at) where active;

create table public.hotel_service_bookings(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 enquiry_id uuid not null,
 request_key uuid not null,
 resource_id uuid not null,
 slot_id uuid not null,
 status text not null default 'confirmed' check(status in ('confirmed','in_progress','exception','completed')),
 exception_note text not null default '' check(length(exception_note)<=1000),
 version integer not null default 1 check(version>0),
 confirmed_by uuid not null references auth.users(id),
 confirmed_at timestamptz not null default now(),
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(property_id,enquiry_id),
 unique(property_id,request_key),
 foreign key(property_id,enquiry_id) references public.guest_enquiries(property_id,id),
 foreign key(property_id,resource_id) references public.hotel_service_resources(property_id,id),
 foreign key(property_id,slot_id) references public.hotel_service_availability_slots(property_id,id)
);
create index hotel_service_bookings_slot on public.hotel_service_bookings(property_id,slot_id,status);

alter table public.hotel_service_resources enable row level security;
alter table public.hotel_service_availability_slots enable row level security;
alter table public.hotel_service_bookings enable row level security;
revoke all on public.hotel_service_resources,public.hotel_service_availability_slots,public.hotel_service_bookings from public,anon,authenticated;
grant select on public.hotel_service_resources,public.hotel_service_availability_slots,public.hotel_service_bookings to authenticated;
create policy service_department_resources_read on public.hotel_service_resources for select to authenticated using(
 public.has_staff_role(property_id,array['owner','manager'])
 or (department='events' and public.has_staff_role(property_id,array['events']))
 or (department='facilities' and public.has_staff_role(property_id,array['facilities']))
);
create policy service_department_slots_read on public.hotel_service_availability_slots for select to authenticated using(
 public.has_staff_role(property_id,array['owner','manager'])
 or exists(select 1 from public.hotel_service_resources r where r.property_id=hotel_service_availability_slots.property_id
   and r.id=hotel_service_availability_slots.resource_id and (
    (r.department='events' and public.has_staff_role(r.property_id,array['events']))
    or (r.department='facilities' and public.has_staff_role(r.property_id,array['facilities']))))
);
create policy service_department_bookings_read on public.hotel_service_bookings for select to authenticated using(
 public.has_staff_role(property_id,array['owner','manager'])
 or exists(select 1 from public.guest_enquiries e where e.property_id=hotel_service_bookings.property_id
   and e.id=hotel_service_bookings.enquiry_id and e.assigned_to=auth.uid()
   and ((e.kind='event' and public.has_staff_role(e.property_id,array['events']))
     or (e.kind='service' and e.topic='facility_appointment' and public.has_staff_role(e.property_id,array['facilities']))))
);
grant select on public.hotel_service_resources,public.hotel_service_availability_slots,public.hotel_service_bookings to service_role;

-- Event staff see only event enquiries explicitly assigned to them.
drop policy staff_view_guest_enquiries on public.guest_enquiries;
create policy staff_view_guest_enquiries on public.guest_enquiries for select to authenticated using(
 public.has_staff_role(property_id,array['owner','manager'])
 or (kind<>'event' and public.has_staff_role(property_id,array['front_desk']))
);
create policy event_staff_view_assigned_enquiries on public.guest_enquiries for select to authenticated using(
 kind='event' and assigned_to=auth.uid() and public.has_staff_role(property_id,array['events'])
);

drop policy facilities_view_appointment_enquiries on public.guest_enquiries;
create policy facilities_view_appointment_enquiries on public.guest_enquiries for select to authenticated using(
 kind='service' and topic='facility_appointment' and assigned_to=auth.uid()
 and public.has_staff_role(property_id,array['facilities'])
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
 if v_record.kind='event' or (v_record.kind='service' and v_record.topic='facility_appointment') then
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
revoke all on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) from public,anon;
grant execute on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) to authenticated;

create function public.hotel_create_service_resource(p_property uuid,p_department text,p_name text,p_party_limit integer default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_department not in ('events','facilities') or p_name is null or length(btrim(p_name)) not between 2 and 120
  or (p_department='events' and (p_party_limit is null or p_party_limit<1 or p_party_limit>5000))
  or (p_department='facilities' and p_party_limit is not null and (p_party_limit<1 or p_party_limit>5000)) then
  raise exception 'Invalid service resource' using errcode='22023';end if;
 insert into public.hotel_service_resources(property_id,department,name,party_limit)
 values(p_property,p_department,btrim(p_name),p_party_limit) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'service_resource.created','hotel_service_resource',v_id,
  pg_catalog.jsonb_build_object('department',p_department,'party_limit',p_party_limit));
 return v_id;
end $$;
revoke all on function public.hotel_create_service_resource(uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_create_service_resource(uuid,text,text,integer) to authenticated;

create function public.hotel_create_service_slot(p_property uuid,p_resource uuid,p_date date,p_start time,p_end time,p_max_bookings integer default 1)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_resource public.hotel_service_resources%rowtype;v_id uuid;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_date is null or p_start is null or p_end is null or p_end<=p_start
  or p_max_bookings is null or p_max_bookings<1 or p_max_bookings>100 then raise exception 'Invalid availability slot' using errcode='22023';end if;
 select * into v_resource from public.hotel_service_resources where property_id=p_property and id=p_resource for update;
 if not found or not v_resource.active then raise exception 'Service resource unavailable' using errcode='22023';end if;
 if v_resource.department='events' and p_max_bookings<>1 then raise exception 'An event venue can have only one booking per slot' using errcode='22023';end if;
 if exists(select 1 from public.hotel_service_availability_slots s where s.property_id=p_property and s.resource_id=p_resource and s.service_date=p_date
  and s.active and s.starts_at<p_end and s.ends_at>p_start) then raise exception 'Availability overlaps an existing slot' using errcode='23505';end if;
 insert into public.hotel_service_availability_slots(property_id,resource_id,service_date,starts_at,ends_at,max_bookings)
 values(p_property,p_resource,p_date,p_start,p_end,p_max_bookings) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'service_slot.created','hotel_service_slot',v_id,
  pg_catalog.jsonb_build_object('resource_id',p_resource,'service_date',p_date,'starts_at',p_start,'ends_at',p_end,'max_bookings',p_max_bookings));
 return v_id;
end $$;
revoke all on function public.hotel_create_service_slot(uuid,uuid,date,time,time,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_create_service_slot(uuid,uuid,date,time,time,integer) to authenticated;

create function public.hotel_confirm_service_booking(
 p_property uuid,p_enquiry uuid,p_resource uuid,p_slot uuid,p_request_key uuid,p_version integer
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_enquiry public.guest_enquiries%rowtype;v_resource public.hotel_service_resources%rowtype;
 v_slot public.hotel_service_availability_slots%rowtype;v_existing public.hotel_service_bookings%rowtype;v_id uuid;v_department text;
begin
 if v_actor is null or p_property is null or p_request_key is null then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_enquiry from public.guest_enquiries where property_id=p_property and id=p_enquiry for update;
 if not found then raise exception 'Enquiry unavailable' using errcode='42501';end if;
 v_department:=case when v_enquiry.kind='event' then 'events'
   when v_enquiry.kind='service' and v_enquiry.topic='facility_appointment' then 'facilities' else null end;
 if v_department is null or not (
  public.has_staff_role(p_property,array['owner','manager'])
  or (v_enquiry.assigned_to=v_actor and public.has_staff_role(p_property,array[v_department]))
 ) then raise exception 'Forbidden' using errcode='42501';end if;
 if v_enquiry.status in ('resolved','cancelled') then raise exception 'Enquiry is no longer active' using errcode='22023';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid enquiry version' using errcode='22023';end if;
 select * into v_existing from public.hotel_service_bookings where property_id=p_property and enquiry_id=p_enquiry for update;
 if found then
  if v_existing.request_key=p_request_key and v_existing.resource_id=p_resource and v_existing.slot_id=p_slot then
   return pg_catalog.jsonb_build_object('bookingId',v_existing.id,'status',v_existing.status,'version',v_existing.version);
  end if;
  raise exception 'This enquiry already has a confirmed arrangement' using errcode='23505';
 end if;
 if v_enquiry.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 select * into v_resource from public.hotel_service_resources where property_id=p_property and id=p_resource and department=v_department and active;
 if not found then raise exception 'Resource unavailable for this department' using errcode='22023';end if;
 select * into v_slot from public.hotel_service_availability_slots where property_id=p_property and id=p_slot and resource_id=p_resource and active for update;
 if not found or v_slot.service_date<>v_enquiry.preferred_date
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
revoke all on function public.hotel_confirm_service_booking(uuid,uuid,uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_confirm_service_booking(uuid,uuid,uuid,uuid,uuid,integer) to authenticated;

create function public.hotel_transition_service_booking(
 p_property uuid,p_booking uuid,p_status text,p_note text,p_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_booking public.hotel_service_bookings%rowtype;v_enquiry public.guest_enquiries%rowtype;v_department text;v_next text;
begin
 if p_status is null or p_status not in ('in_progress','exception','completed')
  or p_note is null or length(p_note)>1000 or (p_status='exception' and length(btrim(p_note))<5)
  or p_version is null or p_version<1 then raise exception 'Invalid arrangement update' using errcode='22023';end if;
 select * into v_booking from public.hotel_service_bookings where property_id=p_property and id=p_booking for update;
 if not found then raise exception 'Arrangement unavailable' using errcode='42501';end if;
 select * into v_enquiry from public.guest_enquiries where property_id=p_property and id=v_booking.enquiry_id for update;
 v_department:=case when v_enquiry.kind='event' then 'events' else 'facilities' end;
 if v_actor is null or not (public.has_staff_role(p_property,array['owner','manager'])
  or (v_enquiry.assigned_to=v_actor and public.has_staff_role(p_property,array[v_department]))) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_booking.status=p_status and v_booking.exception_note=case when p_status='exception' then btrim(p_note) else v_booking.exception_note end then return v_booking.status;end if;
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
revoke all on function public.hotel_transition_service_booking(uuid,uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_transition_service_booking(uuid,uuid,text,text,integer) to authenticated;

create function public.hotel_deactivate_service_slot(p_property uuid,p_slot uuid,p_active boolean,p_version integer)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_slot public.hotel_service_availability_slots%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_slot from public.hotel_service_availability_slots where property_id=p_property and id=p_slot for update;
 if not found or p_version is null or p_version<1 then raise exception 'Availability slot unavailable' using errcode='22023';end if;
 if v_slot.version<>p_version then raise exception 'Availability changed. Refresh before saving.' using errcode='40001';end if;
 if v_slot.active=p_active then return false;end if;
 if not p_active and v_slot.reserved_bookings>0 then raise exception 'A slot with confirmed arrangements cannot be removed' using errcode='23505';end if;
 update public.hotel_service_availability_slots set active=p_active,version=version+1 where property_id=p_property and id=p_slot;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'service_slot.updated','hotel_service_slot',p_slot,pg_catalog.jsonb_build_object('active',p_active));
 return true;
end $$;
revoke all on function public.hotel_deactivate_service_slot(uuid,uuid,boolean,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_deactivate_service_slot(uuid,uuid,boolean,integer) to authenticated;

create or replace function public.hotel_assign_event_enquiry(p_property uuid,p_enquiry uuid,p_assignee uuid,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_record public.guest_enquiries%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_assignee is null or not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_assignee and role='events' and active) then
  raise exception 'Events staff member unavailable' using errcode='22023';end if;
 select * into v_record from public.guest_enquiries where property_id=p_property and id=p_enquiry and kind='event' for update;
 if not found or v_record.status in ('resolved','cancelled') then raise exception 'Event enquiry unavailable' using errcode='22023';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid enquiry version' using errcode='22023';end if;
 if v_record.assigned_to is not distinct from p_assignee then return v_record.id;end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 update public.guest_enquiries set assigned_to=p_assignee,updated_at=now(),version=version+1 where property_id=p_property and id=p_enquiry;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'event_enquiry.assigned','guest_enquiry',p_enquiry,pg_catalog.jsonb_build_object('assignee_id',p_assignee,'status',v_record.status));
 return p_enquiry;
end $$;
revoke all on function public.hotel_assign_event_enquiry(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_event_enquiry(uuid,uuid,uuid,integer) to authenticated;

commit;
