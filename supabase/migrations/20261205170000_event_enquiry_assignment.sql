-- Event enquiries are leads until front desk confirms feasibility. This
-- assignment records ownership only; it does not reserve an event space.
alter table public.guest_enquiries
 add column assigned_to uuid references auth.users(id) on delete set null;

create function public.hotel_assign_event_enquiry(
 p_property uuid,p_enquiry uuid,p_assignee uuid,p_version integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_record public.guest_enquiries%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_assignee is null or not exists(
  select 1 from public.staff_memberships
  where property_id=p_property and user_id=p_assignee and role='front_desk' and active
 ) then raise exception 'Front desk staff member unavailable' using errcode='22023';end if;
 select * into v_record from public.guest_enquiries
 where property_id=p_property and id=p_enquiry and kind='event' for update;
 if not found or v_record.status in ('resolved','cancelled') then
  raise exception 'Event enquiry unavailable' using errcode='22023';
 end if;
 if p_version is null or p_version<1 then raise exception 'Invalid enquiry version' using errcode='22023';end if;
 if v_record.version<>p_version then raise exception 'This enquiry changed. Refresh before saving.' using errcode='40001';end if;
 if v_record.assigned_to is not distinct from p_assignee then return v_record.id;end if;
 update public.guest_enquiries set assigned_to=p_assignee,updated_at=now(),version=version+1
 where property_id=p_property and id=p_enquiry;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'event_enquiry.assigned','guest_enquiry',p_enquiry,
  jsonb_build_object('assignee_id',p_assignee,'status',v_record.status));
 return p_enquiry;
end $$;
revoke all on function public.hotel_assign_event_enquiry(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_event_enquiry(uuid,uuid,uuid,integer) to authenticated;
