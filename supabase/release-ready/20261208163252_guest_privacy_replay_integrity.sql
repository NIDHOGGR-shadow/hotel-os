-- Forward-only repair: terminal privacy decisions are immutable on replay.
-- Preserve the same service/staff RPC contracts. Normalize email comparisons.
create or replace function public.hotel_request_guest_privacy_action(
 p_property uuid,p_reference text,p_request uuid,p_kind text,p_email text default null,p_phone text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_reservation uuid;v_guest uuid;v_existing hotel_private.guest_privacy_requests%rowtype;
begin
 if p_request is null or p_kind is null or p_kind not in ('contact_change','data_access','data_erasure')
    or (p_kind='contact_change' and p_email is null and p_phone is null)
    or (p_kind<>'contact_change' and (p_email is not null or p_phone is not null))
    or (p_email is not null and (length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
    or (p_phone is not null and (length(p_phone)<7 or length(p_phone)>25 or p_phone !~ '^\+?[0-9][0-9 ()-]+$')) then
  raise exception 'Invalid privacy request' using errcode='22023';
 end if;
 select x.reservation_id,x.guest_id into v_reservation,v_guest
 from public.hotel_guest_for_verified_reference(p_property,p_reference) x;
 if v_guest is null then raise exception 'Stay unavailable' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:privacy-request:'||p_request::text,0));
 select * into v_existing from hotel_private.guest_privacy_requests where id=p_request;
 if found then
  if v_existing.property_id<>p_property or v_existing.guest_id<>v_guest or v_existing.kind<>p_kind
     or v_existing.requested_email is distinct from lower(p_email) or v_existing.requested_phone is distinct from p_phone then
   raise exception 'Conflicting privacy request' using errcode='23505';
  end if;
  return v_existing.id;
 end if;
 insert into hotel_private.guest_privacy_requests(id,property_id,reservation_id,guest_id,kind,requested_email,requested_phone)
 values(p_request,p_property,v_reservation,v_guest,p_kind,lower(p_email),p_phone);
 insert into public.audit_events(property_id,action,entity_type,entity_id,details)
 values(p_property,'guest.privacy_requested','guest',v_guest,jsonb_build_object('request_id',p_request,'kind',p_kind));
 return p_request;
end $$;

create or replace function public.hotel_decide_guest_privacy_request(p_property uuid,p_request uuid,p_status text)
returns text language plpgsql security definer set search_path='' as $$
declare v_request hotel_private.guest_privacy_requests%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_status is null or p_status not in ('in_progress','completed','declined') then raise exception 'Invalid privacy decision' using errcode='22023';end if;
 select * into v_request from hotel_private.guest_privacy_requests
 where property_id=p_property and id=p_request for update;
 if not found then raise exception 'Privacy request unavailable' using errcode='22023';end if;
 if v_request.status=p_status then return v_request.status;end if;
 if v_request.status in ('completed','declined') then
  raise exception 'Privacy request already decided' using errcode='23505';end if;
 if p_status='completed' and v_request.kind='contact_change' then
  update public.guests set email=coalesce(v_request.requested_email,email),phone=coalesce(v_request.requested_phone,phone)
  where property_id=p_property and id=v_request.guest_id;
  if not found then raise exception 'Guest unavailable' using errcode='42501';end if;
 end if;
 update hotel_private.guest_privacy_requests set status=p_status,decided_by=auth.uid(),
  decided_at=case when p_status in ('completed','declined') then now() else null end
 where property_id=p_property and id=p_request;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'guest.privacy_decided','guest',v_request.guest_id,
  jsonb_build_object('request_id',p_request,'kind',v_request.kind,'status',p_status));
 return p_status;
end $$;

revoke all on function public.hotel_request_guest_privacy_action(uuid,text,uuid,text,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_request_guest_privacy_action(uuid,text,uuid,text,text,text) to service_role;
revoke all on function public.hotel_decide_guest_privacy_request(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_guest_privacy_request(uuid,uuid,text) to authenticated;
