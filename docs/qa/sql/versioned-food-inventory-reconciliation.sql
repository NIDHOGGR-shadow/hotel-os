-- Isolated managed PostgreSQL fixture; synthetic verified-charge records only.
do $qa$
declare
 p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); own uuid:=gen_random_uuid();
 chef uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); menu uuid:=gen_random_uuid();
 stock1 uuid:=gen_random_uuid(); stock2 uuid:=gen_random_uuid(); ref text:='food-'||gen_random_uuid()::text;
 paid timestamptz:=now(); ver integer; n integer; before1 numeric; before2 numeric;
begin
 if has_function_privilege('anon','public.hotel_update_food_preparation(uuid,text,text,text,integer)','EXECUTE')
  or has_function_privilege('authenticated','public.hotel_update_food_preparation(uuid,text,text)','EXECUTE')
  or not has_function_privilege('authenticated','public.hotel_update_food_preparation(uuid,text,text,text,integer)','EXECUTE')
 then raise exception 'Unsafe food preparation grants';end if;
 begin
  insert into public.properties(id,name) values(p,'Food stock QA'),(p2,'Other food QA');
  insert into auth.users(id,email) values(own,'qa-'||own||'@example.invalid'),(chef,'qa-'||chef||'@example.invalid'),(other,'qa-'||other||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,own,'owner'),(p,chef,'restaurant'),(p,other,'restaurant'),(p2,other,'manager');
  insert into public.menu_items(id,property_id,name,price_minor,tracks_ingredients) values(menu,p,'Tracked QA meal',50000,true);
  insert into public.stock_items(id,property_id,sku,name,unit) values(stock1,p,'QA-1','QA ingredient 1','piece'),(stock2,p,'QA-2','QA ingredient 2','piece');
  insert into public.recipe_ingredients(property_id,menu_item_id,stock_item_id,quantity_per_serving) values(p,menu,stock1,1),(p,menu,stock2,1);
  insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,request_key) values(p,stock1,10,'receipt',gen_random_uuid()),(p,stock2,1,'receipt',gen_random_uuid());
  insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label,paid_at)
   values(ref,p,menu,'Tracked QA meal',2,50000,'qa@example.invalid','table','QA-1',paid);
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at)
   values(ref,'qa-'||gen_random_uuid()::text,100000,'NGN','live',paid);
  -- Subsequent recipe edits cannot change the paid order's original snapshot.
  update public.recipe_ingredients set quantity_per_serving=4 where property_id=p and menu_item_id=menu;
  if not exists(select 1 from public.hotel_food_purchases where reference=ref and inventory_tracked and inventory_status='pending' and jsonb_array_length(ingredient_snapshot)=2) then raise exception 'Order-time recipe snapshot missing';end if;
  if exists(select 1 from public.hotel_food_purchases o cross join lateral jsonb_array_elements(o.ingredient_snapshot) part where o.reference=ref and (part->>'quantity_per_serving')::numeric<>1) then raise exception 'Recipe edit changed stored snapshot';end if;
  perform set_config('request.jwt.claim.sub',own::text,true);
  execute 'set local role authenticated';
  if public.hotel_assign_food_order(p,ref,chef,1) is distinct from ref then raise exception 'Assignment failed';end if;
  perform set_config('request.jwt.claim.sub',other::text,true);
  begin perform public.hotel_update_food_preparation(p,ref,'preparing','',2);raise exception 'Unassigned restaurant staff accepted';exception when insufficient_privilege then null;end;
  begin perform public.hotel_update_food_preparation(p2,ref,'preparing','',2);raise exception 'Foreign order accepted';exception when invalid_parameter_value then null;end;
  begin perform public.hotel_update_food_preparation(p,ref,'preparing');raise exception 'Legacy overload accepted';exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',chef::text,true);
  begin perform public.hotel_update_food_preparation(p,ref,'preparing','',1);raise exception 'Stale preparation version accepted';exception when serialization_failure then null;end;
  if public.hotel_update_food_preparation(p,ref,'exception','Synthetic kitchen issue',2)<>'exception' then raise exception 'Exception transition failed';end if;
  if public.hotel_update_food_preparation(p,ref,'preparing','',3)<>'preparing' then raise exception 'Recovery transition failed';end if;
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',4);raise exception 'Insufficient stock accepted';exception when invalid_parameter_value then null;end;
  execute 'reset role';
  if not exists(select 1 from public.hotel_food_purchases where reference=ref and preparation_status='preparing' and handoff_version=4 and inventory_status='pending') then raise exception 'Failed readiness changed order';end if;
  if exists(select 1 from public.stock_movements where property_id=p and source_type='online_food_purchase') then raise exception 'Failed readiness partially deducted stock';end if;
  insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,request_key) values(p,stock2,5,'receipt',gen_random_uuid());
  perform set_config('request.jwt.claim.sub',chef::text,true);
  execute 'set local role authenticated';
  if public.hotel_update_food_preparation(p,ref,'ready','',4)<>'ready' then raise exception 'Ready transition failed';end if;
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',4);raise exception 'Stale ready replay accepted';exception when serialization_failure then null;end;
  begin perform public.hotel_update_food_preparation(p,ref,'ready','',5);raise exception 'Duplicate ready transition accepted';exception when invalid_parameter_value then null;end;
  execute 'reset role';
  if not exists(select 1 from public.hotel_food_purchases where reference=ref and preparation_status='ready' and handoff_version=5 and inventory_status='deducted') then raise exception 'Final order status mismatch';end if;
  if (select count(*) from public.stock_movements where property_id=p and source_type='online_food_purchase')<>2 or
   (select count(*) from public.stock_movements where property_id=p and source_type='online_food_purchase' and quantity_delta=-2)<>2 then raise exception 'Snapshot or exactly-once stock deduction mismatch';end if;
  if (select sum(quantity_delta) from public.stock_movements where property_id=p and stock_item_id=stock1)<>8 or
   (select sum(quantity_delta) from public.stock_movements where property_id=p and stock_item_id=stock2)<>4 then raise exception 'Incorrect remaining stock';end if;
  if (select count(*) from public.audit_events where property_id=p and action='restaurant.online_purchase_inventory_resolved' and details->>'reference'=ref)<>1 then raise exception 'Inventory audit mismatch';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from public.hotel_food_purchases where reference=ref) or exists(select 1 from public.stock_movements where property_id=p) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
