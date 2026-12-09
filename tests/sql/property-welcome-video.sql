-- Synthetic metadata and real PostgreSQL authorization; no claim of Storage HTTP acceptance.
DO $qa$
declare p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid();
 path text:=p::text||'/property-video/'||gen_random_uuid()::text||'.mp4';
 foreign_path text:=p2::text||'/property-video/'||gen_random_uuid()::text||'.mp4';
 bad_path text:=p::text||'/property-video/'||gen_random_uuid()::text||'.webm';
 c jsonb:='{"name":"Media QA hotel","description":"","address":"","email":"","phone":"","logoPath":"","heroPath":"","services":[]}';
 r jsonb;
begin
 if not exists(select 1 from storage.buckets where id='hotel-promo-video' and public and file_size_limit=5242880) then raise exception 'Incorrect video bucket';end if;
 insert into public.properties(id,name) values(p,'Media QA'),(p2,'Other hotel');
 insert into auth.users(id,email) values(u,'owner-'||u||'@example.invalid'),(outsider,'other-'||outsider||'@example.invalid'),(desk,'desk-'||desk||'@example.invalid');
 insert into public.staff_memberships(property_id,user_id,role) values(p,u,'owner'),(p2,outsider,'owner'),(p,desk,'front_desk');
 perform set_config('request.jwt.claim.sub',u::text,true);
 execute 'set local role authenticated';
 perform public.hotel_save_public_profile(p,0,c,true);
 begin
  perform public.hotel_save_public_profile(p,1,c||jsonb_build_object('heroVideoPath',path),true);
  raise exception 'Accepted missing video';
 exception when sqlstate '22023' then null;end;
 begin
  insert into storage.objects(bucket_id,name,metadata) values('hotel-promo-video',foreign_path,'{"size":1000,"mimetype":"video/mp4"}');
  raise exception 'Accepted cross-property upload';
 exception when insufficient_privilege then null;end;
 insert into storage.objects(bucket_id,name,metadata) values('hotel-promo-video',path,'{"size":3099139,"mimetype":"video/mp4"}');
 insert into storage.objects(bucket_id,name,metadata) values('hotel-promo-video',bad_path,'{"size":5242881,"mimetype":"video/webm"}');
 begin
  perform public.hotel_save_public_profile(p,1,c||jsonb_build_object('heroVideoPath',bad_path),true);
  raise exception 'Accepted oversized object metadata';
 exception when sqlstate '22023' then null;end;
 r:=public.hotel_save_public_profile(p,1,c||jsonb_build_object('heroVideoPath',path),true);
 if r->>'version'<>'2' then raise exception 'Video publish failed';end if;
 perform public.hotel_save_public_profile(p,2,c,true);
 if not exists(select 1 from public.hotel_public_profiles where property_id=p and content->>'heroVideoPath'=path and version=3) then raise exception 'Legacy edit lost video';end if;
 begin
  perform public.hotel_save_public_profile(p,2,c||'{"heroVideoPath":""}',true);
  raise exception 'Stale video edit accepted';
 exception when serialization_failure then null;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',desk::text,true);
 execute 'set local role authenticated';
 begin
  insert into storage.objects(bucket_id,name,metadata) values('hotel-promo-video',p::text||'/property-video/'||gen_random_uuid()::text||'.mp4','{"size":1000,"mimetype":"video/mp4"}');
  raise exception 'Desk role uploaded video';
 exception when insufficient_privilege then null;end;
 begin
  perform public.hotel_save_public_profile(p,3,c||'{"heroVideoPath":""}',true);
  raise exception 'Desk role changed video';
 exception when insufficient_privilege then null;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',u::text,true);
 execute 'set local role authenticated';
 perform public.hotel_save_public_profile(p,3,c||'{"heroVideoPath":""}',true);
 if not exists(select 1 from public.hotel_public_profiles where property_id=p and content->>'heroVideoPath'='' and version=4) then raise exception 'Video removal failed';end if;
 execute 'reset role';
end $qa$;
