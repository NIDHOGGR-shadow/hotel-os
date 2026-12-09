-- A completed cleaning remains unavailable until a manager inspects it.
alter table public.housekeeping_tasks
 add constraint housekeeping_tasks_property_id_unique unique(property_id,id),
 add column inspection_status text not null default 'not_required'
  check(inspection_status in ('not_required','pending','passed','reclean','maintenance')),
 add column version integer not null default 1 check(version>0),
 add column inspected_by uuid references auth.users(id) on delete set null,
 add column inspected_at timestamptz;

create table public.housekeeping_task_inspections(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 task_id uuid not null,
 inspector_id uuid not null references auth.users(id),
 outcome text not null check(outcome in ('passed','reclean','maintenance')),
 checklist jsonb not null check(jsonb_typeof(checklist)='object'),
 notes text not null default '' check(length(notes)<=1000),
 created_at timestamptz not null default now(),
 foreign key(property_id,task_id) references public.housekeeping_tasks(property_id,id) on delete cascade
);
create index housekeeping_inspections_task on public.housekeeping_task_inspections(property_id,task_id,created_at desc);
alter table public.housekeeping_task_inspections enable row level security;
revoke all on public.housekeeping_task_inspections from public,anon,authenticated;
grant select on public.housekeeping_task_inspections to authenticated;
create policy managers_review_housekeeping_inspections on public.housekeeping_task_inspections
 for select to authenticated using (public.has_staff_role(property_id,array['owner','manager']));

create table public.room_maintenance_issues(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 room_id uuid not null,
 task_id uuid not null,
 reported_by uuid not null references auth.users(id),
 assigned_to uuid references auth.users(id) on delete set null,
 status text not null default 'open' check(status in ('open','in_progress','resolved')),
 details text not null check(length(details) between 10 and 1000),
 checklist jsonb not null check(jsonb_typeof(checklist)='object'),
 resolution_note text not null default '' check(length(resolution_note)<=1000),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 resolved_at timestamptz,
 foreign key(property_id,room_id) references public.rooms(property_id,id),
 foreign key(property_id,task_id) references public.housekeeping_tasks(property_id,id)
);
create unique index one_open_maintenance_issue_per_task on public.room_maintenance_issues(property_id,task_id) where status<>'resolved';
create index room_maintenance_queue on public.room_maintenance_issues(property_id,status,created_at desc);
alter table public.room_maintenance_issues enable row level security;
revoke all on public.room_maintenance_issues from public,anon,authenticated;
grant select on public.room_maintenance_issues to authenticated;
create policy staff_view_room_maintenance_issues on public.room_maintenance_issues
 for select to authenticated using (
  public.has_staff_role(property_id,array['owner','manager'])
  or (assigned_to=auth.uid() and public.has_staff_role(property_id,array['facilities']))
 );

create or replace function public.hotel_update_turnover(p_property uuid,p_task uuid,p_status text)
returns text language plpgsql security definer set search_path='' as $$
declare v_task public.housekeeping_tasks%rowtype;v_condition text;
begin
 if not public.has_staff_role(p_property,array['owner','manager','housekeeping']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_status is null or p_status not in ('in_progress','completed') then raise exception 'Invalid housekeeping transition' using errcode='22023';end if;
 select * into v_task from public.housekeeping_tasks where property_id=p_property and id=p_task and reservation_id is not null for update;
 if not found then raise exception 'Turnover unavailable' using errcode='22023';end if;
 if v_task.assignee_id is not null and v_task.assignee_id<>auth.uid() and not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_task.status=p_status then return p_status;end if;
 if not ((v_task.status='pending' and p_status='in_progress') or (v_task.status='in_progress' and p_status='completed')) then
  raise exception 'Invalid housekeeping transition' using errcode='22023';end if;
 select condition into v_condition from public.rooms where property_id=p_property and id=v_task.room_id for update;
 if v_condition is null or (p_status='in_progress' and v_condition not in ('dirty','cleaning'))
  or (p_status='completed' and v_condition<>'cleaning')
  or exists(select 1 from public.reservations where property_id=p_property and room_id=v_task.room_id and status='checked_in')
  or exists(select 1 from public.housekeeping_tasks where property_id=p_property and room_id=v_task.room_id and reservation_id is not null and created_at>v_task.created_at) then
  raise exception 'Room requires staff review before turnover' using errcode='22023';end if;
 update public.housekeeping_tasks set status=p_status,assignee_id=coalesce(assignee_id,auth.uid()),
  inspection_status=case when p_status='completed' then 'pending' else inspection_status end,version=version+1
  where property_id=p_property and id=p_task;
 update public.rooms set condition='cleaning' where property_id=p_property and id=v_task.room_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'housekeeping.turnover_updated','housekeeping_task',p_task,
  pg_catalog.jsonb_build_object('status',p_status,'room_id',v_task.room_id,'inspection_status',case when p_status='completed' then 'pending' else v_task.inspection_status end));
 return p_status;
