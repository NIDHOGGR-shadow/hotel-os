-- Public signup must not grant a privileged hotel owner role. Property
-- provisioning is a trusted server operation; the owner claims its invitation
-- only after Supabase Auth confirms the matching email.
revoke all on function public.create_hotel_property(text,text)
  from public,anon,authenticated,service_role;
drop function public.create_hotel_property(text,text);

create table hotel_private.property_provisioning_requests (
  request_key uuid primary key,
  property_id uuid not null unique references public.properties(id) on delete cascade,
  property_name text not null,
  timezone text not null,
  owner_email text not null,
  created_at timestamptz not null default now()
);
alter table hotel_private.property_provisioning_requests enable row level security;
revoke all on table hotel_private.property_provisioning_requests from public,anon,authenticated,service_role;

create function public.hotel_provision_property(
  p_name text,p_timezone text,p_owner_email text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_id uuid;
  v_name text:=btrim(coalesce(p_name,''));
  v_timezone text:=btrim(coalesce(p_timezone,''));
  v_email text:=lower(btrim(coalesce(p_owner_email,'')));
  v_existing hotel_private.property_provisioning_requests%rowtype;
begin
  if p_request_key is null or length(v_name) not between 2 and 140
     or v_timezone='' or not exists(select 1 from pg_catalog.pg_timezone_names where name=v_timezone)
     or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Invalid property provisioning request' using errcode='22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('hotel:property-provision:'||p_request_key::text,0)
  );
  select * into v_existing from hotel_private.property_provisioning_requests
    where request_key=p_request_key for update;
  if found then
    if v_existing.property_name is distinct from v_name
       or v_existing.timezone is distinct from v_timezone
       or v_existing.owner_email is distinct from v_email then
      raise exception 'Provisioning key belongs to another request' using errcode='23505';
    end if;
    return v_existing.property_id;
  end if;

  insert into public.properties(name,timezone) values(v_name,v_timezone) returning id into v_id;
  insert into public.property_features(property_id,feature) values
    (v_id,'reservations'),(v_id,'restaurant'),(v_id,'inventory'),
    (v_id,'housekeeping'),(v_id,'messaging'),(v_id,'reporting');
  insert into hotel_private.owner_invites(property_id,email) values(v_id,v_email);
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
    values(v_id,null,'property.provisioned','property',v_id,
      pg_catalog.jsonb_build_object('owner_invitation_required',true));
  insert into hotel_private.property_provisioning_requests(
    request_key,property_id,property_name,timezone,owner_email
  ) values(p_request_key,v_id,v_name,v_timezone,v_email);
  return v_id;
end;
$$;
revoke all on function public.hotel_provision_property(text,text,text,uuid)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_provision_property(text,text,text,uuid) to service_role;
