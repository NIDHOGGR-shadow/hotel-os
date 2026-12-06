begin;

-- The staff directory exposes only the minimum identity fields to an active
-- property owner. Managers continue to use the existing scoped membership read.
create function public.hotel_list_staff_access(p_property uuid)
returns table(user_id uuid,email text,role text,active boolean,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 return query
  select m.user_id,coalesce(u.email,'')::text,m.role,m.active,m.created_at
  from public.staff_memberships m
  join auth.users u on u.id=m.user_id
  where m.property_id=p_property
  order by (m.role='owner') desc,lower(coalesce(u.email,'')),m.user_id;
end $$;
revoke all on function public.hotel_list_staff_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_staff_access(uuid) to authenticated;

-- Owner-controlled access changes are atomic, property-scoped and auditable.
-- Ownership itself requires a separate transfer process and cannot be edited here.
create function public.hotel_update_staff_access(
 p_property uuid,p_user uuid,p_expected_role text,p_expected_active boolean,
 p_role text,p_active boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_target public.staff_memberships%rowtype;
begin
 if v_actor is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_user is null or p_expected_active is null or p_active is null or
    p_expected_role not in ('manager','front_desk','concierge','facilities','restaurant','inventory','housekeeping','accountant') or
    p_role not in ('manager','front_desk','concierge','facilities','restaurant','inventory','housekeeping','accountant') then
  raise exception 'Invalid staff access update' using errcode='22023';
 end if;
 select * into v_target from public.staff_memberships
  where property_id=p_property and user_id=p_user for update;
 if not found then raise exception 'Staff access not found' using errcode='22023';end if;
 if v_target.role='owner' then raise exception 'Owner access cannot be changed here' using errcode='42501';end if;
 if v_target.role is distinct from p_expected_role or v_target.active is distinct from p_expected_active then
  raise exception 'Staff access changed' using errcode='40001';
 end if;
 if v_target.role=p_role and v_target.active=p_active then
  return jsonb_build_object('changed',false,'role',v_target.role,'active',v_target.active);
 end if;
 update public.staff_memberships set role=p_role,active=p_active
  where property_id=p_property and user_id=p_user;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,v_actor,'staff.access_updated','staff_membership',p_user,
   jsonb_build_object('role_from',v_target.role,'role_to',p_role,
    'active_from',v_target.active,'active_to',p_active));
 return jsonb_build_object('changed',true,'role',p_role,'active',p_active);
end $$;
revoke all on function public.hotel_update_staff_access(uuid,uuid,text,boolean,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_staff_access(uuid,uuid,text,boolean,text,boolean) to authenticated;

commit;