end $$;
revoke all on function public.hotel_update_turnover(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_turnover(uuid,uuid,text) to authenticated;

create function public.hotel_inspect_turnover(
 p_property uuid,p_task uuid,p_outcome text,p_checklist jsonb,p_notes text,p_version integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_task public.housekeeping_tasks%rowtype;v_failed text[];v_inspection uuid;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_outcome not in ('passed','reclean','maintenance') or p_checklist is null or jsonb_typeof(p_checklist)<>'object'
  or p_checklist-'bathroom'-'linen'-'surfaces'-'amenities'-'safety'<>'{}'::jsonb
  or not (p_checklist ?& array['bathroom','linen','surfaces','amenities','safety'])
  or jsonb_typeof(p_checklist->'bathroom')<>'boolean' or jsonb_typeof(p_checklist->'linen')<>'boolean'
  or jsonb_typeof(p_checklist->'surfaces')<>'boolean' or jsonb_typeof(p_checklist->'amenities')<>'boolean'
  or jsonb_typeof(p_checklist->'safety')<>'boolean' or p_notes is null or length(p_notes)>1000
  or (p_outcome<>'passed' and length(btrim(p_notes))<10) then
  raise exception 'Invalid housekeeping inspection' using errcode='22023';end if;
 select array_agg(key order by key) into v_failed from jsonb_each(p_checklist) where value<>'true'::jsonb;
 if (p_outcome='passed' and coalesce(cardinality(v_failed),0)>0)
  or (p_outcome<>'passed' and coalesce(cardinality(v_failed),0)=0) then
  raise exception 'Inspection checklist does not match the decision' using errcode='22023';end if;
 select * into v_task from public.housekeeping_tasks where property_id=p_property and id=p_task and reservation_id is not null for update;
 if not found or v_task.status<>'completed' or v_task.inspection_status<>'pending' then raise exception 'Room is not awaiting inspection' using errcode='22023';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid inspection version' using errcode='22023';end if;
 if v_task.version<>p_version then raise exception 'This room task changed. Refresh before inspecting.' using errcode='40001';end if;
 if exists(select 1 from public.reservations where property_id=p_property and room_id=v_task.room_id and status='checked_in') then
  raise exception 'Room is occupied and requires staff review' using errcode='22023';end if;
 if p_outcome='maintenance' and exists(select 1 from public.room_maintenance_issues where property_id=p_property and task_id=p_task and status<>'resolved') then
  raise exception 'Maintenance issue already open' using errcode='23505';end if;
 insert into public.housekeeping_task_inspections(property_id,task_id,inspector_id,outcome,checklist,notes)
 values(p_property,p_task,auth.uid(),p_outcome,p_checklist,btrim(p_notes)) returning id into v_inspection;
 update public.housekeeping_tasks set inspection_status=p_outcome,inspected_by=auth.uid(),inspected_at=now(),version=version+1,
  status=case when p_outcome='reclean' then 'in_progress' else status end
  where property_id=p_property and id=p_task;
 update public.rooms set condition=case when p_outcome='passed' then 'ready' when p_outcome='maintenance' then 'maintenance' else 'cleaning' end
  where property_id=p_property and id=v_task.room_id;
 if p_outcome='maintenance' then
  insert into public.room_maintenance_issues(property_id,room_id,task_id,reported_by,details,checklist)
  values(p_property,v_task.room_id,p_task,auth.uid(),btrim(p_notes),p_checklist);
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'housekeeping.room_inspected','housekeeping_task',p_task,
  pg_catalog.jsonb_build_object('outcome',p_outcome,'inspection_id',v_inspection,'failed_items',coalesce(to_jsonb(v_failed),'[]'::jsonb)));
 if p_outcome='maintenance' then
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,auth.uid(),'housekeeping.maintenance_escalated','room_maintenance_issue',
   (select id from public.room_maintenance_issues where property_id=p_property and task_id=p_task and status='open'),
   pg_catalog.jsonb_build_object('room_id',v_task.room_id,'task_id',p_task));
 end if;
 return v_inspection;
