-- Execute only on disposable managed PostgreSQL with the folio candidate SQL applied.
-- All provider identities are synthetic; no provider request is made.
do $qa$
declare p uuid:=gen_random_uuid();p2 uuid:=gen_random_uuid();t uuid:=gen_random_uuid();u uuid:=gen_random_uuid();v uuid:=gen_random_uuid();
 booking text:='hotel-'||gen_random_uuid()::text;ref text:='folio-'||gen_random_uuid()::text;
 ref2 text:='folio-'||gen_random_uuid()::text;ref3 text:='folio-'||gen_random_uuid()::text;
 refund_request uuid:=gen_random_uuid();refund_id text:='re_'||replace(gen_random_uuid()::text,'-','');refunds jsonb;reservation uuid;folio uuid;ord uuid:=gen_random_uuid();q jsonb;paid timestamptz:=date_trunc('second',now());
 session text:='cs_live_'||replace(gen_random_uuid()::text,'-','');intent text:='pi_'||replace(gen_random_uuid()::text,'-','');charge text:='ch_'||replace(gen_random_uuid()::text,'-','');
 session2 text:='cs_live_'||replace(gen_random_uuid()::text,'-','');intent2 text:='pi_'||replace(gen_random_uuid()::text,'-','');charge2 text:='ch_'||replace(gen_random_uuid()::text,'-','');
