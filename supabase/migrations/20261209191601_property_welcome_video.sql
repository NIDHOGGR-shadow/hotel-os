begin;
set local lock_timeout='1500ms';
-- A separate bounded bucket keeps video uploads from broadening the existing image policies.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('hotel-promo-video','hotel-promo-video',true,5242880,array['video/mp4','video/webm'])
on conflict(id) do nothing;
do $bucket$
begin
 if not exists(select 1 from storage.buckets where id='hotel-promo-video' and name='hotel-promo-video' and public is true and file_size_limit=5242880 and allowed_mime_types=array['video/mp4','video/webm']) then
  raise exception 'Unexpected promotional video bucket configuration';
 end if;
end $bucket$;
create policy hotel_property_video_upload on storage.objects for insert to authenticated
 with check(bucket_id='hotel-promo-video' and case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/property-video/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
 then public.has_staff_role(split_part(name,'/',1)::uuid,array['owner','manager']) else false end);
-- Guard this bucket even if another permissive policy is later introduced.
create policy hotel_property_video_scope_guard on storage.objects as restrictive for insert to authenticated
 with check(bucket_id<>'hotel-promo-video' or case when name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/property-video/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$'
 then public.has_staff_role(split_part(name,'/',1)::uuid,array['owner','manager']) else false end);
create or replace function hotel_private.valid_public_profile(p_property uuid,p_content jsonb) returns boolean
language plpgsql immutable set search_path='' as $validate$
declare k text; v text; s jsonb; services text[]:=array[]::text[];
begin
 if p_property is null or p_content is null or jsonb_typeof(p_content)<>'object' then return false;end if;
 if (select count(*) from jsonb_object_keys(p_content))<>(case when p_content ? 'heroVideoPath' then 9 else 8 end) or not (p_content ?& array['name','description','address','email','phone','logoPath','heroPath','services']) then return false;end if;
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
 if p_content ? 'heroVideoPath' then
  if jsonb_typeof(p_content->'heroVideoPath') is distinct from 'string' then return false;end if;
  v:=p_content->>'heroVideoPath';
  if length(v)>160 or (v<>'' and v !~ ('^'||p_property::text||'/property-video/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm) is distinct from 'array' then return false;end if;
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

)) then return false;end if;
 end if;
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

create or replace function public.hotel_save_public_profile(p_property uuid,p_expected_version integer,p_content jsonb,p_published boolean) returns jsonb
language plpgsql security definer set search_path='' as $save$
declare v_version integer; v_asset text; v_previous jsonb; v_actor uuid:=auth.uid();
begin
 if v_actor is null then raise exception 'Forbidden' using errcode='42501';end if;
 perform 1 from public.staff_memberships where property_id=p_property and user_id=v_actor and active and role in ('owner','manager') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if p_expected_version is null or p_expected_version<0 or p_expected_version>=2147483646 or p_published is null or not hotel_private.valid_public_profile(p_property,p_content) then raise exception 'Invalid public property profile' using errcode='22023';end if;
 -- Serialize first creation and subsequent edits; stale updates fail closed.
 perform 1 from public.properties where id=p_property for update;
 select version,content into v_version,v_previous from public.hotel_public_profiles where property_id=p_property;
 if coalesce(v_version,0)<>p_expected_version then raise exception 'Public profile changed. Refresh before saving.' using errcode='40001';end if;
 -- Older clients preserve the current video rather than clearing it accidentally.
 if not (p_content ? 'heroVideoPath') and v_previous ? 'heroVideoPath' then
  p_content:=p_content||jsonb_build_object('heroVideoPath',v_previous->>'heroVideoPath');
 end if;
 v_asset:=coalesce(p_content->>'heroVideoPath','');
 if v_asset<>'' and not exists(
  select 1 from storage.objects
  where bucket_id='hotel-promo-video' and name=v_asset
    and metadata->>'mimetype'=case when right(v_asset,4)='.mp4' then 'video/mp4' else 'video/webm' end
    and case when jsonb_typeof(metadata->'size')='number' then (metadata->>'size')::numeric between 1 and 5242880 else false end
 ) then raise exception 'Property video upload not found or invalid' using errcode='22023';end if;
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