end $$;
revoke all on function public.hotel_inspect_turnover(uuid,uuid,text,jsonb,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_inspect_turnover(uuid,uuid,text,jsonb,text,integer) to authenticated;

create function public.hotel_assign_maintenance_issue(p_property uuid,p_issue uuid,p_assignee uuid,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_issue public.room_maintenance_issues%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_assignee is not null and not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_assignee and role='facilities' and active) then
  raise exception 'Facilities staff member unavailable' using errcode='22023';end if;
 select * into v_issue from public.room_maintenance_issues where property_id=p_property and id=p_issue for update;
 if not found or v_issue.status='resolved' then raise exception 'Maintenance issue unavailable' using errcode='22023';end if;
 if p_version is null or p_version<1 then raise exception 'Invalid issue version' using errcode='22023';end if;
 if v_issue.version<>p_version then raise exception 'This maintenance issue changed. Refresh before saving.' using errcode='40001';end if;
 if v_issue.assigned_to is not distinct from p_assignee then return v_issue.id;end if;
 update public.room_maintenance_issues set assigned_to=p_assignee,version=version+1,updated_at=now() where property_id=p_property and id=p_issue;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'maintenance.issue_assigned','room_maintenance_issue',p_issue,pg_catalog.jsonb_build_object('assignee_id',p_assignee));
 return p_issue;
end $$;
revoke all on function public.hotel_assign_maintenance_issue(uuid,uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_maintenance_issue(uuid,uuid,uuid,integer) to authenticated;

create function public.hotel_update_maintenance_issue(p_property uuid,p_issue uuid,p_status text,p_note text,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_issue public.room_maintenance_issues%rowtype;
begin
 if p_status not in ('in_progress','resolved') or p_note is null or length(p_note)>1000
  or (p_status='resolved' and length(btrim(p_note))<10) or p_version is null or p_version<1 then
  raise exception 'Invalid maintenance update' using errcode='22023';end if;
 select * into v_issue from public.room_maintenance_issues where property_id=p_property and id=p_issue for update;
 if not found then raise exception 'Maintenance issue unavailable' using errcode='22023';end if;
 if not (public.has_staff_role(p_property,array['owner','manager']) or
  (v_issue.assigned_to=auth.uid() and public.has_staff_role(p_property,array['facilities']))) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_issue.version<>p_version then raise exception 'This maintenance issue changed. Refresh before saving.' using errcode='40001';end if;
 if not ((v_issue.status='open' and p_status='in_progress') or (v_issue.status='in_progress' and p_status='resolved')) then
  raise exception 'Invalid maintenance transition' using errcode='22023';end if;
 if p_status='resolved' and exists(select 1 from public.reservations where property_id=p_property and room_id=v_issue.room_id and status='checked_in') then
  raise exception 'Occupied room cannot return to housekeeping' using errcode='22023';end if;
 update public.room_maintenance_issues set status=p_status,resolution_note=btrim(p_note),version=version+1,updated_at=now(),
  resolved_at=case when p_status='resolved' then now() else null end where property_id=p_property and id=p_issue;
 if p_status='resolved' then
  update public.rooms set condition='dirty' where property_id=p_property and id=v_issue.room_id;
  update public.housekeeping_tasks set status='pending',inspection_status='reclean',version=version+1
   where property_id=p_property and id=v_issue.task_id and status='completed';
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'maintenance.issue_updated','room_maintenance_issue',p_issue,
  pg_catalog.jsonb_build_object('status',p_status,'task_id',v_issue.task_id));
 return v_issue.id;
end $$;
revoke all on function public.hotel_update_maintenance_issue(uuid,uuid,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_maintenance_issue(uuid,uuid,text,text,integer) to authenticated;

-- The older generic room condition control must not bypass the new inspection
-- gate for active checkout turnover tasks or unresolved maintenance issues.
create or replace function public.set_hotel_room_condition(p_property uuid,p_room uuid,p_condition text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.has_staff_role(p_property,array['owner','manager','front_desk','housekeeping']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_condition not in ('ready','dirty','cleaning','maintenance') then raise exception 'Invalid room condition' using errcode='22023';end if;
 if p_condition='ready' and exists(select 1 from public.housekeeping_tasks where property_id=p_property and room_id=p_room
   and reservation_id is not null and status<>'cancelled'
   and (status in ('pending','in_progress') or inspection_status in ('pending','reclean','maintenance'))) then
  raise exception 'Room needs an approved cleaning inspection before it can be ready' using errcode='22023';end if;
 update public.rooms set condition=p_condition where property_id=p_property and id=p_room;
 if not found then raise exception 'Room not found';end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'room.condition_changed','room',p_room,pg_catalog.jsonb_build_object('condition',p_condition));
end $$;
revoke all on function public.set_hotel_room_condition(uuid,uuid,text) from public,anon;
grant execute on function public.set_hotel_room_condition(uuid,uuid,text) to authenticated;
