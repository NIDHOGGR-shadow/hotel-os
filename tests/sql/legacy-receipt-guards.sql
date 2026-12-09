-- Real PostgreSQL assertions. Run only in a disposable QA database after migrations.
-- Fixtures exist solely inside the rolled-back PL/pgSQL subtransaction.
DO $qa$
declare p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
 g uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid(); booking uuid:=gen_random_uuid();
 item uuid:=gen_random_uuid(); room_ref text:='hotel-'||gen_random_uuid()::text;
 food_ref text:='food-'||gen_random_uuid()::text; bad_ref text:='unsupported-'||gen_random_uuid()::text;
 paid timestamptz:=clock_timestamp(); candidate_role text; result jsonb; n integer;
begin
 if not exists(select 1 from pg_constraint where conrelid='public.hotel_receipt_redemptions'::regclass and conname='hotel_receipt_redemptions_canonical_reference_chk' and convalidated) then raise exception 'Expected validated constraint';end if;
 if has_function_privilege('anon','hotel_private.guard_room_redemption()','EXECUTE') or has_function_privilege('authenticated','hotel_private.guard_room_redemption()','EXECUTE') or has_function_privilege('service_role','hotel_private.guard_room_redemption()','EXECUTE') then raise exception 'Unexpected guard grants';end if;
 begin
  insert into public.properties(id,name) values(p,'WK isolated guard QA'),(p2,'WK isolated other property');
  insert into auth.users(id,email) values(u,'qa-'||u::text||'@example.invalid');
  insert into public.guests(id,property_id,full_name) values(g,p,'Synthetic guest');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'QA room',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,rt,'QA-01');
  insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key) values(booking,p,g,rt,rm,current_date+1,current_date+2,'confirmed',100000,100000,gen_random_uuid());
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status,paid_at) values(room_ref,p,booking,100000,'NGN','verified',paid);
  insert into public.staff_memberships(property_id,user_id,role) values(p2,u,'owner');
  execute 'set local role service_role';
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(bad_ref,p,u);
   raise exception 'Unsupported reference accepted';
  exception when check_violation then null;end;
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
   raise exception 'Foreign membership accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  insert into public.staff_memberships(property_id,user_id,role,active) values(p,u,'front_desk',false);
  execute 'set local role service_role';
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
   raise exception 'Inactive member accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  foreach candidate_role in array array['accountant','restaurant','concierge','facilities','events','inventory','housekeeping'] loop
   update public.staff_memberships set role=candidate_role,active=true where property_id=p and user_id=u;
   execute 'set local role service_role';
   begin
    insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
    raise exception 'Unauthorized room role accepted: %',candidate_role;
   exception when insufficient_privilege then null;end;
   execute 'reset role';
  end loop;
  foreach candidate_role in array array['owner','manager','front_desk'] loop
   update public.staff_memberships set role=candidate_role,active=true where property_id=p and user_id=u;
   begin
    execute 'set local role service_role';
    insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
    select count(*) into n from public.hotel_receipt_redemptions where reference=room_ref and property_id=p and staff_user_id=u and redeemed_at is not null;
    if n<>1 then raise exception 'Authorized room role failed: %',candidate_role;end if;
    begin
     insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
     raise exception 'Duplicate room attendance';
    exception when unique_violation then null;end;
    begin
     update public.hotel_receipt_redemptions set redeemed_at=now() where reference=room_ref;
     raise exception 'Mutable attendance';
    exception when insufficient_privilege then null;end;
    begin
     delete from public.hotel_receipt_redemptions where reference=room_ref;
     raise exception 'Deletable attendance';
    exception when insufficient_privilege then null;end;
    raise exception using errcode='ZX003',message='Intentional role-case rollback';
   exception when sqlstate 'ZX003' then null;end;
  end loop;
  execute 'set local role service_role';
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values('hotel-'||repeat('-',36),p,u);
   raise exception 'Malformed reference accepted';
  exception when check_violation or sqlstate '22023' then null;end;
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values('hotel-'||gen_random_uuid()::text,p,u);
   raise exception 'Unknown room receipt accepted';
  exception when sqlstate '22023' then null;end;
  execute 'reset role';
  execute 'set local role authenticated';
  begin
   insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(room_ref,p,u);
   raise exception 'Direct staff write accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  execute 'set local role anon';
  begin
   perform 1 from public.hotel_receipt_redemptions where reference=room_ref;
   raise exception 'Anonymous read accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  update public.staff_memberships set role='restaurant' where property_id=p and user_id=u;
  insert into public.menu_items(id,property_id,name,price_minor) values(item,p,'QA meal',250000);
  insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label,paid_at,preparation_status,handoff_status,assigned_to) values(food_ref,p,item,'QA meal',1,250000,'qa-guest@example.invalid','table','QA-1',paid,'ready','in_progress',u);
  -- Synthetic ledger fixture only; no provider request or actual payment.
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values(food_ref,'qa-'||gen_random_uuid()::text,250000,'NGN','live',paid);
  execute 'set local role service_role';
  begin
   perform public.hotel_redeem_food_attendance(p,food_ref,u,2);
   raise exception 'Stale food workflow accepted';
  exception when serialization_failure then null;end;
  result:=public.hotel_redeem_food_attendance(p,food_ref,u,1);
  if result is null or result->>'reference' is distinct from food_ref then raise exception 'Food compatibility failed';end if;
  if public.hotel_redeem_food_attendance(p,food_ref,u,1) is not null then raise exception 'Duplicate food fulfillment';end if;
  execute 'reset role';
  select count(*) into n from public.hotel_food_purchases where reference=food_ref and property_id=p and handoff_status='delivered' and handoff_version=2;
  if n<>1 then raise exception 'Food lifecycle state incorrect';end if;
  select count(*) into n from public.hotel_food_handoff_events where reference=food_ref and property_id=p and status='delivered' and actor_user_id=u;
  if n<>1 then raise exception 'Food lifecycle history incorrect';end if;
  select count(*) into n from public.hotel_receipt_redemptions where reference=food_ref and property_id=p and staff_user_id=u;
  if n<>1 then raise exception 'Food redemption count incorrect';end if;
  select count(*) into n from public.audit_events where property_id=p and details->>'reference'=food_ref and action in ('payment.fulfillment.claimed','food.handoff_delivered');
  if n<>2 then raise exception 'Food audit history incorrect';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;
 end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from auth.users where id=u) or exists(select 1 from public.hotel_receipt_redemptions where reference in(room_ref,food_ref,bad_ref)) or exists(select 1 from public.paystack_verified_charges where reference=food_ref) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
