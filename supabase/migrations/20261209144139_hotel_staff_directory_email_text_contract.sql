-- Supabase auth.users.email is varchar; the RPC result declares text.
create or replace function public.hotel_list_staff_access(p_property uuid)
returns table(user_id uuid,email text,role text,active boolean,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 return query
  select m.user_id,coalesce(u.email::text,''),m.role,m.active,m.created_at
  from public.staff_memberships m
  join auth.users u on u.id=m.user_id
  where m.property_id=p_property
  order by (m.role='owner') desc,lower(coalesce(u.email::text,'')),m.user_id;
end $$;
revoke all on function public.hotel_list_staff_access(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_staff_access(uuid) to authenticated;

