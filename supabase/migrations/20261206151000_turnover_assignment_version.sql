-- Require a current task version for dispatch, like maintenance assignment.
-- Deploy this migration with the matching API and UI; old clients fail closed.
create function public.hotel_assign_turnover(
 p_property uuid,p_task uuid,p_assignee uuid,p_version integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_task public.housekeeping_tasks%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='housekeeping' and enabled) then
  raise exception 'Housekeeping disabled' using errcode='22023';
 end if;
 if p_task is null then raise exception 'Turnover unavailable' using errcode='22023';end if;
 if p_version is null or p_version<1 or p_version>2147483646 then
  raise exception 'Invalid task version' using errcode='22023';
 end if;
 if p_assignee is not null and not exists(
  select 1 from public.staff_memberships
  where property_id=p_property and user_id=p_assignee and role='housekeeping' and active
 ) then raise exception 'Housekeeping staff member unavailable' using errcode='22023';end if;
 select * into v_task from public.housekeeping_tasks
 where property_id=p_property and id=p_task and reservation_id is not null for update;
 if not found or v_task.status<>'pending' then raise exception 'Turnover unavailable for assignment' using errcode='22023';end if;
 if v_task.version<>p_version then raise exception 'This housekeeping task changed. Refresh before saving.' using errcode='40001';end if;
 if v_task.assignee_id is not distinct from p_assignee then return v_task.id;end if;
 update public.housekeeping_tasks set assignee_id=p_assignee,version=version+1 where property_id=p_property and id=p_task;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'housekeeping.turnover_assigned','housekeeping_task',p_task,
  pg_catalog.jsonb_build_object('assignee_id',p_assignee,'room_id',v_task.room_id));
 return p_task;
end $$;
-- Remove execute access from the obsolete overload. No caller may bypass the version check.
revoke all on function public.hotel_assign_turnover(uuid,uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function public.hotel_assign_turnover(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_turnover(uuid,uuid,uuid,integer) to authenticated;
