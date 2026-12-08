begin;
-- Protect the private invitation and reservation-policy data behind the existing RPCs.
alter table hotel_private.owner_invites enable row level security;
alter table hotel_private.staff_invites enable row level security;
alter table hotel_private.reservation_policy_snapshots enable row level security;
revoke all on hotel_private.owner_invites,hotel_private.staff_invites,hotel_private.reservation_policy_snapshots from public,anon,authenticated,service_role;
-- This legacy function bypasses invitation acceptance and can demote an owner.
-- Leave its signature in place for old clients but deny all public API roles.
revoke all on function public.add_hotel_staff(uuid,uuid,text) from public,anon,authenticated,service_role;
create or replace function public.hotel_invite_staff(p_property uuid,p_email text,p_role text)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_user uuid:=auth.uid();v_email text:=lower(btrim(coalesce(p_email,'')));v_id uuid;
begin
 if v_user is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(v_email)>254
  or p_role is null or p_role not in ('manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant') then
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
revoke all on function public.hotel_invite_staff(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_invite_staff(uuid,text,text) to authenticated;
commit;
