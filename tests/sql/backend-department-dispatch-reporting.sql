-- Isolated hosted SQL fixture: transport, turnover and reporting.
do $qa$
declare p uuid:=gen_random_uuid(); foreign_p uuid:=gen_random_uuid();
 owner_id uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); cleaner uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 e1 uuid:=gen_random_uuid(); e2 uuid:=gen_random_uuid(); e3 uuid:=gen_random_uuid();
 resource uuid; slot uuid; booking uuid; k uuid:=gen_random_uuid(); result jsonb;
 room_type uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid(); guest uuid:=gen_random_uuid(); stay uuid:=gen_random_uuid(); task uuid:=gen_random_uuid();
 d date:=current_date+2; n integer;
begin
 if has_function_privilege('authenticated','public.hotel_assign_turnover(uuid,uuid,uuid)','EXECUTE') or not has_function_privilege('authenticated','public.hotel_assign_turnover(uuid,uuid,uuid,integer)','EXECUTE') then raise exception 'Unsafe turnover grants';end if;
 begin
  insert into public.properties(id,name) values(p,'Department QA'),(foreign_p,'Foreign Department QA');
  insert into auth.users(id,email) select i,'qa-'||i::text||'@example.invalid' from unnest(array[owner_id,driver,cleaner,outsider]) i;
  insert into public.staff_memberships(property_id,user_id,role) values(p,owner_id,'owner'),(p,driver,'concierge'),(p,cleaner,'housekeeping'),(foreign_p,outsider,'owner');
  insert into public.property_features(property_id,feature) values(p,'housekeeping'),(p,'reporting');
  insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,preferred_time,party_size,detail,submission_fingerprint,assigned_to)
    values(e1,p,gen_random_uuid(),'service','transport','QA Guest','qa@example.invalid',d,'09:15',2,'QA transport enquiry',repeat('a',64),driver),
    (e2,p,gen_random_uuid(),'service','transport','QA Guest','qa@example.invalid',d,'09:15',2,'QA second enquiry',repeat('b',64),driver),
    (e3,p,gen_random_uuid(),'service','transport','QA Guest','qa@example.invalid',d,'09:15',9,'QA oversize enquiry',repeat('c',64),driver);
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(room_type,p,'QA Room',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,room_type,'QA-01');
  insert into public.guests(id,property_id,full_name) values(guest,p,'QA Guest');
  insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key)
   values(stay,p,guest,room_type,rm,current_date-2,current_date-1,'checked_out',100000,100000,gen_random_uuid());
  insert into public.housekeeping_tasks(id,property_id,room_id,reservation_id) values(task,p,rm,stay);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  execute 'set local role authenticated';
  resource:=public.hotel_create_service_resource(p,'transport','QA Vehicle',4);
  begin perform public.hotel_create_service_slot(p,resource,d,'09:00','10:00',2);raise exception 'Transport over-capacity accepted';exception when invalid_parameter_value then null;end;
  slot:=public.hotel_create_service_slot(p,resource,d,'09:00','10:00',1);
  begin perform public.hotel_create_service_slot(p,resource,d,'09:30','11:00',1);raise exception 'Overlapping slot accepted';exception when unique_violation then null;end;
  if public.hotel_assign_turnover(p,task,cleaner,1) is distinct from task then raise exception 'Turnover assignment failed';end if;
  begin perform public.hotel_assign_turnover(p,task,null,1);raise exception 'Stale turnover accepted';exception when serialization_failure then null;end;
  begin perform public.hotel_assign_turnover(p,task,null);raise exception 'Old turnover overload accepted';exception when insufficient_privilege then null;end;
  select count(*) into n from public.hotel_list_staff_access(p);
  if n<>3 then raise exception 'Owner staff directory projection mismatch';end if;
  result:=public.hotel_daily_reconciliation(p,current_date-2);
  if result->>'currency'<>'NGN' or (result->'roomSummary'->>'nightlyChargesMinor')::bigint<>100000 then raise exception 'Historical nightly charges mismatch';end if;
  perform set_config('request.jwt.claim.sub',driver::text,true);
  begin perform public.hotel_daily_reconciliation(p,current_date);raise exception 'Concierge accessed finance';exception when insufficient_privilege then null;end;
  begin perform public.hotel_update_enquiry(p,e1,'resolved','',1);raise exception 'Uncompleted enquiry resolved';exception when invalid_parameter_value then null;end;
  begin perform public.hotel_confirm_service_booking(p,e3,resource,slot,gen_random_uuid(),1);raise exception 'Oversized party accepted';exception when invalid_parameter_value then null;end;
  result:=public.hotel_confirm_service_booking(p,e1,resource,slot,k,1);
  booking:=(result->>'bookingId')::uuid;
  if booking is null or (public.hotel_confirm_service_booking(p,e1,resource,slot,k,1)->>'bookingId')::uuid is distinct from booking then raise exception 'Service booking replay failed';end if;
  begin perform public.hotel_confirm_service_booking(p,e2,resource,slot,gen_random_uuid(),1);raise exception 'Duplicate vehicle capacity accepted';exception when serialization_failure then null;end;
  if public.hotel_transition_service_booking(p,booking,'in_progress','',1)<>'in_progress' then raise exception 'Service start failed';end if;
  begin perform public.hotel_transition_service_booking(p,booking,'completed','',1);raise exception 'Stale booking version accepted';exception when serialization_failure then null;end;
  if public.hotel_transition_service_booking(p,booking,'completed','',2)<>'completed' then raise exception 'Service completion failed';end if;
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  begin perform public.hotel_transition_service_booking(p,booking,'in_progress','',3);raise exception 'Foreign service transition accepted';exception when insufficient_privilege then null;end;
  execute 'reset role';
  if not exists(select 1 from public.housekeeping_tasks where id=task and assignee_id=cleaner and version=2) then raise exception 'Turnover durable state mismatch';end if;
  if not exists(select 1 from public.hotel_service_availability_slots where id=slot and reserved_bookings=1) or not exists(select 1 from public.guest_enquiries where id=e1 and status='resolved') or (select count(*) from public.hotel_service_bookings where property_id=p)<>1 then raise exception 'Service durable state mismatch';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,foreign_p)) or exists(select 1 from public.guest_enquiries where id in(e1,e2,e3)) or exists(select 1 from public.housekeeping_tasks where id=task) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
