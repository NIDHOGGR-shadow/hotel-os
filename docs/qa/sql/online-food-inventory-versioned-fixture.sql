-- Requires the exact two input migrations and the versioned repair.
-- Synthetic data only. Assertions and test rows roll back in a subtransaction.
DO $qa$
declare
 p uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); other_u uuid:=gen_random_uuid();
 item uuid:=gen_random_uuid(); stock uuid:=gen_random_uuid(); ref text:='food-'||gen_random_uuid()::text;
 item2 uuid:=gen_random_uuid(); s1 uuid:=gen_random_uuid(); s2 uuid:=gen_random_uuid(); swap_id uuid; ref2 text:='food-'||gen_random_uuid()::text;
 v integer; v2 integer; balance numeric; n integer; ok boolean:=false;
begin
 if has_function_privilege('authenticated','public.hotel_update_food_preparation(uuid,text,text)','EXECUTE')
  or has_function_privilege('anon','public.hotel_update_food_preparation(uuid,text,text)','EXECUTE')
  or has_function_privilege('service_role','public.hotel_update_food_preparation(uuid,text,text)','EXECUTE')
  or has_function_privilege('anon','public.hotel_update_food_preparation(uuid,text,text,text,integer)','EXECUTE')
  or not has_function_privilege('authenticated','public.hotel_update_food_preparation(uuid,text,text,text,integer)','EXECUTE')
 then raise exception 'Unsafe preparation function grants';end if;
 begin
  insert into public.properties(id,name) values(p,'QA versioned dining');
  insert into auth.users(id,email) values(u,'qa-'||u||'@example.invalid'),(other_u,'qa-'||other_u||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,u,'restaurant'),(p,other_u,'restaurant');
  insert into public.menu_items(id,property_id,name,price_minor,tracks_ingredients) values(item,p,'Synthetic tracked meal',30000,true),(item2,p,'Synthetic two ingredient meal',30000,true);
  if s1>s2 then swap_id:=s1;s1:=s2;s2:=swap_id;end if;
  insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values(stock,p,'QA-'||stock,'Rice','kg',0),(s1,p,'QA-'||s1,'Enough','kg',0),(s2,p,'QA-'||s2,'Short','kg',0);
  insert into public.recipe_ingredients(property_id,menu_item_id,stock_item_id,quantity_per_serving) values(p,item,stock,0.200),(p,item2,s1,1),(p,item2,s2,1);
  insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key) values
   (p,stock,10,'receipt','qa_seed',gen_random_uuid(),gen_random_uuid()),(p,s1,2,'receipt','qa_seed',gen_random_uuid(),gen_random_uuid()),(p,s2,0.2,'receipt','qa_seed',gen_random_uuid(),gen_random_uuid());
  insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values
   (ref,p,item,'Synthetic tracked meal',3,30000,'qa@example.invalid','room','101'),(ref2,p,item2,'Synthetic two ingredient meal',1,30000,'qa@example.invalid','table','T1');
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values
   (ref,gen_random_uuid()::text,90000,'NGN','live',now()),(ref2,gen_random_uuid()::text,30000,'NGN','live',now());
  update public.hotel_food_purchases set paid_at=now() where reference in(ref,ref2);
  -- A later recipe edit must not change the original purchase snapshot.
  update public.recipe_ingredients set quantity_per_serving=0.500 where property_id=p and menu_item_id=item and stock_item_id=stock;
  select handoff_version into v from public.hotel_food_purchases where reference=ref;
  select handoff_version into v2 from public.hotel_food_purchases where reference=ref2;
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  perform public.hotel_assign_food_order(p,ref,u,v);v:=v+1;
  begin perform public.hotel_update_food_preparation(p,ref,'ready');raise exception 'Legacy preparation call accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',other_u::text,true);
  begin perform public.hotel_update_food_preparation(p,ref,'preparing','',v);raise exception 'Wrong assignee accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',u::text,true);
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',v);raise exception 'Skipped preparation accepted';exception when invalid_parameter_value then null;end;
  if public.hotel_update_food_preparation(p,ref,'exception','Synthetic kitchen delay',v)<>'exception' then raise exception 'Exception failed';end if;v:=v+1;
  if public.hotel_update_food_preparation(p,ref,'preparing','',v)<>'preparing' then raise exception 'Resume failed';end if;v:=v+1;
  if public.hotel_update_food_preparation(p,ref,'ready','',v)<>'ready' then raise exception 'Ready failed';end if;v:=v+1;
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',v-1);raise exception 'Stale ready accepted';exception when serialization_failure then null;end;
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',v);raise exception 'Repeated ready accepted';exception when invalid_parameter_value then null;end;
  if public.hotel_update_food_preparation(p,ref2,'preparing','',v2)<>'preparing' then raise exception 'Second preparation failed';end if;
  begin perform public.hotel_update_food_preparation(p,ref2,'ready','',v2+1);raise exception 'Short stock ready accepted';exception when invalid_parameter_value then if sqlerrm<>'Insufficient ingredient stock' then raise;end if;end;
  execute 'reset role';
  if not exists(select 1 from public.hotel_food_purchases where reference=ref and preparation_status='ready' and inventory_status='deducted' and handoff_version=v) then raise exception 'Ready state mismatch';end if;
  select sum(quantity_delta) into balance from public.stock_movements where property_id=p and stock_item_id=stock;
  if balance<>9.400 then raise exception 'Expected 9.400 kg, got %',balance;end if;
  select count(*) into n from public.stock_movements where property_id=p and stock_item_id=stock and source_type='online_food_purchase' and quantity_delta=-0.600;
  if n<>1 then raise exception 'Expected one 0.600 kg deduction';end if;
  if (select count(*) from public.stock_movements where property_id=p and source_type='online_food_purchase')<>1 then raise exception 'Partial or duplicate stock movement';end if;
  if not exists(select 1 from public.hotel_food_purchases where reference=ref2 and preparation_status='preparing' and inventory_status='pending' and handoff_version=v2+1) then raise exception 'Failed transaction advanced order';end if;
  if (select sum(quantity_delta) from public.stock_movements where property_id=p and stock_item_id=s1)<>2 or (select sum(quantity_delta) from public.stock_movements where property_id=p and stock_item_id=s2)<>0.2 then raise exception 'Insufficient stock rollback failed';end if;
  if (select count(*) from public.audit_events where property_id=p and action='restaurant.online_purchase_inventory_resolved' and details->>'reference'=ref)<>1 then raise exception 'Inventory audit count mismatch';end if;
  ok:=true;raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if not ok or exists(select 1 from public.properties where id=p) or exists(select 1 from auth.users where id in(u,other_u)) then raise exception 'Fixture or cleanup failed';end if;
end $qa$;
