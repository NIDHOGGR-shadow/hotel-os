-- Core stay lifecycle; uses a synthetic verified checkout record, not a provider payment.
-- Run only on an approved isolated database. All fixture writes are rolled back.
do $qa$
declare
 p uuid:=gen_random_uuid(); other_p uuid:=gen_random_uuid();
 owner_id uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid(); cleaner uuid:=gen_random_uuid(); foreign_desk uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid();
 stay_id uuid; actual_room uuid; other_room uuid; task_id uuid;
 arrival uuid:=gen_random_uuid(); departure uuid:=gen_random_uuid(); ref text:='hotel-'||gen_random_uuid();
 today date:=(now() at time zone 'Africa/Lagos')::date;
begin
 if has_function_privilege('authenticated','public.hotel_request_stay_handoff(uuid,text,uuid,text)','EXECUTE')
 or not has_function_privilege('service_role','public.hotel_request_stay_handoff(uuid,text,uuid,text)','EXECUTE')
 or has_function_privilege('anon','public.hotel_decide_stay_handoff(uuid,uuid,boolean)','EXECUTE')
 then raise exception 'Unexpected handoff privileges';end if;
 begin
  insert into public.properties(id,name,timezone) values(p,'QA stay lifecycle','Africa/Lagos'),(other_p,'QA unrelated property','Africa/Lagos');
  insert into auth.users(id,email) values(owner_id,'qa-'||owner_id||'@example.invalid'),(desk,'qa-'||desk||'@example.invalid'),(cleaner,'qa-'||cleaner||'@example.invalid'),(foreign_desk,'qa-'||foreign_desk||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,owner_id,'owner'),(p,desk,'front_desk'),(p,cleaner,'housekeeping'),(other_p,foreign_desk,'front_desk');
  insert into public.property_features(property_id,feature) values(p,'reservations'),(p,'housekeeping');
  insert into public.guests(id,property_id,full_name) values(g,p,'Synthetic guest');
  insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values(t,p,'QA rooms',2,75000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(r1,p,t,'101'),(r2,p,t,'102');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  execute 'set local role authenticated';
  perform public.hotel_publish_reservation_policy(p,0,'14:00',0,0,120,8000);
  perform set_config('request.jwt.claim.sub',desk::text,true);
  stay_id:=public.create_room_reservation(p,g,t,today,today+2,gen_random_uuid());
  execute 'reset role';
  select room_id into actual_room from public.reservations where id=stay_id and property_id=p;
  if actual_room is null or actual_room not in(r1,r2) then raise exception 'Room allocation failed';end if;
  other_room:=case when actual_room=r1 then r2 else r1 end;
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status) values(ref,p,stay_id,150000,'NGN','verified');
  execute 'set local role service_role';
  begin perform public.hotel_request_stay_handoff(p,ref,departure,'departure_handoff');raise exception 'Departure before arrival accepted';exception when invalid_parameter_value then null;end;
  if public.hotel_request_stay_handoff(p,ref,arrival,'arrival_handoff') is distinct from arrival or
     public.hotel_request_stay_handoff(p,ref,gen_random_uuid(),'arrival_handoff') is distinct from arrival then raise exception 'Arrival replay mismatch';end if;
  begin perform public.hotel_request_stay_handoff(other_p,ref,gen_random_uuid(),'arrival_handoff');raise exception 'Cross-property request accepted';exception when insufficient_privilege then null;end;
  execute 'reset role';
  if (select status from public.reservations where id=stay_id) is distinct from 'confirmed' then raise exception 'Guest bypassed staff arrival';end if;
  perform set_config('request.jwt.claim.sub',foreign_desk::text,true);
  execute 'set local role authenticated';
  begin perform public.hotel_decide_stay_handoff(p,arrival,true);raise exception 'Foreign front desk approved';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',cleaner::text,true);
  begin perform public.hotel_decide_stay_handoff(p,arrival,true);raise exception 'Housekeeping approved arrival';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',desk::text,true);
  if public.hotel_decide_stay_handoff(p,arrival,true) is distinct from 'resolved' or public.hotel_decide_stay_handoff(p,arrival,true) is distinct from 'resolved' then raise exception 'Arrival approval or retry failed';end if;
  begin perform public.hotel_decide_stay_handoff(p,arrival,false);raise exception 'Reversed resolved arrival';exception when unique_violation then null;end;
  execute 'reset role';
  if (select status from public.reservations where id=stay_id) is distinct from 'checked_in' then raise exception 'Arrival status mismatch';end if;
  execute 'set local role service_role';
  if public.hotel_request_stay_handoff(p,ref,departure,'departure_handoff') is distinct from departure or public.hotel_request_stay_handoff(p,ref,gen_random_uuid(),'departure_handoff') is distinct from departure then raise exception 'Departure request replay mismatch';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stay_id) is distinct from 'checked_in' then raise exception 'Guest bypassed staff departure';end if;
  execute 'set local role authenticated';
  if public.hotel_decide_stay_handoff(p,departure,true) is distinct from 'resolved' or public.hotel_decide_stay_handoff(p,departure,true) is distinct from 'resolved' then raise exception 'Departure approval or retry failed';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stay_id) is distinct from 'checked_out' or (select condition from public.rooms where id=actual_room) is distinct from 'dirty' or (select condition from public.rooms where id=other_room) is distinct from 'ready' then raise exception 'Wrong room or departure status';end if;
  if (select count(*) from public.housekeeping_tasks where property_id=p and reservation_id=stay_id)<>1 then raise exception 'Duplicate/missing turnover';end if;
  select id into task_id from public.housekeeping_tasks where property_id=p and reservation_id=stay_id and room_id=actual_room and status='pending';
  if task_id is null then raise exception 'Turnover assigned to wrong room';end if;
  if (select count(*) from public.audit_events where property_id=p and entity_id=stay_id and action='reservation.handoff_decided')<>2 or (select count(*) from public.audit_events where property_id=p and entity_id=stay_id and action='reservation.status_changed')<>2 then raise exception 'Duplicate/missing stay audits';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,other_p)) or exists(select 1 from auth.users where id in(owner_id,desk,cleaner,foreign_desk)) then raise exception 'Stay fixture cleanup failed';end if;
end $qa$;