begin
 if has_function_privilege('anon','public.hotel_settle_folio_stripe(uuid,text,text,text,text,bigint,text,text,timestamptz,boolean)','EXECUTE') or
 has_function_privilege('authenticated','public.hotel_open_folio_payment(uuid,text,text,bigint,text)','EXECUTE') or
 has_function_privilege('anon','public.hotel_post_approved_service_charge(uuid,uuid,uuid,text,bigint,text)','EXECUTE') or
 has_table_privilege('authenticated','public.hotel_folio_payment_attempts','SELECT') or
 has_table_privilege('service_role','public.hotel_folio_stripe_captures','UPDATE') or
 has_table_privilege('service_role','public.hotel_folio_stripe_captures','DELETE') then raise exception 'Unexpected grants';end if;
 insert into public.properties(id,name,currency,timezone) values(p,'Synthetic folio QA','NGN','Africa/Lagos'),(p2,'Synthetic foreign QA','NGN','Africa/Lagos');
 insert into public.room_types(id,property_id,name,nightly_rate_minor,capacity) values(t,p,'QA room',75000,2);
 insert into public.rooms(property_id,room_type_id,room_number) values(p,t,'QA-1');
 perform public.hotel_create_quoted_checkout(p,t,current_date+2,current_date+4,2,'Synthetic guest','folio-qa@example.invalid','',booking,75000);
 select reservation_id into strict reservation from public.hotel_checkout_sessions where reference=booking;
 -- Seed a real database settlement with synthetic provider evidence, not a charge.
 update public.hotel_checkout_sessions set payment_provider='stripe',status='initialized',
  provider_session_id='cs_live_'||replace(gen_random_uuid()::text,'-','') where reference=booking;
 execute 'set local role service_role';
 if public.hotel_complete_stripe_checkout(p,booking,
   (select provider_session_id from public.hotel_checkout_sessions where reference=booking),
   'pi_'||replace(gen_random_uuid()::text,'-',''),150000,'NGN','live',paid,null,null)<>'confirmed'
   then raise exception 'Initial synthetic room settlement failed';end if;
 execute 'reset role';
 select id into strict folio from public.folios where property_id=p and reservation_id=reservation;
 -- Older hosted QA settlement RPCs omit the room charge. Prove the new
 -- adapter refuses that inconsistent ledger, then establish the fixture
 -- expected from the integrated room settlement migration.
 if not exists(select 1 from public.folio_entries where property_id=p and folio_id=folio and kind='room_charge' and source_id=reservation) then
  execute 'set local role service_role';
  if public.hotel_quote_folio_payment(p,booking) is not null then raise exception 'Incomplete room ledger accepted';end if;
  execute 'reset role';
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id)
   values(p,folio,'room_charge',150000,'Accommodation',reservation);
 end if;
 insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description) values(p,folio,'restaurant_charge',10000,'Synthetic restaurant balance');
 insert into auth.users(id,email) values(u,u::text||'@example.invalid'),(v,v::text||'@example.invalid');
 insert into public.staff_memberships(property_id,user_id,role,active) values(p,u,'owner',true);
 perform set_config('request.jwt.claim.sub',v::text,true);execute 'set local role authenticated';
 begin
 perform public.hotel_post_approved_service_charge(p,reservation,ord,'laundry',5000,'Approved synthetic order');
 raise exception 'Unauthorized staff charge succeeded';
 exception when insufficient_privilege then null;end;
 execute 'reset role';
 perform set_config('request.jwt.claim.sub',u::text,true);execute 'set local role authenticated';
 if public.hotel_post_approved_service_charge(p,reservation,ord,'laundry',5000,'Approved synthetic order')<>ord or
    public.hotel_post_approved_service_charge(p,reservation,ord,'laundry',5000,'Approved synthetic order')<>ord then raise exception 'Idempotent staff charge failed';end if;
 begin
 perform public.hotel_post_approved_service_charge(p,reservation,ord,'laundry',6000,'Approved synthetic order');
 raise exception 'Changed price accepted';
 exception when invalid_parameter_value then null;end;
 execute 'reset role';
 if (select count(*) from public.folio_entries where property_id=p and source_id=ord)<>1 then raise exception 'Duplicate service charge';end if;
 execute 'set local role service_role';
 q:=public.hotel_quote_folio_payment(p,booking);
 if q->>'amountMinor' is distinct from '15000' or q->>'reviewRequired' is distinct from 'false' then raise exception 'Invalid folio quote: %',q;end if;
 if public.hotel_quote_folio_payment(p2,booking) is not null then raise exception 'Foreign booking authorized';end if;
 q:=public.hotel_open_folio_payment(p,booking,ref,14999,'live');
 if q->>'state' is distinct from 'quote_changed' then raise exception 'Wrong amount accepted';end if;
 q:=public.hotel_open_folio_payment(p,booking,ref,15000,'live');
 if q->>'status' is distinct from 'pending' then raise exception 'Allocation failed: %',q;end if;
 if (public.hotel_open_folio_payment(p,booking,ref,15000,'live')->>'reference') is distinct from ref then raise exception 'Allocation replay failed';end if;
 if (public.hotel_open_folio_payment(p,booking,ref2,15000,'live')->>'state') is distinct from 'active_payment' then raise exception 'Second checkout allowed';end if;
 if public.hotel_get_folio_payment(p2,booking,ref) is not null then raise exception 'Foreign attempt returned';end if;
 if (public.hotel_bind_folio_stripe_session(p,ref,session)->>'status') is distinct from 'initialized' then raise exception 'Session bind failed';end if;
 if public.hotel_bind_folio_stripe_session(p,ref,session2) is not null then raise exception 'Session replacement allowed';end if;
 if public.hotel_settle_folio_stripe(p,ref,session,intent,charge,14999,'NGN','live',paid,true)<>'manual_review' then raise exception 'Invalid settlement accepted';end if;
 if public.hotel_settle_folio_stripe(p,ref,session,intent,charge,15000,'NGN','live',paid,true)<>'verified' then raise exception 'Matching settlement failed';end if;
 if public.hotel_settle_folio_stripe(p,ref,session,intent,charge,15000,'NGN','live',paid,true)<>'verified' then raise exception 'Settlement replay failed';end if;
 q:=public.hotel_quote_folio_payment(p,booking);
 if q->>'amountMinor' is distinct from '0' then raise exception 'Remaining balance incorrect: %',q;end if;
 execute 'reset role';
 if (select count(*) from public.payment_transactions where provider_reference=ref)<>1 or
 (select count(*) from public.folio_entries e join public.payment_transactions x on x.id=e.source_id where e.property_id=p and x.provider_reference=ref and e.kind='payment')<>1 then raise exception 'Duplicate financial posting';end if;

 -- One owner-approved dispatch claim, no provider POST is made by this SQL.
 execute 'set local role service_role';
 begin
  perform public.hotel_claim_folio_refund(p,ref,refund_request,v,5000,'Approved synthetic refund');
  raise exception 'Unauthorized refund claim';
 exception when insufficient_privilege then null;end;
 begin
  perform public.hotel_claim_folio_refund(p2,ref,refund_request,u,5000,'Approved synthetic refund');
  raise exception 'Foreign refund claim';
 exception when insufficient_privilege then null;end;
 q:=public.hotel_claim_folio_refund(p,ref,refund_request,u,5000,'Approved synthetic refund');
 if q->>'state'<>'claimed' then raise exception 'Owner claim failed %',q;end if;
 if public.hotel_claim_folio_refund(p,ref,refund_request,u,5000,'Approved synthetic refund')->>'state'<>'existing' then raise exception 'Claim replay failed';end if;
 if public.hotel_claim_folio_refund(p,ref,gen_random_uuid(),u,1000,'Different synthetic refund')->>'state'<>'conflict' then raise exception 'Second claim allowed';end if;
 if public.hotel_quote_folio_payment(p,booking)->>'reviewRequired'<>'true' then raise exception 'Claim did not freeze collection';end if;
 refunds:=jsonb_build_array(jsonb_build_object('id',refund_id,'status','pending','amountMinor',5000));
 q:=public.hotel_sync_folio_adjustments(p,ref,intent,charge,refunds,'[]',0);
 if q->>'newRecords'<>'0' then raise exception 'Pending refund posted';end if;
 refunds:=jsonb_build_array(jsonb_build_object('id',refund_id,'status','succeeded','amountMinor',5000));
 begin
  perform public.hotel_sync_folio_adjustments(p,ref,'pi_wrong',charge,refunds,'[]',5000);
  raise exception 'Wrong intent accepted';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.hotel_sync_folio_adjustments(p,ref,intent,charge,refunds,'[]',5001);
  raise exception 'Conflicting total accepted';
 exception when invalid_parameter_value then null;end;
 q:=public.hotel_sync_folio_adjustments(p,ref,intent,charge,refunds,'[]',5000);
 if q->>'newRecords'<>'1' or q->>'postedToFolio'<>'true' then raise exception 'Refund not posted %',q;end if;
 if public.hotel_sync_folio_adjustments(p,ref,intent,charge,refunds,'[]',5000)->>'newRecords'<>'0' then raise exception 'Refund replay duplicated';end if;
 q:=public.hotel_sync_folio_adjustments(p,ref,intent,charge,'[]','[]',0);
 if q->>'issue'<>'historical_refund_changed' then raise exception 'Missing historical refund ignored';end if;
 execute 'reset role';
 if (select count(*) from public.hotel_folio_refund_records where reference=ref)<>1 or
 (select count(*) from public.folio_entries e join public.hotel_folio_refund_records r on e.source_id=r.id where r.reference=ref and e.kind='refund' and e.amount_minor=5000)<>1 then raise exception 'Incorrect refund journal';end if;
 if has_function_privilege('authenticated','public.hotel_sync_folio_adjustments(uuid,text,text,text,jsonb,jsonb,bigint)','EXECUTE') or
 has_function_privilege('anon','public.hotel_claim_folio_refund(uuid,text,uuid,uuid,bigint,text)','EXECUTE') or
 has_table_privilege('service_role','public.hotel_folio_refund_records','UPDATE,DELETE,TRUNCATE') then raise exception 'Unsafe adjustment grants';end if;
end $qa$;
select 'FOLIO_REFUND_ACCOUNTING_QA_PASSED' as result;
