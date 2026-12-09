-- Provisioning-only subset of backend fixture; no Auth emails or public requests.
do $qa$
declare
 p1 uuid; p2 uuid; k1 uuid:=gen_random_uuid(); k2 uuid:=gen_random_uuid();
 u uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid(); subject text:=repeat('a',64);
 other_subject text:=repeat('b',64); i integer; n integer; seconds int; bucket timestamptz;
 email text:='qa-'||u::text||'@example.invalid';
begin
 if to_regprocedure('public.create_hotel_property(text,text)') is not null
  or has_function_privilege('anon','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')
  or has_function_privilege('authenticated','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')
  or not has_function_privilege('service_role','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')
  or has_table_privilege('authenticated','hotel_private.property_provisioning_requests','SELECT,INSERT,UPDATE,DELETE')
 then raise exception 'Provisioning grant regression';end if;
 if (select count(*) from pg_class c join pg_namespace ns on ns.oid=c.relnamespace
  where ns.nspname='hotel_private' and c.relname='property_provisioning_requests' and c.relrowsecurity)<>1
 then raise exception 'Private table RLS missing';end if;
 begin
  execute 'set local role service_role';
  p1:=public.hotel_provision_property('  QA Property 1  ','Africa/Lagos',upper(email),k1);
  if p1 is null or public.hotel_provision_property('QA Property 1','Africa/Lagos',email,k1) is distinct from p1 then raise exception 'Provisioning replay failed';end if;
  begin perform public.hotel_provision_property('QA Different','Africa/Lagos',email,k1);raise exception 'Changed provisioning payload accepted';exception when unique_violation then null;end;
  begin perform public.hotel_provision_property('QA Property','Invalid/Timezone',email,gen_random_uuid());raise exception 'Invalid timezone accepted';exception when invalid_parameter_value then null;end;
  begin perform public.hotel_provision_property('QA Property','Africa/Lagos','bad email',gen_random_uuid());raise exception 'Invalid owner email accepted';exception when invalid_parameter_value then null;end;
  p2:=public.hotel_provision_property('QA Property 2','Europe/London','qa-other@example.invalid',k2);
  if p1=p2 then raise exception 'Distinct provisioning keys collapsed';end if;
  execute 'reset role';
  if (select count(*) from public.staff_memberships where property_id in(p1,p2))<>0 then raise exception 'Provisioning directly granted role';end if;
  if (select count(*) from public.property_features where property_id=p1 and enabled)<>6 then raise exception 'Property features incomplete';end if;
  insert into auth.users(id,email,email_confirmed_at) values(u,email,null),(bad,'wrong-'||bad::text||'@example.invalid',now());
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  if public.hotel_claim_initial_owner(p1) then raise exception 'Unconfirmed owner accepted';end if;
  begin perform public.hotel_provision_property('Unauthorized','Africa/Lagos',email,gen_random_uuid());raise exception 'Authenticated provisioning allowed';exception when insufficient_privilege then null;end;
  execute 'reset role';
  update auth.users set email_confirmed_at=now() where id=u;
  perform set_config('request.jwt.claim.sub',bad::text,true);
  execute 'set local role authenticated';
  if public.hotel_claim_initial_owner(p1) then raise exception 'Wrong email claimed owner';end if;
  perform set_config('request.jwt.claim.sub',u::text,true);
  if public.hotel_claim_initial_owner(p2) then raise exception 'Foreign property owner claim accepted';end if;
  if not public.hotel_claim_initial_owner(p1) or public.hotel_claim_initial_owner(p1) then raise exception 'Owner claim or replay failed';end if;
  execute 'reset role';

  if (select count(*) from public.audit_events where property_id=p1 and action='property.provisioned')<>1
   or (select count(*) from public.audit_events where property_id=p1 and action='staff.initial_owner_claimed')<>1
   or (select count(*) from public.staff_memberships where property_id=p1 and user_id=u and active and role='owner')<>1
   then raise exception 'Provisioning durable effects mismatch';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p1,p2)) or exists(select 1 from auth.users where id in(u,bad)) or exists(select 1 from hotel_private.property_provisioning_requests where request_key in(k1,k2)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
