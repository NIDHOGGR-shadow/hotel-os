-- The guest asks for a staff handoff. Only a staff decision can move the stay.
create unique index guest_one_open_stay_handoff
 on public.guest_requests(property_id,reservation_id,category)
 where category in ('arrival_handoff','departure_handoff') and status='open';

create policy staff_scope_stay_handoff on public.guest_requests
 as restrictive for select to authenticated using (
 category not in ('arrival_handoff','departure_handoff') or
 public.has_staff_role(property_id,array['owner','manager','front_desk'])
);

create function public.hotel_request_stay_handoff(
 p_property uuid,p_reference text,p_request uuid,p_category text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_stay public.reservations%rowtype;v_existing public.guest_requests%rowtype;v_today date;
begin
 if p_request is null or p_category is null or p_category not in ('arrival_handoff','departure_handoff') then
  raise exception 'Invalid stay handoff' using errcode='22023';
 end if;
 select r.* into v_stay from public.hotel_checkout_sessions c
 join public.reservations r on r.property_id=c.property_id and r.id=c.reservation_id
 where c.property_id=p_property and c.reference=p_reference and c.status='verified' for update of r;
 if not found then raise exception 'Stay unavailable' using errcode='42501';end if;
 select * into v_existing from public.guest_requests where id=p_request;
 if found then
  if v_existing.property_id<>p_property or v_existing.reservation_id is distinct from v_stay.id
     or v_existing.category<>p_category then
   raise exception 'Conflicting stay handoff' using errcode='23505';
  end if;
  return v_existing.id;
 end if;
 select (now() at time zone timezone)::date into v_today from public.properties where id=p_property;
 if (p_category='arrival_handoff' and
     (v_stay.status<>'confirmed' or v_today<v_stay.check_in or v_today>=v_stay.check_out))
    or (p_category='departure_handoff' and v_stay.status<>'checked_in') then
  raise exception 'This stay cannot request that handoff now' using errcode='22023';
 end if;
 select * into v_existing from public.guest_requests
 where property_id=p_property and reservation_id=v_stay.id and category=p_category and status='open';
 if found then return v_existing.id;end if;
 insert into public.guest_requests(id,property_id,reservation_id,category,detail)
 values(p_request,p_property,v_stay.id,p_category,'Requested through verified guest checkout');
 insert into public.audit_events(property_id,action,entity_type,entity_id,details)
 values(p_property,'reservation.handoff_requested','reservation',v_stay.id,jsonb_build_object('request_id',p_request,'category',p_category));
 return p_request;
end $$;
revoke all on function public.hotel_request_stay_handoff(uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_request_stay_handoff(uuid,text,uuid,text) to service_role;

create function public.hotel_decide_stay_handoff(
 p_property uuid,p_request uuid,p_approve boolean
) returns text language plpgsql security definer set search_path='' as $$
declare v_request public.guest_requests%rowtype;v_next text;
begin
 if not public.has_staff_role(p_property,array['owner','manager','front_desk']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_approve is null then raise exception 'Invalid handoff decision' using errcode='22023';end if;
 select * into v_request from public.guest_requests
 where property_id=p_property and id=p_request and category in ('arrival_handoff','departure_handoff') for update;
 if not found then raise exception 'Handoff unavailable' using errcode='22023';end if;
 v_next:=case when p_approve then 'resolved' else 'cancelled' end;
 if v_request.status=v_next then return v_next;end if;
 if v_request.status<>'open' then raise exception 'Handoff already decided' using errcode='23505';end if;
 if p_approve then
  perform public.change_reservation_status(p_property,v_request.reservation_id,
   case when v_request.category='arrival_handoff' then 'checked_in' else 'checked_out' end);
 end if;
 update public.guest_requests set status=v_next where property_id=p_property and id=p_request;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'reservation.handoff_decided','reservation',v_request.reservation_id,
  jsonb_build_object('request_id',p_request,'approved',p_approve));
 return v_next;
end $$;
revoke all on function public.hotel_decide_stay_handoff(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_stay_handoff(uuid,uuid,boolean) to authenticated;

grant select (id,property_id,reservation_id,category,status,created_at) on public.guest_requests to service_role;
