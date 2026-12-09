begin;
-- Repair the existing media policy without broadening the allowed staff roles,
-- bucket, file types or paths. Qualify the OUTER storage object name: catalog
-- tables also have a column named name. Guard casts with CASE.
alter policy "Hotel media: authorized staff uploads" on storage.objects
 with check (bucket_id='hotel-media' and case
 when storage.objects.name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/(room-types|menu-items)/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$'
 then public.has_staff_role(split_part(storage.objects.name,'/',1)::uuid,array['owner','manager']) and
   ((split_part(storage.objects.name,'/',2)='room-types' and exists(select 1 from public.room_types r where r.property_id=split_part(storage.objects.name,'/',1)::uuid and r.id=split_part(storage.objects.name,'/',3)::uuid)) or
    (split_part(storage.objects.name,'/',2)='menu-items' and exists(select 1 from public.menu_items m where m.property_id=split_part(storage.objects.name,'/',1)::uuid and m.id=split_part(storage.objects.name,'/',3)::uuid)))
 else false end);

create or replace function public.hotel_set_catalog_image(p_property uuid,p_kind text,p_entity uuid,p_path text)
returns uuid language plpgsql security definer set search_path='' as $catalog_image$
declare v_prefix text; v_actor uuid:=auth.uid();
begin
 if v_actor is null then raise exception 'Forbidden' using errcode='42501';end if;
 perform 1 from public.staff_memberships where property_id=p_property and user_id=v_actor and active and role in ('owner','manager') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 if p_property is null or p_entity is null or p_kind is null or p_kind not in ('room-types','menu-items') or p_path is null then raise exception 'Invalid image reference' using errcode='22023';end if;
 v_prefix:=p_property::text||'/'||p_kind||'/'||p_entity::text||'/';
 if left(p_path,length(v_prefix))<>v_prefix or substring(p_path from length(v_prefix)+1) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](jpg|jpeg|png|webp)$' then raise exception 'Invalid image reference' using errcode='22023';end if;
 if not exists(select 1 from storage.objects s where s.bucket_id='hotel-media' and s.name=p_path) then raise exception 'Image upload not found' using errcode='22023';end if;
 if p_kind='room-types' then
  update public.room_types set image_path=p_path where property_id=p_property and id=p_entity;
 else
  update public.menu_items set image_path=p_path where property_id=p_property and id=p_entity;
 end if;
 if not found then raise exception 'Catalog item not found' using errcode='22023';end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'catalog.photo_updated',case when p_kind='room-types' then 'room_type' else 'menu_item' end,p_entity,jsonb_build_object('path',p_path));
 return p_entity;
end $catalog_image$;
revoke all on function public.hotel_set_catalog_image(uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_set_catalog_image(uuid,text,uuid,text) to authenticated;
commit;
