-- Isolated PostgreSQL cutover regression. The exact migration body is supplied
-- by the harness as a transaction-local setting named hotel_qa.cutover_sql.
-- Never run this fixture on a live property or with external dispatchers active.
do $qa$
declare
 p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
 ref text:='hotel-'||gen_random_uuid()::text; j uuid:=gen_random_uuid(); other_job uuid;
 payref text:='hotel-'||gen_random_uuid()::text; paid timestamptz:=now(); migration text:=current_setting('hotel_qa.cutover_sql');
 q uuid; claim jsonb;
begin
 begin
  insert into public.properties(id,name) values(p,'QA outbox cutover');
  insert into public.guests(id,property_id,full_name,email) values(g,p,'QA guest','qa@example.invalid');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'QA Room',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,rt,'QA-1');
  insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key)
  values(r,p,g,rt,rm,current_date+1,current_date+2,'confirmed',100000,100000,gen_random_uuid());
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status,paid_at)
  values(ref,p,r,100000,'NGN','verified',paid);
  insert into public.notification_jobs(id,property_id,guest_id,channel,template_key,status,reservation_id,source_reference)
  values(j,p,g,'email','reservation_confirmation','queued',r,ref);
  begin
   execute migration;
   raise exception 'Unresolved legacy job permitted cutover';
  exception when sqlstate '55000' then if sqlerrm<>'Legacy receipt deliveries require reconciliation before cutover' then raise;end if;end;
  update public.notification_jobs set status='failed',attempt_count=5,last_error_code='queue_unavailable' where id=j;
  begin
   execute migration;
   raise exception 'Unknown delivery outcome permitted cutover';
  exception when sqlstate '55000' then if sqlerrm<>'Legacy receipt deliveries require reconciliation before cutover' then raise;end if;end;
  update public.notification_jobs set status='sent',sent_at=now(),last_error_code=null where id=j;
  begin
   other_job:=hotel_private.enqueue_notification(p,'receipt:'||ref,'booking_receipt',jsonb_build_object('reference',ref),null);
   execute migration;
   raise exception 'Overlapping canonical job permitted cutover';
  exception when sqlstate '55000' then if sqlerrm<>'Overlapping receipt deliveries require reconciliation before cutover' then raise;end if;end;
  execute migration;
  execute migration;
  if not exists(select 1 from pg_trigger where tgrelid='public.hotel_checkout_sessions'::regclass and tgname='enqueue_reservation_confirmation_email' and tgenabled='D')
   or has_function_privilege('service_role','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')
   or has_function_privilege('service_role','public.hotel_finish_notification_job(uuid,uuid,boolean,text)','EXECUTE')
   or has_function_privilege('service_role','public.hotel_mark_notification_sent(text)','EXECUTE')
   or not has_function_privilege('service_role','public.hotel_claim_notification(uuid,uuid)','EXECUTE')
   then raise exception 'Legacy dispatch remains enabled or canonical dispatch disabled';end if;
  if not exists(select 1 from public.notification_jobs jn join hotel_private.notification_deliveries d on d.job_id=jn.id where jn.id=j and jn.status='sent' and d.event_key='receipt:'||ref and d.payload=jsonb_build_object('reference',ref,'legacyAccepted',true))
   then raise exception 'Accepted legacy deduplication tombstone missing';end if;
  q:=hotel_private.enqueue_notification(p,'receipt:'||ref,'booking_receipt',jsonb_build_object('reference',ref,'to','qa@example.invalid'),null);
  if q is distinct from j then raise exception 'Old accepted receipt enqueued again';end if;
  execute 'set local role service_role';
  if public.hotel_claim_notification(p,j) is not null then raise exception 'Historical accepted receipt reclaimed';end if;
  execute 'reset role';
  q:=hotel_private.enqueue_notification(p,'arrangement:'||gen_random_uuid()::text,'service_arrangement',jsonb_build_object('reference','HREQ-0000000000000000'),null);
  execute 'set local role service_role';
  claim:=public.hotel_claim_notification(p,q);
  if claim->>'state'<>'claimed' or not public.hotel_finish_notification(p,q,(claim->>'token')::uuid,true) then raise exception 'Canonical worker could not finish new job';end if;
  execute 'reset role';
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id=p) or exists(select 1 from public.notification_jobs where id=j) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
