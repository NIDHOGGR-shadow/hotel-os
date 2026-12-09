-- Disposable PostgreSQL only. All synthetic identities and changes are rolled back.
DO $qa$
declare p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 asset text:=p::text||'/property-media/'||gen_random_uuid()::text||'.png';
 c jsonb:='{"name":"Synthetic Hotel","description":"Public description","address":"Public address","email":"hotel@example.invalid","phone":"+2348000000000","logoPath":"","heroPath":"","services":["dining","transport"]}'; r jsonb; n integer;
begin
 if has_table_privilege('anon','public.hotel_public_profiles','SELECT') or has_table_privilege('authenticated','public.hotel_public_profiles','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.hotel_save_public_profile(uuid,integer,jsonb,boolean)','EXECUTE') or has_function_privilege('service_role','public.hotel_save_public_profile(uuid,integer,jsonb,boolean)','EXECUTE') then raise exception 'Unsafe property grants';end if;
 begin
  insert into public.properties(id,name) values(p,'WK profile QA'),(p2,'WK other property');
  insert into auth.users(id,email) values(u,'qa-'||u::text||'@example.invalid'),(staff,'qa-'||staff::text||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,u,'owner'),(p2,u,'manager'),(p,staff,'front_desk');
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  r:=public.hotel_save_public_profile(p,0,c,false);
  if r->>'version'<>'1' or r->>'published'<>'false' then raise exception 'Draft creation failed';end if;
  perform public.hotel_save_public_profile(p2,0,c,false);
  begin
   perform public.hotel_save_public_profile(p,0,c,true);raise exception 'Stale initial save accepted';
  exception when serialization_failure then null;end;
  begin
   perform public.hotel_save_public_profile(p,1,c||'{"services":"dining"}',true);raise exception 'Non-array accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_save_public_profile(p,1,c||'{"services":["dining","dining"]}',true);raise exception 'Duplicate service accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_save_public_profile(p,1,c||'{"privateNotes":"secret"}',true);raise exception 'Unexpected data accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_save_public_profile(p,1,c||jsonb_build_object('logoPath',p2::text||'/property-media/'||gen_random_uuid()::text||'.png'),true);raise exception 'Foreign image accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_save_public_profile(p,1,c||jsonb_build_object('logoPath',asset),true);raise exception 'Missing image accepted';
  exception when sqlstate '22023' then null;end;
  begin
   update public.hotel_public_profiles set published=true where property_id=p;raise exception 'Direct write accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  -- Storage metadata fixture only; does not claim a real object upload.
  insert into storage.objects(bucket_id,name) values('hotel-media',asset);
  execute 'set local role authenticated';
  r:=public.hotel_save_public_profile(p,1,c||jsonb_build_object('logoPath',asset),true);
  if r->>'version'<>'2' or r->>'published'<>'true' then raise exception 'Publication failed';end if;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',staff::text,true);
  execute 'set local role authenticated';
  if exists(select 1 from public.hotel_public_profiles where property_id in (p,p2)) then raise exception 'Non-manager draft read accepted';end if;
  begin
   perform public.hotel_save_public_profile(p,2,c,false);raise exception 'Unauthorized profile update accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_save_public_profile(p2,1,c,true);raise exception 'Cross-property profile update accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  perform public.hotel_save_public_profile(p,2,c,false);
  execute 'reset role';
  select count(*) into n from public.hotel_public_profiles where property_id=p and version=3 and not published;
  if n<>1 then raise exception 'Unpublish failed';end if;
  select count(*) into n from public.audit_events where property_id=p and actor_user_id=u and action='property.public_profile_saved';
  if n<>3 then raise exception 'Audit event count incorrect';end if;
  if exists(select 1 from public.audit_events where property_id=p and action='property.public_profile_saved' and (details ? 'content' or details ? 'email')) then raise exception 'Audit contains profile content';end if;
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from public.hotel_public_profiles where property_id in(p,p2)) or exists(select 1 from auth.users where id in(u,staff)) or exists(select 1 from storage.objects where name=asset) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
