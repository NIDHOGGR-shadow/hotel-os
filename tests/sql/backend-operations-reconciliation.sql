-- Isolated PostgreSQL role and durable-state contract fixtures.
-- No external messages, provider operations, or production records.
do $qa$
declare
 p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid();
 own uuid:=gen_random_uuid(); desk uuid:=gen_random_uuid(); desk2 uuid:=gen_random_uuid();
 account_user uuid:=gen_random_uuid(); concierge uuid:=gen_random_uuid();
 shift uuid:=gen_random_uuid(); review uuid:=gen_random_uuid();
 guest uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid();
 booking uuid:=gen_random_uuid(); folio uuid:=gen_random_uuid();
 ref text:='hotel-'||gen_random_uuid()::text;
 d date:=current_date-2; x jsonb; y jsonb; fp text; t timestamptz; n integer;
begin
 if has_table_privilege('authenticated','hotel_private.daily_closes','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','hotel_private.shift_handoffs','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.hotel_record_daily_close(uuid,date,text,text)','EXECUTE')
    or has_function_privilege('anon','public.hotel_create_shift_handoff(uuid,uuid,text,text)','EXECUTE')
    or has_function_privilege('authenticated','public.hotel_guest_folio_statement(uuid,text)','EXECUTE')
    or not has_function_privilege('service_role','public.hotel_guest_folio_statement(uuid,text)','EXECUTE')
    or has_function_privilege('anon','public.hotel_record_reconciliation_review(uuid,uuid,text,boolean,text)','EXECUTE')
 then raise exception 'BE-OPS-01 unsafe grants'; end if;
 begin
  insert into public.properties(id,name) values(p,'Operations QA'),(p2,'Other operations QA');
  insert into public.property_features(property_id,feature,enabled) values(p,'reporting',true),(p2,'reporting',true)
   on conflict(property_id,feature) do update set enabled=excluded.enabled;
  insert into auth.users(id,email) values
   (own,'qa-'||own||'@example.invalid'),(desk,'qa-'||desk||'@example.invalid'),
   (desk2,'qa-'||desk2||'@example.invalid'),(account_user,'qa-'||account_user||'@example.invalid'),
   (concierge,'qa-'||concierge||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values
   (p,own,'owner'),(p,desk,'front_desk'),(p,desk2,'front_desk'),
   (p,account_user,'accountant'),(p2,account_user,'accountant'),(p,concierge,'concierge');
  insert into public.guests(id,property_id,full_name) values(guest,p,'Synthetic QA guest');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'QA room type',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,rt,'OPS-QA');
  insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key)
   values(booking,p,guest,rt,rm,d,d+1,'checked_out',100000,100000,gen_random_uuid());
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status,paid_at)
   values(ref,p,booking,100000,'NGN','verified',now());
  insert into public.folios(id,property_id,reservation_id) values(folio,p,booking);
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description)
   values(p,folio,'room_charge',100000,'Private synthetic room charge'),(p,folio,'payment',100000,'Private synthetic payment');

  -- BE-SHIFT-01: role scoping, replay, immutable acknowledgement, and audit.
  perform set_config('request.jwt.claim.sub',desk::text,true);
  execute 'set local role authenticated';
  if public.hotel_create_shift_handoff(p,shift,'front_desk','Synthetic front desk handoff') is distinct from shift then raise exception 'Shift create failed';end if;
  if public.hotel_create_shift_handoff(p,shift,'front_desk','Synthetic front desk handoff') is distinct from shift then raise exception 'Shift replay failed';end if;
  begin perform public.hotel_create_shift_handoff(p,shift,'front_desk','Changed synthetic handoff');raise exception 'Conflicting handoff accepted';exception when unique_violation then null;end;
  begin perform public.hotel_create_shift_handoff(p2,gen_random_uuid(),'front_desk','Foreign synthetic handoff');raise exception 'Foreign handoff accepted';exception when insufficient_privilege then null;end;
  begin perform public.hotel_acknowledge_shift_handoff(p,shift);raise exception 'Self acknowledgement accepted';exception when insufficient_privilege then null;end;
  begin perform public.hotel_daily_close_state(p,d);raise exception 'Front desk finance read accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',concierge::text,true);
  if exists(select 1 from public.hotel_list_shift_handoffs(p) where id=shift) then raise exception 'Wrong team handoff visible';end if;
  begin perform public.hotel_acknowledge_shift_handoff(p,shift);raise exception 'Wrong team acknowledgement accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',desk2::text,true);
  if not exists(select 1 from public.hotel_list_shift_handoffs(p) where id=shift and can_acknowledge) then raise exception 'Eligible handoff missing';end if;
  t:=public.hotel_acknowledge_shift_handoff(p,shift);
  if t is null or public.hotel_acknowledge_shift_handoff(p,shift) is distinct from t then raise exception 'Acknowledgement replay failed';end if;
  if not exists(select 1 from public.hotel_list_shift_handoffs(p) where id=shift and not can_acknowledge and acknowledged_at=t) then raise exception 'Acknowledged state missing';end if;
  execute 'reset role';

  -- BE-CLOSE-01: immutable dated close, stale fingerprint, conflict, role and tenant checks.
  perform set_config('request.jwt.claim.sub',own::text,true);
  execute 'set local role authenticated';
  x:=public.hotel_daily_close_state(p,d);fp:=x->>'fingerprint';
  if fp is null or length(fp)<>64 or x->>'closedAt' is not null then raise exception 'Initial close state invalid';end if;
  begin perform public.hotel_record_daily_close(p,d,repeat('0',64),'Synthetic stale review');raise exception 'Stale fingerprint accepted';exception when serialization_failure then null;end;
  y:=public.hotel_daily_close_state(p,(x->'report'->>'today')::date);
  begin perform public.hotel_record_daily_close(p,(x->'report'->>'today')::date,y->>'fingerprint','Synthetic current day close');raise exception 'Current day close accepted';exception when invalid_parameter_value then null;end;
  begin perform public.hotel_daily_close_state(p2,d);raise exception 'Foreign daily close read accepted';exception when insufficient_privilege then null;end;
  x:=public.hotel_record_daily_close(p,d,fp,'Synthetic reviewed day close');
  if x->>'closedAt' is null or x->>'note'<>'Synthetic reviewed day close' then raise exception 'Daily close failed';end if;
  if public.hotel_record_daily_close(p,d,fp,'Synthetic reviewed day close') is distinct from x then raise exception 'Daily close replay changed state';end if;
  begin perform public.hotel_record_daily_close(p,d,fp,'Different synthetic close note');raise exception 'Conflicting close accepted';exception when serialization_failure then null;end;
  y:=public.hotel_daily_close_state(p,d);
  if (y-'currentReportChanged') is distinct from x or y->>'currentReportChanged' is distinct from 'false' then raise exception 'Closed snapshot or unchanged report flag invalid';end if;
  execute 'reset role';
  update public.rooms set room_number='OPS-QA-CHANGED' where property_id=p and id=rm;
  execute 'set local role authenticated';
  y:=public.hotel_daily_close_state(p,d);
  if (y-'currentReportChanged') is distinct from x or y->>'currentReportChanged' is distinct from 'true' then raise exception 'Immutable close snapshot or changed report flag invalid';end if;
  execute 'reset role';

  -- BE-FOLIO-01: bounded, minimal, property-scoped service projection.
  execute 'set local role service_role';
  x:=public.hotel_guest_folio_statement(p,ref);
  if x is null or x->>'currency'<>'NGN' or x->>'hasMore'<>'false' or jsonb_array_length(x->'entries')<>2 then raise exception 'Folio statement incomplete';end if;
  if exists(select 1 from jsonb_array_elements(x->'entries') as e where (select count(*) from jsonb_object_keys(e))<>3 or not(e ? 'kind' and e ? 'amountMinor' and e ? 'postedAt')) then raise exception 'Folio projection leaks or omits fields';end if;
  if (select sum((e->>'amountMinor')::bigint) from jsonb_array_elements(x->'entries') as e)<>200000 then raise exception 'Folio amount mismatch';end if;
  if public.hotel_guest_folio_statement(p2,ref) is not null or public.hotel_guest_folio_statement(p,'hotel-'||gen_random_uuid()::text) is not null then raise exception 'Folio authorization scope invalid';end if;
  execute 'reset role';

  -- BE-REC-01: accountant authorization, scoped reference, idempotency and audit.
  perform set_config('request.jwt.claim.sub',account_user::text,true);
  execute 'set local role authenticated';
  x:=public.hotel_record_reconciliation_review(p,review,ref,true,'Synthetic follow up review');
  if x->>'disposition'<>'follow_up' then raise exception 'Review disposition invalid';end if;
  if public.hotel_record_reconciliation_review(p,review,ref,true,'Synthetic follow up review') is distinct from x then raise exception 'Reconciliation replay changed state';end if;
  begin perform public.hotel_record_reconciliation_review(p,review,ref,false,'Synthetic conflicting review');raise exception 'Conflicting reconciliation accepted';exception when unique_violation then null;end;
  begin perform public.hotel_record_reconciliation_review(p2,gen_random_uuid(),ref,true,'Synthetic foreign review');raise exception 'Foreign payment reference accepted';exception when invalid_parameter_value then null;end;
  y:=public.hotel_list_reconciliation_reviews(p);
  if jsonb_array_length(y)<>1 or y->0->>'reference'<>ref or y->0->>'disposition'<>'follow_up' then raise exception 'Review listing mismatch';end if;
  if public.hotel_list_reconciliation_reviews(p2)<>'[]'::jsonb then raise exception 'Foreign review leaked';end if;
  perform set_config('request.jwt.claim.sub',desk::text,true);
  begin perform public.hotel_list_reconciliation_reviews(p);raise exception 'Front desk reconciliation read accepted';exception when insufficient_privilege then null;end;
  execute 'reset role';
  if (select count(*) from hotel_private.shift_handoffs where property_id=p and id=shift and acknowledged_by=desk2)<>1
   or (select count(*) from hotel_private.daily_closes where property_id=p and business_day=d)<>1
   or (select count(*) from public.audit_events where property_id=p and entity_id=shift and action in ('shift.handoff_created','shift.handoff_acknowledged'))<>2
   or (select count(*) from public.audit_events where property_id=p and action='finance.day_closed')<>1
   or (select count(*) from public.audit_events where property_id=p and id=review and action='finance.reconciliation_reviewed')<>1
  then raise exception 'Durable-state or exactly-once audit mismatch';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from auth.users where id in(own,desk,desk2,account_user,concierge)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
