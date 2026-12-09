-- Facility appointment enquiries are routed for follow-up only; no facility
-- slot is reserved until the hotel has checked its own capacity and confirmed.
alter table public.staff_memberships drop constraint staff_memberships_role_check;
alter table public.staff_memberships add constraint staff_memberships_role_check
 check(role in ('owner','manager','front_desk','concierge','facilities','restaurant','inventory','housekeeping','accountant'));
alter table hotel_private.staff_invites drop constraint staff_invites_role_check;
alter table hotel_private.staff_invites add constraint staff_invites_role_check
 check(role in ('manager','front_desk','concierge','facilities','restaurant','inventory','housekeeping','accountant'));

create or replace function public.hotel_invite_staff(p_property uuid,p_email text,p_role text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_email text:=lower(btrim(coalesce(p_email,'')));v_id uuid;
begin
 if v_user is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(v_email)>254
  or p_role not in ('manager','front_desk','concierge','facilities','restaurant','inventory','housekeeping','accountant') then
  raise exception 'Invalid staff invitation' using errcode='22023';end if;
 insert into hotel_private.staff_invites(property_id,email,role,invited_by,invited_at,expires_at)
 values(p_property,v_email,p_role,v_user,now(),now()+interval '7 days')
 on conflict(property_id,email) do update set role=excluded.role,invited_by=excluded.invited_by,
  invited_at=now(),expires_at=now()+interval '7 days',claimed_by=null,claimed_at=null returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_user,'staff.invited','staff_invite',v_id,pg_catalog.jsonb_build_object('role',p_role));
 return v_id;
end $$;

drop policy concierge_view_guest_service_enquiries on public.guest_enquiries;
create policy concierge_view_guest_service_enquiries on public.guest_enquiries
 for select to authenticated using (
  kind='service' and topic in ('concierge','transport') and assigned_to=auth.uid()
  and public.has_staff_role(property_id,array['concierge'])
 );
create policy facilities_view_appointment_enquiries on public.guest_enquiries
 for select to authenticated using (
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
  public.has_staff_role(e.property_id,array['owner','manager','front_desk'])
  or (e.kind='dining' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic='room_service' and public.has_staff_role(e.property_id,array['restaurant']))
  or (e.kind='service' and e.topic in ('housekeeping','laundry') and public.has_staff_role(e.property_id,array['housekeeping']))
  or (e.kind='service' and e.topic in ('concierge','transport') and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['concierge']))
  or (e.kind='service' and e.topic='facility_appointment' and e.assigned_to=v_actor and public.has_staff_role(e.property_id,array['facilities']))
 ) for update;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 if v_record.status=p_status and v_record.staff_note=p_note then return v_record.id;end if;
 update public.guest_enquiries set status=p_status,staff_note=p_note,handled_by=v_actor,updated_at=now(),version=version+1 where id=v_record.id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'guest_enquiry.updated','guest_enquiry',v_record.id,pg_catalog.jsonb_build_object('from',v_record.status,'to',p_status));
 return v_record.id;
end $$;
revoke all on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) from public,anon;
grant execute on function public.hotel_update_enquiry(uuid,uuid,text,text,integer) to authenticated;

create function public.hotel_assign_facility_enquiry(p_property uuid,p_enquiry uuid,p_assignee uuid,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_record public.guest_enquiries%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_assignee is null or not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_assignee and role='facilities' and active) then
  raise exception 'Facilities staff member unavailable' using errcode='22023';end if;
 select * into v_record from public.guest_enquiries where property_id=p_property and id=p_enquiry and kind='service' and topic='facility_appointment' for update;
 if not found or v_record.status in ('resolved','cancelled') then raise exception 'Facility appointment enquiry unavailable' using errcode='22023';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid enquiry version' using errcode='22023';end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 if v_record.assigned_to is not distinct from p_assignee then return v_record.id;end if;
 update public.guest_enquiries set assigned_to=p_assignee,updated_at=now(),version=version+1 where property_id=p_property and id=p_enquiry;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'facility_enquiry.assigned','guest_enquiry',p_enquiry,pg_catalog.jsonb_build_object('assignee_id',p_assignee,'status',v_record.status));
 return p_enquiry;
end $$;
revoke all on function public.hotel_assign_facility_enquiry(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_facility_enquiry(uuid,uuid,uuid,integer) to authenticated;
