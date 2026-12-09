-- PostgreSQL RLS and attachment contract only. No file bytes are uploaded.
-- All synthetic metadata and fixtures roll back in a disposable database.
do $qa$
declare p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); m uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rt2 uuid:=gen_random_uuid(); meal uuid:=gen_random_uuid();
 room_path text:=p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.png';
 meal_path text:=p::text||'/menu-items/'||meal::text||'/'||gen_random_uuid()::text||'.webp';
 foreign_path text:=p2::text||'/room-types/'||rt2::text||'/'||gen_random_uuid()::text||'.jpg';
 invalid_path text:=p::text||'/room-types/'||rt2::text||'/'||gen_random_uuid()::text||'.jpg';
 bad_paths text[]; candidate text; n integer;
begin
 if has_function_privilege('anon','public.hotel_set_catalog_image(uuid,text,uuid,text)','EXECUTE') or has_function_privilege('service_role','public.hotel_set_catalog_image(uuid,text,uuid,text)','EXECUTE') or not has_function_privilege('authenticated','public.hotel_set_catalog_image(uuid,text,uuid,text)','EXECUTE') then raise exception 'Unsafe catalog function grants';end if;
 begin
  insert into public.properties(id,name) values(p,'WK catalog policy QA'),(p2,'WK foreign property');
  insert into auth.users(id,email) values(u,'qa-'||u::text||'@example.invalid'),(m,'qa-'||m::text||'@example.invalid'),(staff,'qa-'||staff::text||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,u,'owner'),(p,m,'manager'),(p,staff,'front_desk');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'Standard Room',100000),(rt2,p2,'Foreign Room',100000);
  insert into public.menu_items(id,property_id,name,price_minor) values(meal,p,'QA meal',50000);
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  insert into storage.objects(bucket_id,name) values('hotel-media',room_path);
  if public.hotel_set_catalog_image(p,'room-types',rt,room_path) is distinct from rt then raise exception 'Room photo attachment failed';end if;
  bad_paths:=array[foreign_path,invalid_path,p::text||'/room-types/'||gen_random_uuid()::text||'/'||gen_random_uuid()::text||'.png',p::text||'/room-types/not-a-uuid/photo.png',p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.svg','malformed',p::text||'/menu-items/'||rt::text||'/'||gen_random_uuid()::text||'.png'];
  foreach candidate in array bad_paths loop
   begin
    insert into storage.objects(bucket_id,name) values('hotel-media',candidate);raise exception 'Invalid upload path accepted: %',candidate;
   exception when insufficient_privilege then null;end;
  end loop;
  begin
   perform public.hotel_set_catalog_image(p,'room-types',rt,p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.jpg');raise exception 'Missing object accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_set_catalog_image(p,'room-types',rt,foreign_path);raise exception 'Foreign photo accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_set_catalog_image(p,null,rt,room_path);raise exception 'Null kind accepted';
  exception when sqlstate '22023' then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',m::text,true);
  execute 'set local role authenticated';
  insert into storage.objects(bucket_id,name) values('hotel-media',meal_path);
  if public.hotel_set_catalog_image(p,'menu-items',meal,meal_path) is distinct from meal then raise exception 'Menu photo attachment failed';end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',staff::text,true);
  execute 'set local role authenticated';
  begin
   insert into storage.objects(bucket_id,name) values('hotel-media',p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.png');raise exception 'Front desk upload accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_set_catalog_image(p,'room-types',rt,room_path);raise exception 'Front desk attachment accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  update public.staff_memberships set active=false where property_id=p and user_id=u;
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  begin
   insert into storage.objects(bucket_id,name) values('hotel-media',p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.png');raise exception 'Inactive staff upload accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_set_catalog_image(p,'room-types',rt,room_path);raise exception 'Inactive staff attachment accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  execute 'set local role anon';
  begin
   insert into storage.objects(bucket_id,name) values('hotel-media',p::text||'/room-types/'||rt::text||'/'||gen_random_uuid()::text||'.png');raise exception 'Anonymous upload accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  if not exists(select 1 from public.room_types where id=rt and image_path=room_path) or not exists(select 1 from public.menu_items where id=meal and image_path=meal_path) then raise exception 'Catalog attachment persistence failed';end if;
  select count(*) into n from public.audit_events where property_id=p and action='catalog.photo_updated' and ((entity_id=rt and actor_user_id=u and details->>'path'=room_path) or (entity_id=meal and actor_user_id=m and details->>'path'=meal_path));
  if n<>2 then raise exception 'Catalog audit mismatch';end if;
  select count(*) into n from storage.objects where bucket_id='hotel-media' and split_part(name,'/',1) in (p::text,p2::text);
  if n<>2 then raise exception 'Unexpected storage metadata count';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from auth.users where id in(u,m,staff)) or exists(select 1 from storage.objects where bucket_id='hotel-media' and split_part(name,'/',1) in(p::text,p2::text)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
