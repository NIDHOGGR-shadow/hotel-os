-- Disposable QA database only. All fixture rows are rolled back.
DO $qa$
declare prop uuid:=gen_random_uuid(); otherprop uuid:=gen_random_uuid(); own uuid:=gen_random_uuid(); target uuid:=gen_random_uuid(); stranger uuid:=gen_random_uuid(); inv uuid; success boolean:=false; name text; role_name text; rls_count int;
begin
 select count(*) into rls_count from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='hotel_private' and c.relname in ('owner_invites','staff_invites','reservation_policy_snapshots') and c.relrowsecurity;
 if rls_count<>3 then raise exception 'Private RLS missing';end if;
 foreach role_name in array array['anon','authenticated','service_role'] loop
  if has_function_privilege(role_name,'public.add_hotel_staff(uuid,uuid,text)','EXECUTE') then raise exception 'Legacy staff RPC executable';end if;
  foreach name in array array['owner_invites','staff_invites','reservation_policy_snapshots'] loop
   if has_table_privilege(role_name,'hotel_private.'||name,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Private table grant';end if;
  end loop;
 end loop;
 begin
  insert into public.properties(id,name) values(prop,'Backend staff QA'),(otherprop,'Backend other QA');
  insert into auth.users(id,email,email_confirmed_at) values(own,'qa-'||own||'@example.invalid',now()),(target,'qa-'||target||'@example.invalid',now()),(stranger,'qa-'||stranger||'@example.invalid',now());
  insert into hotel_private.owner_invites(property_id,email) values(prop,'qa-'||own||'@example.invalid');
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  execute 'set local role authenticated';
  if public.hotel_claim_initial_owner(prop) then raise exception 'Wrong owner claimed';end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  if not public.hotel_claim_initial_owner(prop) or public.hotel_claim_initial_owner(prop) then raise exception 'Owner claim/replay failed';end if;
  begin perform public.add_hotel_staff(prop,target,'front_desk');raise exception 'Legacy direct grant accepted';exception when insufficient_privilege then null;end;
  begin perform public.add_hotel_staff(prop,own,'manager');raise exception 'Legacy owner demotion accepted';exception when insufficient_privilege then null;end;
  begin perform public.hotel_invite_staff(otherprop,'qa-'||target||'@example.invalid','events');raise exception 'Cross property invite accepted';exception when insufficient_privilege then null;end;
  begin perform public.hotel_invite_staff(prop,'qa-'||target||'@example.invalid',null);raise exception 'Null role accepted';exception when invalid_parameter_value then null;end;
  inv:=public.hotel_invite_staff(prop,'qa-'||target||'@example.invalid','events');
  if inv is null then raise exception 'Event invitation failed';end if;
  perform public.hotel_revoke_staff_invite(prop,inv);
  perform set_config('request.jwt.claim.sub',target::text,true);
  if public.hotel_claim_staff_invite(prop) then raise exception 'Withdrawn invite accepted';end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  inv:=public.hotel_invite_staff(prop,'qa-'||target||'@example.invalid','events');
  perform set_config('request.jwt.claim.sub',stranger::text,true);
  if public.hotel_claim_staff_invite(prop) then raise exception 'Wrong staff claimed';end if;
  perform set_config('request.jwt.claim.sub',target::text,true);
  if not public.hotel_claim_staff_invite(prop) or public.hotel_claim_staff_invite(prop) then raise exception 'Staff claim/replay failed';end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  if (public.hotel_update_staff_access(prop,target,'events',true,'events',false)->>'active')<>'false' then raise exception 'Deactivation failed';end if;
  begin perform public.hotel_update_staff_access(prop,target,'events',true,'front_desk',true);raise exception 'Stale update accepted';exception when serialization_failure then null;end;
  if (public.hotel_update_staff_access(prop,target,'events',false,'events',true)->>'active')<>'true' then raise exception 'Reactivation failed';end if;
  execute 'reset role';
  if not exists(select 1 from public.staff_memberships where property_id=prop and user_id=own and role='owner' and active) or not exists(select 1 from public.staff_memberships where property_id=prop and user_id=target and role='events' and active) then raise exception 'Final memberships invalid';end if;
  success:=true;
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if not success or exists(select 1 from public.properties where id in(prop,otherprop)) or exists(select 1 from auth.users where id in(own,target,stranger)) then raise exception 'Test or cleanup failed';end if;
end $qa$;
select 'PASS: private RLS, legacy RPC denial, owner claim, events invitation, withdrawal, replay, role isolation, stale update, cleanup' as result;
