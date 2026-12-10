begin;
set local lock_timeout='1500ms';

create function hotel_private.valid_amenity_details(p_details jsonb) returns boolean
language plpgsql immutable set search_path='' as $validate$
declare
 v_amenity record;
 v_key text;
 v_text text;
 v_term jsonb;
 v_room text;
 v_rooms text[];
begin
 if jsonb_typeof(p_details) is distinct from 'object' then return false; end if;
 for v_amenity in select key,value from jsonb_each(p_details) loop
  if v_amenity.key not in ('gym','spa','cosmetics','recreation','retail')
    or jsonb_typeof(v_amenity.value) is distinct from 'object' then return false; end if;
  if (select count(*) from jsonb_object_keys(v_amenity.value))<>5
    or jsonb_typeof(v_amenity.value->'roomTerms') is distinct from 'array' then return false; end if;
  foreach v_key in array array['hours','price','accessibility','rules'] loop
   if jsonb_typeof(v_amenity.value->v_key) is distinct from 'string' then return false; end if;
   v_text:=v_amenity.value->>v_key;
   if v_text<>btrim(v_text) or v_text ~ '[[:cntrl:]]' or length(v_text)>
     (case v_key when 'hours' then 120 when 'price' then 160 when 'accessibility' then 240 else 320 end) then return false; end if;
  end loop;
  if jsonb_array_length(v_amenity.value->'roomTerms')>8 then return false; end if;
  if (v_amenity.value->'roomTerms')='[]'::jsonb and
    concat(v_amenity.value->>'hours',v_amenity.value->>'price',v_amenity.value->>'accessibility',v_amenity.value->>'rules')='' then return false; end if;
  v_rooms:=array[]::text[];
  for v_term in select value from jsonb_array_elements(v_amenity.value->'roomTerms') loop
   if jsonb_typeof(v_term) is distinct from 'object' then return false; end if;
   if (select count(*) from jsonb_object_keys(v_term))<>2
     or jsonb_typeof(v_term->'roomTypeId') is distinct from 'string'
     or jsonb_typeof(v_term->'terms') is distinct from 'string' then return false; end if;
   v_room:=v_term->>'roomTypeId';
   v_text:=v_term->>'terms';
   if v_room !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or v_room=any(v_rooms) or v_text='' or v_text<>btrim(v_text) or v_text ~ '[[:cntrl:]]' or length(v_text)>140 then return false; end if;
   v_rooms:=array_append(v_rooms,v_room);
  end loop;
 end loop;
 return true;
end $validate$;
revoke all on function hotel_private.valid_amenity_details(jsonb) from public,anon,authenticated,service_role;

alter table public.hotel_public_profiles add column amenity_details jsonb not null default '{}'::jsonb
 check (hotel_private.valid_amenity_details(amenity_details));
grant select(amenity_details) on public.hotel_public_profiles to service_role;

-- The old action and its version check remain the source of staff scope, media
-- validation and the audit record. Existing clients preserve the new column.
create function public.hotel_save_public_profile_amenities(
 p_property uuid,p_expected_version integer,p_content jsonb,p_published boolean,p_amenities jsonb
) returns jsonb language plpgsql security definer set search_path='' as $save$
declare v_saved jsonb;
begin
 if not hotel_private.valid_amenity_details(p_amenities) then
  raise exception 'Invalid amenity details' using errcode='22023';
 end if;
 v_saved:=public.hotel_save_public_profile(p_property,p_expected_version,p_content,p_published);
 if exists (
  select 1 from jsonb_each(p_amenities) a
  cross join lateral jsonb_array_elements(a.value->'roomTerms') t
  where not exists (
   select 1 from public.room_types r where r.property_id=p_property and r.id=(t.value->>'roomTypeId')::uuid
  )
 ) then raise exception 'Amenity room type does not belong to this property' using errcode='22023'; end if;
 update public.hotel_public_profiles set amenity_details=p_amenities where property_id=p_property;
 return v_saved;
end $save$;
revoke all on function public.hotel_save_public_profile_amenities(uuid,integer,jsonb,boolean,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hotel_save_public_profile_amenities(uuid,integer,jsonb,boolean,jsonb) to authenticated;
commit;
