-- Disposable QA database only. Synthetic charge records; no provider requests.
do $qa$
declare p uuid:=gen_random_uuid(); otherp uuid:=gen_random_uuid(); t uuid:=gen_random_uuid();
 refs text[]:=array[]::text[]; ref text; sid text:='cs_live_'||replace(gen_random_uuid()::text,'-','');
 pi text:='pi_'||replace(gen_random_uuid()::text,'-',''); paid timestamptz:=statement_timestamp();
 provider_id numeric:=8000000000000000000::numeric+floor(random()*1000000000)::numeric*100;
 job1 uuid;job2 uuid;claimed jsonb;success boolean:=false;
begin
 if has_function_privilege('anon','public.hotel_queue_booking_receipt(uuid,text,text,boolean)','execute')
 or has_function_privilege('authenticated','public.hotel_queue_booking_receipt(uuid,text,text,boolean)','execute')
 or has_function_privilege('service_role','hotel_private.queue_verified_room_receipt(uuid,text)','execute') then raise exception 'Unsafe receipt grants';end if;
 begin
  insert into public.properties(id,name,currency,timezone) values(p,'Synthetic backend notification QA','NGN','Africa/Lagos'),(otherp,'Other synthetic QA','NGN','Africa/Lagos');
  insert into public.room_types(id,property_id,name,nightly_rate_minor,capacity) values(t,p,'QA room',75000,2);
  for i in 1..4 loop
   insert into public.rooms(property_id,room_type_id,room_number) values(p,t,'Receipt QA-'||i);
   ref:='hotel-'||gen_random_uuid()::text;
   perform public.hotel_create_quoted_checkout(p,t,current_date+2,current_date+4,2,'Synthetic guest','qa-booking@example.invalid','',ref,75000);
   refs:=array_append(refs,ref);
  end loop;
  -- No payment: no email. Test evidence: no real booking receipt.
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[1],150000,'NGN')<>'manual_review' or public.hotel_queue_booking_receipt(p,refs[1],'wrong@example.invalid',false) is not null then raise exception 'Unverified receipt';end if;
  execute 'reset role';
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values
   (refs[2],provider_id::text,150000,'NGN','live',paid),(refs[3],(provider_id+1)::text,150000,'NGN','test',paid);
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=sid,status='initialized' where reference=refs[4];
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[2],150000,'NGN')<>'confirmed' or public.hotel_complete_checkout(refs[2],150000,'NGN')<>'confirmed' then raise exception 'Paystack settlement/replay';end if;
  if public.hotel_complete_checkout(refs[3],150000,'NGN')<>'confirmed' or public.hotel_queue_booking_receipt(p,refs[3],'wrong@example.invalid',false) is not null then raise exception 'Test charge queued live receipt';end if;
  if public.hotel_complete_stripe_checkout(p,refs[4],sid,pi,150000,'NGN','live',paid,null,null)<>'confirmed' then raise exception 'Stripe status-recovery settlement';end if;
  execute 'reset role';
  if (select count(*) from hotel_private.notification_deliveries where property_id=p)<>2 then raise exception 'Expected exactly two durable receipts';end if;
  select job_id into strict job1 from hotel_private.notification_deliveries where property_id=p and event_key='receipt:'||refs[2] and payload->>'to'='qa-booking@example.invalid' and payload->>'amountMinor'='150000' and payload->>'isDemo'='false';
  select job_id into strict job2 from hotel_private.notification_deliveries where property_id=p and event_key='receipt:'||refs[4] and payload->>'to'='qa-booking@example.invalid';
  execute 'set local role service_role';
  if public.hotel_queue_booking_receipt(p,refs[2],'other@example.invalid',false) is distinct from job1 or public.hotel_queue_booking_receipt(p,refs[4],null,false) is distinct from job2 or public.hotel_queue_booking_receipt(otherp,refs[4],null,false) is not null then raise exception 'Receipt replay or property boundary';end if;
  claimed:=public.hotel_claim_notification(p,job2);
  if claimed->>'state'<>'claimed' or claimed->'payload'->>'to'<>'qa-booking@example.invalid' then raise exception 'Receipt claim';end if;
  if public.hotel_claim_notification(p,job2) is not null or not public.hotel_finish_notification(p,job2,(claimed->>'token')::uuid,false) then raise exception 'Notification lease/retry';end if;
  execute 'reset role';
  if (select status from public.notification_jobs where id=job2)<>'queued' or (select count(*) from hotel_private.notification_deliveries where property_id=p)<>2 then raise exception 'Retry or dedup';end if;
  success:=true;
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if not success or exists(select 1 from public.properties where id in (p,otherp)) or exists(select 1 from hotel_private.notification_deliveries where property_id=p) then raise exception 'Fixture cleanup';end if;
end $qa$;
select 'PASS: both room providers, status recovery, trusted guest recipient, no live receipt from test/no charge, deduplication, cross-property denial, worker claim/retry, rollback' as result;
