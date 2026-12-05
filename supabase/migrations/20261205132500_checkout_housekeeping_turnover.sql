-- Checkout starts one cleaning task when housekeeping is enabled.
alter table public.housekeeping_tasks add column reservation_id uuid;
alter table public.housekeeping_tasks add constraint housekeeping_turnover_reservation_fk
 foreign key(property_id,reservation_id) references public.reservations(property_id,id);
create unique index housekeeping_one_turnover_per_stay
 on public.housekeeping_tasks(property_id,reservation_id) where reservation_id is not null;

create function hotel_private.queue_checkout_turnover() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.room_id is not null and exists(select 1 from public.property_features
     where property_id=new.property_id and feature='housekeeping' and enabled) then
  insert into public.housekeeping_tasks(property_id,room_id,reservation_id)
  values(new.property_id,new.room_id,new.id)
  on conflict (property_id,reservation_id) where reservation_id is not null do nothing;
 end if;
 return new;
end $$;
revoke all on function hotel_private.queue_checkout_turnover() from public,anon,authenticated,service_role;
create trigger reservation_checkout_turnover after update of status on public.reservations
 for each row when (old.status='checked_in' and new.status='checked_out')
 execute function hotel_private.queue_checkout_turnover();

create function public.hotel_update_turnover(
 p_property uuid,p_task uuid,p_status text
) returns text language plpgsql security definer set search_path='' as $$
declare v_task public.housekeeping_tasks%rowtype;v_condition text;v_next_condition text;
begin
 if not public.has_staff_role(p_property,array['owner','manager','housekeeping']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('in_progress','completed') then
  raise exception 'Invalid housekeeping transition' using errcode='22023';
 end if;
 select * into v_task from public.housekeeping_tasks
  where property_id=p_property and id=p_task and reservation_id is not null for update;
 if not found then raise exception 'Turnover unavailable' using errcode='22023';end if;
 if v_task.assignee_id is not null and v_task.assignee_id<>auth.uid() and
    not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if v_task.status=p_status then return p_status;end if;
 if not ((v_task.status='pending' and p_status='in_progress')
      or (v_task.status='in_progress' and p_status='completed')) then
  raise exception 'Invalid housekeeping transition' using errcode='22023';
 end if;
 select condition into v_condition from public.rooms
  where property_id=p_property and id=v_task.room_id for update;
 if v_condition is null
    or (p_status='in_progress' and v_condition not in ('dirty','cleaning'))
    or (p_status='completed' and v_condition<>'cleaning')
    or exists(
   select 1 from public.reservations where property_id=p_property and room_id=v_task.room_id and status='checked_in'
 ) or exists(select 1 from public.housekeeping_tasks where property_id=p_property and room_id=v_task.room_id
   and reservation_id is not null and created_at>v_task.created_at) then
  raise exception 'Room requires staff review before turnover' using errcode='22023';
 end if;
 v_next_condition:=case when p_status='completed' then 'ready' else 'cleaning' end;
 update public.housekeeping_tasks set status=p_status,assignee_id=coalesce(assignee_id,auth.uid())
 where id=p_task and property_id=p_property;
 update public.rooms set condition=v_next_condition where id=v_task.room_id and property_id=p_property;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'housekeeping.turnover_updated','housekeeping_task',p_task,
  jsonb_build_object('status',p_status,'room_id',v_task.room_id,'condition',v_next_condition));
 return p_status;
end $$;
revoke all on function public.hotel_update_turnover(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_turnover(uuid,uuid,text) to authenticated;
