-- Actual PostgreSQL gallery persistence and authorization; synthetic Storage metadata only.
do $qa$
declare
 p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); foreign_owner uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 paths text[]:=array[]::text[]; photos uuid[]:=array[]::uuid[]; candidate text; photo uuid; n integer; i integer;
begin
 if not has_table_privilege('service_role','public.catalog_photos','SELECT') or has_table_privilege('anon','public.catalog_photos','SELECT') or has_table_privilege('authenticated','public.catalog_photos','INSERT') then raise exception 'Unsafe gallery table grants';end if;
 if has_function_privilege('anon','public.hotel_manage_catalog_photo(uuid,text,uuid,text,uuid,text,text)','EXECUTE') or has_function_privilege('service_role','public.hotel_manage_catalog_photo(uuid,text,uuid,text,uuid,text,text)','EXECUTE') then raise exception 'Unsafe gallery RPC grants';end if;
 begin
  insert into public.properties(id,name) values(p,'Synthetic gallery QA'),(p2,'Synthetic foreign gallery QA');
  insert into auth.users(id,email) select x,'qa-'||x||'@example.invalid' from unnest(array[u,foreign_owner,staff]) x;
  insert into public.staff_memberships(property_id,user_id,role,active) values(p,u,'owner',true),(p2,foreign_owner,'owner',true),(p,staff,'front_desk',true);
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'Synthetic gallery room',100000);
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  for i in 1..8 loop
   candidate:=p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.png';
   insert into storage.objects(bucket_id,name) values('hotel-media',candidate);
   paths:=array_append(paths,candidate);
   if i<=7 then
    photo:=public.hotel_manage_catalog_photo(p,'room-types',rt,'add',null,candidate,'QA photo '||i);
    if photo is null then raise exception 'Gallery attachment failed';end if;
    photos:=array_append(photos,photo);
   else
    begin
     perform public.hotel_manage_catalog_photo(p,'room-types',rt,'add',null,candidate,'Too many');
     raise exception 'Eighth gallery photo accepted';
    exception when sqlstate '22023' then null;end;
   end if;
  end loop;
  if public.hotel_manage_catalog_photo(p,'room-types',rt,'add',null,paths[1],null) is distinct from photos[1] then raise exception 'Gallery add replay failed';end if;
  if (select count(*) from public.catalog_photos where property_id=p and entity_id=rt)<>7 then raise exception 'Gallery count mismatch';end if;
  perform public.hotel_manage_catalog_photo(p,'room-types',rt,'caption',photos[2],null,'Updated caption');
  perform public.hotel_manage_catalog_photo(p,'room-types',rt,'move_up',photos[2],null,null);
  perform public.hotel_manage_catalog_photo(p,'room-types',rt,'cover',photos[2],null,null);
  if not exists(select 1 from public.catalog_photos where id=photos[2] and caption='Updated caption' and position=1) then raise exception 'Gallery caption or ordering failed';end if;
  execute 'reset role';
  if not exists(select 1 from public.room_types where id=rt and image_path=paths[2]) then raise exception 'Gallery cover was not persisted';end if;
  execute 'set local role service_role';
  if (select count(*) from public.catalog_photos where property_id=p)<>7 then raise exception 'Server catalog read failed';end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',foreign_owner::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',foreign_owner::text,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if exists(select 1 from public.catalog_photos where property_id=p) then raise exception 'Foreign gallery metadata disclosed';end if;
  begin
   perform public.hotel_manage_catalog_photo(p,'room-types',rt,'remove',photos[2],null,null);raise exception 'Foreign gallery mutation accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',staff::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',staff::text,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  begin
   perform public.hotel_manage_catalog_photo(p,'room-types',rt,'remove',photos[2],null,null);raise exception 'Front desk gallery mutation accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  perform public.hotel_manage_catalog_photo(p,'room-types',rt,'remove',photos[2],null,null);
  if (select count(*) from public.catalog_photos where property_id=p)<>6 then raise exception 'Gallery removal failed';end if;
  execute 'reset role';
  if not exists(select 1 from public.room_types where id=rt and image_path=paths[1]) then raise exception 'Gallery fallback cover not persisted';end if;
  update public.staff_memberships set active=false where property_id=p and user_id=u;
  execute 'set local role authenticated';
  begin
   perform public.hotel_manage_catalog_photo(p,'room-types',rt,'remove',photos[1],null,null);raise exception 'Inactive owner gallery mutation accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from auth.users where id in(u,foreign_owner,staff)) or exists(select 1 from public.catalog_photos where property_id=p) or exists(select 1 from storage.objects where name=any(paths)) then raise exception 'Gallery fixture cleanup failed';end if;
end $qa$;
select 'GALLERY-PARITY-PASS' as result;
