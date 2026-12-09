begin;

-- Keep invitation withdrawal independent of the email provider. A delivered
-- Auth link may still create an Auth identity, but it cannot grant hotel access.
alter table hotel_private.staff_invites
  add column revoked_at timestamptz,
  add column revoked_by uuid references auth.users(id);
alter table hotel_private.staff_invites
  add constraint staff_invite_revocation_pair
  check ((revoked_at is null) = (revoked_by is null));

-- Reissuing an invitation creates a fresh authorization window.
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
  invited_at=now(),expires_at=now()+interval '7 days',claimed_by=null,claimed_at=null,
  revoked_at=null,revoked_by=null returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_user,'staff.invited','staff_invite',v_id,pg_catalog.jsonb_build_object('role',p_role));
 return v_id;
end $$;

create or replace function public.hotel_claim_staff_invite(p_property uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_user uuid:=auth.uid();v_email text;v_confirmed timestamptz;v_invite hotel_private.staff_invites%rowtype;
begin
 if v_user is null or p_property is null then return false;end if;
 select lower(btrim(u.email)),u.email_confirmed_at into v_email,v_confirmed from auth.users u where u.id=v_user;
 if v_confirmed is null or v_email is null then return false;end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:staff:'||p_property::text||':'||v_email,0));
 select * into v_invite from hotel_private.staff_invites i
  where i.property_id=p_property and i.email=v_email and i.claimed_by is null
    and i.revoked_at is null and i.expires_at>now() for update;
 if not found then return false;end if;
 if exists(select 1 from public.staff_memberships m where m.property_id=p_property and m.user_id=v_user) then return false;end if;
 insert into public.staff_memberships(property_id,user_id,role,active) values(p_property,v_user,v_invite.role,true)
  on conflict(property_id,user_id) do nothing;
 if not found then return false;end if;
 update hotel_private.staff_invites set claimed_by=v_user,claimed_at=now() where id=v_invite.id and claimed_by is null;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,v_user,'staff.invitation_accepted','staff_membership',v_user,pg_catalog.jsonb_build_object('role',v_invite.role));
 return true;
end $$;

create function public.hotel_list_staff_invites(p_property uuid)
returns table(id uuid,email text,role text,invited_at timestamptz,expires_at timestamptz,expired boolean)
language plpgsql stable security definer set search_path='' as $$
begin
 if p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 return query select i.id,i.email,i.role,i.invited_at,i.expires_at,(i.expires_at<=now())
  from hotel_private.staff_invites i where i.property_id=p_property
   and i.claimed_by is null and i.revoked_at is null order by i.invited_at desc,i.id;
end $$;
revoke all on function public.hotel_list_staff_invites(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_staff_invites(uuid) to authenticated;

create function public.hotel_revoke_staff_invite(p_property uuid,p_invite uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_invite hotel_private.staff_invites%rowtype;
begin
 if v_actor is null or p_property is null or not public.has_staff_role(p_property,array['owner']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_invite is null then raise exception 'Invalid staff invitation' using errcode='22023';end if;
 select * into v_invite from hotel_private.staff_invites i
  where i.property_id=p_property and i.id=p_invite for update;
 if not found then raise exception 'Staff invitation not found' using errcode='22023';end if;
 if v_invite.claimed_by is not null then raise exception 'Staff invitation was already accepted' using errcode='40001';end if;
 if v_invite.revoked_at is not null then return false;end if;
 update hotel_private.staff_invites set revoked_at=now(),revoked_by=v_actor where id=p_invite;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,v_actor,'staff.invitation_revoked','staff_invite',p_invite,pg_catalog.jsonb_build_object('role',v_invite.role));
 return true;
end $$;
revoke all on function public.hotel_revoke_staff_invite(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_revoke_staff_invite(uuid,uuid) to authenticated;

commit;
