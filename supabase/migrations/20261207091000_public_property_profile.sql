begin;
set local lock_timeout='1500ms';
-- Public presentation is separate from the operating property name and payment
-- settings. No existing property is published or enabled by this migration.
create function hotel_private.valid_public_profile(p_property uuid,p_content jsonb) returns boolean
language plpgsql immutable set search_path='' as $validate$
declare k text; v text; s jsonb; services text[]:=array[]::text[];
begin
 if p_property is null or p_content is null or jsonb_typeof(p_content)<>'object' then return false;end if;
 if (select count(*) from jsonb_object_keys(p_content))<>8 or not (p_content ?& array['name','description','address','email','phone','logoPath','heroPath','services']) then return false;end if;
 foreach k in array array['name','description','address','email','phone','logoPath','heroPath'] loop
  if jsonb_typeof(p_content->k) is distinct from 'string' then return false;end if;
  v:=p_content->>k;
  if v<>btrim(v) or v ~ '[[:cntrl:]]' or length(v)>(case k when 'name' then 140 when 'description' then 1600 when 'address' then 300 when 'email' then 254 when 'phone' then 25 else 160 end) then return false;end if;
 end loop;
 if length(p_content->>'name')<2 or (p_content->>'email'<>'' and p_content->>'email' !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') or (p_content->>'phone'<>'' and p_content->>'phone' !~ '^[+0-9 ()-]{7,25}$') then return false;end if;
 foreach k in array array['logoPath','heroPath'] loop
  v:=p_content->>k;
  if v<>'' and v !~ ('^'||p_property::text||'/property-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$') then return false;end if;
 end loop;
 if jsonb_typeof(p_content->'services') is distinct from 'array' then return false;end if;
 if jsonb_array_length(p_content->'services')>8 then return false;end if;
 for s in select value from jsonb_array_elements(p_content->'services') loop
  if jsonb_typeof(s)<>'string' then return false;end if;
  v:=s#>>'{}';
  if v not in ('dining','event','housekeeping','laundry','room_service','transport','concierge','facility_appointment') or v=any(services) then return false;end if;
  services:=array_append(services,v);
 end loop;
 return true;
end $validate$;
revoke all on function hotel_private.valid_public_profile(uuid,jsonb) from public,anon,authenticated,service_role;

create table public.hotel_public_profiles(
 property_id uuid primary key references public.properties(id) on delete cascade,
 content jsonb not null,
 published boolean not null default false,
 version integer not null check(version between 1 and 2147483646),
 updated_at timestamptz not null default now(),
 constraint hotel_public_profile_valid check(hotel_private.valid_public_profile(property_id,content))
);
alter table public.hotel_public_profiles enable row level security;
revoke all on public.hotel_public_profiles from public,anon,authenticated,service_role;
grant select on public.hotel_public_profiles to authenticated;
grant select(property_id,content,published,version) on public.hotel_public_profiles to service_role;
create policy hotel_public_profile_staff_read on public.hotel_public_profiles for select to authenticated
 using(public.has_staff_role(property_id,array['owner','manager']));

-- Only public promotional media belong in the existing public bucket. Uploading
-- an object does not publish a property profile. No update/delete grant added.
create policy hotel_property_promotional_upload on storage.objects for insert to authenticated
 with check(bucket_id='hotel-media' and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/property-media/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
 then public.has_staff_role(split_part(name,'/',1)::uuid,array['owner','manager']) else false end);

create function public.hotel_save_public_profile(p_property uuid,p_expected_version integer,p_content jsonb,p_published boolean) returns jsonb
language plpgsql security definer set search_path='' as $save$
declare v_version integer; v_asset text; v_actor uuid:=auth.uid();
begin
 if v_actor is null then raise exception 'Forbidden' using errcode='42501';end if;
 perform 1 from public.staff_memberships where property_id=p_property and user_id=v_actor and active and role in ('owner','manager') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483646 or p_published is null or not hotel_private.valid_public_profile(p_property,p_content) then raise exception 'Invalid public property profile' using errcode='22023';end if;
 -- Serialize first creation and subsequent edits; stale updates fail closed.
 perform 1 from public.properties where id=p_property for update;
 select version into v_version from public.hotel_public_profiles where property_id=p_property;
 if coalesce(v_version,0)<>p_expected_version then raise exception 'Public profile changed. Refresh before saving.' using errcode='40001';end if;
 foreach v_asset in array array[p_content->>'logoPath',p_content->>'heroPath'] loop
  if v_asset<>'' and not exists(select 1 from storage.objects where bucket_id='hotel-media' and name=v_asset) then raise exception 'Property image upload not found' using errcode='22023';end if;
 end loop;
 insert into public.hotel_public_profiles(property_id,content,published,version) values(p_property,p_content,p_published,p_expected_version+1)
 on conflict(property_id) do update set content=excluded.content,published=excluded.published,version=excluded.version,updated_at=now();
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'property.public_profile_saved','property',p_property,jsonb_build_object('version',p_expected_version+1,'published',p_published));
 return jsonb_build_object('propertyId',p_property,'version',p_expected_version+1,'published',p_published);
end $save$;
revoke all on function public.hotel_save_public_profile(uuid,integer,jsonb,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_save_public_profile(uuid,integer,jsonb,boolean) to authenticated;
commit;
