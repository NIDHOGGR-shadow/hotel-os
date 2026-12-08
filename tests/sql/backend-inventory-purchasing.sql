-- Managed PostgreSQL: inventory, cycle count, purchasing and receipt boundaries.
do $qa$
declare
 p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid(); mgr uuid:=gen_random_uuid(); clerk uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
 item uuid; supplier uuid:=gen_random_uuid(); po uuid:=gen_random_uuid(); po2 uuid:=gen_random_uuid();
 move_key uuid:=gen_random_uuid(); receipt_key uuid:=gen_random_uuid(); count_key uuid:=gen_random_uuid(); count2_key uuid:=gen_random_uuid();
 move_id uuid; receipt_id uuid; count_id uuid; count2_id uuid; payload jsonb; v integer;
begin
 if has_function_privilege('anon','public.record_stock_adjustment(uuid,uuid,numeric,text,uuid)','EXECUTE')
 or has_function_privilege('anon','public.close_hotel_purchase_order(uuid,uuid,text,integer)','EXECUTE') then raise exception 'Unexpected inventory grants';end if;
 begin
 insert into public.properties(id,name) values(p,'QA Inventory'),(p2,'QA Foreign inventory');
 insert into auth.users(id,email) select i,'qa-'||i::text||'@example.invalid' from unnest(array[owner_id,mgr,clerk,outsider]) i;
 insert into public.staff_memberships(property_id,user_id,role) values(p,owner_id,'owner'),(p,mgr,'manager'),(p,clerk,'inventory'),(p2,outsider,'owner');
 insert into public.property_features(property_id,feature) values(p,'inventory'),(p2,'inventory');
 perform set_config('request.jwt.claim.sub',clerk::text,true);
 execute 'set local role authenticated';
 item:=public.create_hotel_stock_item(p,'QA-SKU','QA flour','kg',2);
 if public.create_hotel_stock_item(p,'QA-SKU','QA flour','kg',2) is distinct from item then raise exception 'SKU replay mismatch';end if;
 begin perform public.create_hotel_stock_item(p,'QA-SKU','Different','kg',2);raise exception 'Conflicting SKU accepted';exception when unique_violation then null;end;
 move_id:=public.record_stock_adjustment(p,item,10,'receipt',move_key);
 if public.record_stock_adjustment(p,item,10,'receipt',move_key) is distinct from move_id then raise exception 'Receipt replay mismatch';end if;
 begin perform public.record_stock_adjustment(p,item,11,'receipt',move_key);raise exception 'Conflicting movement accepted';exception when unique_violation then null;end;
 begin perform public.record_stock_adjustment(p,item,1,'waste',gen_random_uuid());raise exception 'Positive waste accepted';exception when invalid_parameter_value then null;end;
 begin perform public.record_stock_adjustment(p,item,-1,'receipt',gen_random_uuid());raise exception 'Negative receipt accepted';exception when invalid_parameter_value then null;end;
 begin perform public.record_stock_adjustment(p,item,-11,'waste',gen_random_uuid());raise exception 'Negative balance accepted';exception when invalid_parameter_value then null;end;
 begin perform public.record_stock_adjustment(p,item,1,'adjustment',gen_random_uuid());raise exception 'Clerk adjustment accepted';exception when insufficient_privilege then null;end;
 count_id:=public.hotel_submit_stock_count(p,item,8,'QA initial count',count_key);
 execute 'reset role';
 insert into public.suppliers(id,property_id,name) values(supplier,p,'QA supplier');
 insert into public.purchase_orders(id,property_id,supplier_id,status) values(po,p,supplier,'submitted'),(po2,p,supplier,'pending_approval');
 insert into public.purchase_order_lines(property_id,purchase_order_id,stock_item_id,quantity,unit_cost_minor) values(p,po,item,5,1000),(p,po2,item,2,1000);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 execute 'set local role authenticated';
 if public.hotel_decide_stock_count(p,count_id,true,'Independent verified count',1)<>'approved' then raise exception 'Count approval failed';end if;
 if public.hotel_decide_stock_count(p,count_id,true,'Independent verified count',1)<>'approved' then raise exception 'Count replay failed';end if;
 begin perform public.hotel_decide_stock_count(p,count_id,false,'Conflicting decision text',1);raise exception 'Conflicting decision accepted';exception when unique_violation then null;end;
 count2_id:=public.hotel_submit_stock_count(p,item,7,'QA second count',count2_key);
 begin perform public.hotel_decide_stock_count(p,count2_id,true,'Self approval not allowed',1);raise exception 'Self review accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',clerk::text,true);
 payload:=jsonb_build_array(jsonb_build_object('stock_item_id',item,'quantity',3));
 receipt_id:=public.receive_hotel_purchase_order(p,po,payload,receipt_key);
 if receipt_id is null or public.receive_hotel_purchase_order(p,po,payload,receipt_key) is distinct from receipt_id then raise exception 'Purchase receipt replay failed';end if;
 begin perform public.receive_hotel_purchase_order(p,po,jsonb_build_array(jsonb_build_object('stock_item_id',item,'quantity',1)),receipt_key);raise exception 'Conflicting receipt accepted';exception when unique_violation then null;end;
 begin perform public.receive_hotel_purchase_order(p,po,jsonb_build_array(jsonb_build_object('stock_item_id',item,'quantity',3)),gen_random_uuid());raise exception 'Over-receipt accepted';exception when invalid_parameter_value then null;end;
 begin perform public.close_hotel_purchase_order(p,po,'QA cancel remaining quantity',2);raise exception 'Clerk closure accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 if public.hotel_decide_stock_count(p,count2_id,true,'Stock changed after count',1)<>'stale' then raise exception 'Stale cycle count approved';end if;
 begin perform public.close_hotel_purchase_order(p,po,'QA cancel remaining quantity',1);raise exception 'Stale purchase version accepted';exception when serialization_failure then null;end;
 if public.close_hotel_purchase_order(p,po,'QA cancel remaining quantity',2)<>'closed_short' then raise exception 'Partial order not closed';end if;
 if public.close_hotel_purchase_order(p,po,'QA cancel remaining quantity',2)<>'closed_short' then raise exception 'Closure replay failed';end if;
 if public.close_hotel_purchase_order(p,po2,'QA reject unapproved order',1)<>'rejected' then raise exception 'Pending order not rejected';end if;
 begin perform public.receive_hotel_purchase_order(p,po,payload,gen_random_uuid());raise exception 'Closed order accepted a delivery';exception when invalid_parameter_value then null;end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin perform public.record_stock_adjustment(p,item,1,'receipt',gen_random_uuid());raise exception 'Cross-property stock mutation accepted';exception when insufficient_privilege then null;end;
 execute 'reset role';
 if (select sum(quantity_delta) from public.stock_movements where property_id=p and stock_item_id=item)<>11 then raise exception 'Stock balance mismatch';end if;
 if (select count(*) from public.purchase_order_receipts where property_id=p and purchase_order_id=po)<>1 or (select received_quantity from public.purchase_order_lines where property_id=p and purchase_order_id=po and stock_item_id=item)<>3 then raise exception 'Delivery history mismatch';end if;
 if not exists(select 1 from public.purchase_orders where id=po and status='closed_short' and version=3 and closed_by=mgr) or not exists(select 1 from public.purchase_orders where id=po2 and status='rejected' and version=2) then raise exception 'Closure state mismatch';end if;
 if (select count(*) from public.audit_events where property_id=p and action='inventory.purchase_order_closed')<>2 then raise exception 'Closure audit mismatch';end if;
 raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from public.stock_movements where property_id=p) or exists(select 1 from public.purchase_order_receipts where property_id=p) then raise exception 'Inventory fixture cleanup failed';end if;
end $qa$;
