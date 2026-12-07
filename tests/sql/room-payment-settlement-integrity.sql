-- Managed PostgreSQL or fresh disposable CI only. Synthetic provider evidence
-- exercises the database contract; it is not an actual provider transaction.
do $qa$
declare
 p uuid:=gen_random_uuid(); t uuid:=gen_random_uuid(); n integer; ref text;
 refs text[]:=array[]::text[]; stays uuid[]:=array[]::uuid[];
 stripe_sessions text[]:=array[]::text[]; intents text[]:=array[]::text[];
 provider_id text:=(9000000000000000000::numeric+floor(random()*1000000000)::numeric*100)::text;
 paid timestamptz:=statement_timestamp(); event_id text:='evt_'||replace(gen_random_uuid()::text,'-','');
 folio uuid; txn uuid;
begin
 if has_function_privilege('anon','public.hotel_complete_checkout(text,bigint,text)','EXECUTE') or
  has_function_privilege('authenticated','public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamptz,text,text)','EXECUTE') or
  has_function_privilege('service_role','hotel_private.post_room_payment_finance(uuid,uuid,text,text,bigint,text,timestamptz)','EXECUTE') then raise exception 'Unsafe settlement grants';end if;
 begin
  insert into public.properties(id,name,currency,timezone) values(p,'Synthetic Q1 settlement QA','NGN','Africa/Lagos');
  insert into public.room_types(id,property_id,name,nightly_rate_minor,capacity) values(t,p,'QA room',75000,2);
  for i in 1..10 loop
   insert into public.rooms(property_id,room_type_id,room_number) values(p,t,'QA-'||i);
   ref:='hotel-'||gen_random_uuid()::text;
   perform public.hotel_create_quoted_checkout(p,t,current_date+2,current_date+4,2,'Synthetic guest','qa@example.invalid','',ref,75000);
   refs:=array_append(refs,ref);
   stays:=array_append(stays,(select reservation_id from public.hotel_checkout_sessions where reference=ref));
   stripe_sessions:=array_append(stripe_sessions,'cs_test_'||replace(gen_random_uuid()::text,'-',''));
   intents:=array_append(intents,'pi_'||replace(gen_random_uuid()::text,'-',''));
  end loop;
  -- 1: no independently verified payment; a valid room quote is not a charge.
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[1],150000,'NGN')<>'manual_review' then raise exception 'Missing ledger allowed confirmation';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[1])<>'payment_pending' or exists(select 1 from public.folios where reservation_id=stays[1]) then raise exception 'Missing charge produced financial writes';end if;
  -- 2: correct verified charge + retries. Preserve provider timestamp and exact ledger.
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(refs[2],provider_id,150000,'NGN','test',paid);
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[2],150000,'NGN')<>'confirmed' or public.hotel_complete_checkout(refs[2],150000,'NGN')<>'confirmed' then raise exception 'Valid Paystack settlement/retry failed';end if;
  execute 'reset role';
  if (select status from public.hotel_checkout_sessions where reference=refs[2])<>'verified' or (select paid_at from public.hotel_checkout_sessions where reference=refs[2]) is distinct from paid or not hotel_private.room_payment_finance_matches(p,stays[2],'paystack',refs[2],150000,'NGN') then raise exception 'Paystack settlement finance mismatch';end if;
  select count(*) into n from public.payment_transactions where property_id=p and provider_reference=refs[2];if n<>1 then raise exception 'Duplicate Paystack transaction';end if;
  -- 3: cannot reuse a provider transaction for another reference.
  begin
   insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(refs[3],provider_id,150000,'NGN','test',paid);
   raise exception 'Duplicate provider ID accepted';
  exception when unique_violation then null;end;
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(refs[3],(provider_id::numeric+1)::text,149999,'NGN','test',paid);
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[3],150000,'NGN')<>'manual_review' then raise exception 'Wrong ledger amount confirmed';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[3])<>'payment_pending' or exists(select 1 from public.folios where reservation_id=stays[3]) then raise exception 'Wrong charge produced finance';end if;
  -- 4: foreign folio already claims the reference. No reservation or new folio writes.
  select id into strict folio from public.folios where property_id=p and reservation_id=stays[2];
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status)
   values(p,folio,'paystack',refs[4],1,'NGN','failed') returning id into txn;
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(refs[4],(provider_id::numeric+2)::text,150000,'NGN','test',paid);
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[4],150000,'NGN')<>'manual_review' then raise exception 'Foreign Paystack folio confirmed';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[4])<>'payment_pending' or exists(select 1 from public.folios where reservation_id=stays[4]) or (select status from public.payment_transactions where id=txn)<>'failed' then raise exception 'Paystack conflict partially committed';end if;
  -- 5: valid Stripe settlement and same event / same intent replay.
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=stripe_sessions[5],status='initialized' where reference=refs[5];
  execute 'set local role service_role';
  if public.hotel_complete_stripe_checkout(p,refs[5],stripe_sessions[5],intents[5],150000,'NGN','test',paid,event_id,'checkout.session.completed')<>'confirmed' then raise exception 'Valid Stripe settlement failed';end if;
  if public.hotel_complete_stripe_checkout(p,refs[5],stripe_sessions[5],intents[5],150000,'NGN','test',paid,event_id,'checkout.session.completed')<>'duplicate' then raise exception 'Stripe event replay not deduplicated';end if;
  if public.hotel_complete_stripe_checkout(p,refs[5],stripe_sessions[5],intents[5],150000,'NGN','test',paid,null,null)<>'confirmed' then raise exception 'Stripe status recovery failed';end if;
  if public.hotel_complete_stripe_checkout(p,refs[5],stripe_sessions[5],intents[6],150000,'NGN','test',paid,event_id,'checkout.session.completed')<>'manual_review' then raise exception 'Conflicting verified Stripe intent accepted';end if;
  execute 'reset role';
  if not hotel_private.room_payment_finance_matches(p,stays[5],'stripe',refs[5],150000,'NGN') or (select status from public.hotel_checkout_sessions where reference=refs[5])<>'verified' then raise exception 'Stripe conflicting retry damaged verified booking';end if;
  -- 6: Stripe transaction exists on a different folio. Original code partially confirmed.
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=stripe_sessions[6],status='initialized' where reference=refs[6];
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status) values(p,folio,'stripe',refs[6],1,'NGN','failed') returning id into txn;
  execute 'set local role service_role';
  if public.hotel_complete_stripe_checkout(p,refs[6],stripe_sessions[6],intents[6],150000,'NGN','test',paid,null,null)<>'manual_review' then raise exception 'Foreign Stripe folio confirmed';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[6])<>'payment_pending' or exists(select 1 from public.folios where reservation_id=stays[6]) or (select status from public.payment_transactions where id=txn)<>'failed' then raise exception 'Stripe conflict partially committed';end if;
  if not exists(select 1 from public.stripe_verified_charges where reference=refs[6]) then raise exception 'Verified provider evidence lost on finance conflict';end if;
  -- 7: a signed event ID belongs to only one checkout; never overwrite it.
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=stripe_sessions[7],status='initialized' where reference=refs[7];
  execute 'set local role service_role';
  if public.hotel_complete_stripe_checkout(p,refs[7],stripe_sessions[7],intents[7],150000,'NGN','test',paid,event_id,'checkout.session.completed')<>'manual_review' then raise exception 'Cross-checkout event replay accepted';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[7])<>'payment_pending' or exists(select 1 from public.stripe_verified_charges where reference=refs[7]) then raise exception 'Cross-checkout event produced finance';end if;
  -- 8: conflicting pre-existing room-charge entry on wrong folio cannot be silently ignored.
  insert into public.folio_entries(property_id,folio_id,kind,amount_minor,description,source_id) values(p,folio,'room_charge',1,'Synthetic conflict',stays[8]);
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(refs[8],(provider_id::numeric+3)::text,150000,'NGN','test',paid);
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[8],150000,'NGN')<>'manual_review' then raise exception 'Conflicting room charge ignored';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[8])<>'payment_pending' or exists(select 1 from public.folios where reservation_id=stays[8]) or exists(select 1 from public.payment_transactions where provider_reference=refs[8]) then raise exception 'Conflicting entry partially committed';end if;
  -- 9: late Stripe payment cannot reacquire or indefinitely occupy the room.
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=stripe_sessions[9],status='initialized',expires_at=now()-interval '1 second' where reference=refs[9];
  execute 'set local role service_role';
  if public.hotel_complete_stripe_checkout(p,refs[9],stripe_sessions[9],intents[9],150000,'NGN','test',paid,null,null)<>'manual_review' then raise exception 'Expired Stripe hold confirmed';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[9])<>'cancelled' or exists(select 1 from public.folios where reservation_id=stays[9]) then raise exception 'Expired Stripe hold not released safely';end if;
  -- 10: preserve the managed Stripe correction: an existing payment timestamp
  -- must agree with the independently verified provider evidence.
  update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id=stripe_sessions[10],status='initialized' where reference=refs[10];
  insert into public.folios(property_id,reservation_id) values(p,stays[10]) returning id into folio;
  insert into public.payment_transactions(property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
   values(p,folio,'stripe',refs[10],150000,'NGN','verified',paid-interval '1 second') returning id into txn;
  execute 'set local role service_role';
  if public.hotel_complete_stripe_checkout(p,refs[10],stripe_sessions[10],intents[10],150000,'NGN','test',paid,null,null)<>'manual_review' then raise exception 'Conflicting verified timestamp accepted';end if;
  execute 'reset role';
  if (select status from public.reservations where id=stays[10])<>'payment_pending' or exists(select 1 from public.folio_entries where folio_id=folio) or (select verified_at from public.payment_transactions where id=txn) is distinct from paid-interval '1 second' then raise exception 'Timestamp conflict partially committed';end if;
  -- Explicitly prove a historical refund cannot be converted back to verified.
  update public.payment_transactions set status='refunded' where provider='paystack' and provider_reference=refs[2];
  execute 'set local role service_role';
  if public.hotel_complete_checkout(refs[2],150000,'NGN')<>'manual_review' then raise exception 'Refunded charge reported confirmed';end if;
  execute 'reset role';
  if (select status from public.payment_transactions where provider='paystack' and provider_reference=refs[2])<>'refunded' then raise exception 'Refund overwritten';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id=p) or exists(select 1 from public.paystack_verified_charges where reference=any(refs)) or exists(select 1 from public.stripe_verified_charges where reference=any(refs)) or exists(select 1 from public.stripe_webhook_events where checkout_reference=any(refs)) then raise exception 'Fixture rollback failed';end if;
end $qa$;
