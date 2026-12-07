-- Task 3: reject an unapproved order or close the undelivered balance. Never erase receipts.
alter table public.purchase_orders add column closure_reason text,add column closed_by uuid references auth.users(id),add column closed_at timestamptz,add column version integer not null default 1 check(version>0);
create function hotel_private.bump_purchase_order_version() returns trigger language plpgsql set search_path='' as $$
begin new.version:=old.version+1;return new;end $$;
revoke all on function hotel_private.bump_purchase_order_version() from public,anon,authenticated,service_role;
create trigger purchase_order_version before update on public.purchase_orders for each row execute function hotel_private.bump_purchase_order_version();
alter table public.purchase_orders drop constraint purchase_orders_status_check;
alter table public.purchase_orders add constraint purchase_orders_status_check check(status in ('draft','pending_approval','submitted','part_received','received','cancelled','rejected','closed_short'));
alter table public.purchase_orders add constraint purchase_order_closure_details check(status not in ('rejected','closed_short') or (closure_reason is not null and length(btrim(closure_reason)) between 10 and 1000 and closed_by is not null and closed_at is not null));
create function public.close_hotel_purchase_order(p_property uuid,p_order uuid,p_reason text,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare v_order public.purchase_orders%rowtype;v_reason text:=btrim(p_reason);v_status text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_version is null or p_version<1 or p_version>=2147483647 or v_reason is null or length(v_reason) not between 10 and 1000 then raise exception 'Provide a cancellation reason' using errcode='22023';end if;
 select * into v_order from public.purchase_orders where property_id=p_property and id=p_order for update;
 if not found then raise exception 'Purchase order not found' using errcode='22023';end if;
 if v_order.status in ('rejected','closed_short') then
  if v_order.closure_reason is distinct from v_reason or v_order.closed_by is distinct from auth.uid() or v_order.version<>p_version+1 then raise exception 'Conflicting purchase closure reason' using errcode='23505';end if;
  return v_order.status;
 end if;
 if v_order.version<>p_version then raise exception 'Purchase order changed. Refresh before closing.' using errcode='40001';end if;
 if v_order.status not in ('pending_approval','submitted','part_received') then raise exception 'Purchase order cannot be closed' using errcode='22023';end if;
 v_status:=case when v_order.status='pending_approval' then 'rejected' else 'closed_short' end;
 update public.purchase_orders set status=v_status,closure_reason=v_reason,closed_by=auth.uid(),closed_at=clock_timestamp() where property_id=p_property and id=p_order;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'inventory.purchase_order_closed','purchase_order',p_order,jsonb_build_object('previous_status',v_order.status,'status',v_status,'reason',v_reason));
 return v_status;
end $$;
revoke all on function public.close_hotel_purchase_order(uuid,uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.close_hotel_purchase_order(uuid,uuid,text,integer) to authenticated;

-- Prevent reversed movement signs and require independent cycle count review.
create or replace function public.record_stock_adjustment(
 p_property uuid,p_item uuid,p_delta numeric,p_reason text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_existing public.stock_movements%rowtype;v_id uuid;v_balance numeric;v_actor uuid:=auth.uid();
begin
 if p_reason='adjustment' then
  if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 elsif not public.has_staff_role(p_property,array['owner','manager','inventory']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then
  raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_property is null or p_item is null or p_request_key is null or p_delta is null or p_delta=0
    or abs(p_delta)>100000000 or p_delta<>round(p_delta,3)
    or p_reason is null or p_reason not in ('receipt','waste','adjustment','return') then
  raise exception 'Invalid movement' using errcode='22023';end if;
 if (p_reason='waste' and p_delta>=0) or (p_reason in ('receipt','return') and p_delta<=0) then
  raise exception 'Movement quantity has the wrong sign' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:stock-movement:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.stock_movements where property_id=p_property and request_key=p_request_key;
 if found then
  if v_existing.stock_item_id is distinct from p_item or v_existing.quantity_delta is distinct from p_delta
    or v_existing.reason is distinct from p_reason or v_existing.created_by is distinct from v_actor then
   raise exception 'Conflicting stock movement request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 perform 1 from public.stock_items where property_id=p_property and id=p_item and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements where property_id=p_property and stock_item_id=p_item;
 if v_balance+p_delta<0 then raise exception 'Insufficient stock' using errcode='22023';end if;
 insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,request_key,created_by)
 values(p_property,p_item,p_delta,p_reason,p_request_key,v_actor) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'stock.movement_recorded','stock_item',p_item,jsonb_build_object('delta',p_delta,'reason',p_reason,'movement_id',v_id));
 return v_id;
end $$;
revoke all on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) to authenticated;

create or replace function public.hotel_decide_stock_count(
 p_property uuid,p_count uuid,p_approve boolean,p_note text,p_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_count public.stock_counts%rowtype;v_balance numeric;v_status text;v_decision text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_property is null or p_count is null or p_approve is null or p_version is null or p_version<1
    or p_note is null or length(btrim(p_note)) not between 10 and 1000 then
  raise exception 'Invalid stock count decision' using errcode='22023';end if;
 select * into v_count from public.stock_counts where property_id=p_property and id=p_count for update;
 if not found then raise exception 'Stock count not found' using errcode='22023';end if;
 v_decision:=case when p_approve then 'approve' else 'reject' end;
 if v_count.status<>'pending' then
  if v_count.decision=v_decision and v_count.decision_note=btrim(p_note) then return v_count.status;end if;
  raise exception 'Stock count decision already recorded' using errcode='23505';end if;
 if v_count.counted_by=auth.uid() then raise exception 'A different manager must review this count' using errcode='42501';end if;
 if v_count.version<>p_version then raise exception 'Stock count changed; refresh before reviewing' using errcode='40001';end if;
 perform 1 from public.stock_items where property_id=p_property and id=v_count.stock_item_id and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 v_status:=case when p_approve then 'approved' else 'rejected' end;
 if p_approve then
  select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements
   where property_id=p_property and stock_item_id=v_count.stock_item_id;
  if v_balance<>v_count.expected_quantity then
   v_status:='stale';
  elsif v_count.variance<>0 then
   perform public.record_stock_adjustment(p_property,v_count.stock_item_id,v_count.variance,'adjustment',p_count);
  end if;
 end if;
 update public.stock_counts set status=v_status,decision=v_decision,decision_note=btrim(p_note),
  decided_by=auth.uid(),decided_at=clock_timestamp(),version=version+1
  where property_id=p_property and id=p_count;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'stock.count_decided','stock_item',v_count.stock_item_id,
  jsonb_build_object('count_id',p_count,'decision',v_decision,'status',v_status,'expected',v_count.expected_quantity,'counted',v_count.counted_quantity,'variance',v_count.variance));
 return v_status;
end $$;
revoke all on function public.hotel_decide_stock_count(uuid,uuid,boolean,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_stock_count(uuid,uuid,boolean,text,integer) to authenticated;


-- Lock stock items in canonical order before receiving any line.
create or replace function public.receive_hotel_purchase_order(p_property uuid,p_order uuid,p_lines jsonb,p_request_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_existing public.purchase_order_receipts%rowtype;v_status text;v_receipt uuid;v_line jsonb;v_item uuid;v_quantity numeric;v_cost bigint;v_payload jsonb;v_remaining numeric;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_order is null or p_request_key is null or p_lines is null or jsonb_typeof(p_lines)<>'array' then raise exception 'Invalid delivery receipt' using errcode='22023';end if;
 if jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>50 then raise exception 'Invalid delivery receipt' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x where case when jsonb_typeof(x.value)<>'object' then true else
  x.value-array['stock_item_id','quantity']<>'{}'::jsonb or not (x.value ?& array['stock_item_id','quantity']) or
  coalesce(x.value->>'stock_item_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or jsonb_typeof(x.value->'quantity')<>'number' end) then
  raise exception 'Invalid delivery receipt line' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x where (x.value->>'quantity')::numeric<=0 or (x.value->>'quantity')::numeric>100000000 or (x.value->>'quantity')::numeric<>round((x.value->>'quantity')::numeric,3)) then
  raise exception 'Invalid delivery receipt line' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x group by x.value->>'stock_item_id' having count(*)>1) then raise exception 'Duplicate delivery line' using errcode='22023';end if;
 v_payload:=jsonb_build_object('purchase_order_id',p_order,'lines',p_lines);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:purchase-receipt:'||p_property::text||':'||p_request_key::text,0));
 select status into v_status from public.purchase_orders where property_id=p_property and id=p_order for update;
 if not found then raise exception 'Purchase order not found' using errcode='22023';end if;
 select * into v_existing from public.purchase_order_receipts where property_id=p_property and request_key=p_request_key for update;
 if found then
  if v_existing.created_by is distinct from v_actor or v_existing.purchase_order_id is distinct from p_order or v_existing.request_payload is distinct from v_payload then raise exception 'Conflicting delivery receipt request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 if v_status not in ('submitted','part_received') then raise exception 'Purchase order is not receiving deliveries' using errcode='22023';end if;
 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'stock_item_id')::uuid loop
  v_item:=(v_line->>'stock_item_id')::uuid;v_quantity:=(v_line->>'quantity')::numeric;
  select quantity-received_quantity into v_remaining from public.purchase_order_lines where property_id=p_property and purchase_order_id=p_order and stock_item_id=v_item for update;
  if not found or v_quantity>v_remaining then raise exception 'Delivery exceeds outstanding quantity' using errcode='22023';end if;
  perform 1 from public.stock_items where property_id=p_property and id=v_item and active for update;
  if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 end loop;
 insert into public.purchase_order_receipts(property_id,purchase_order_id,request_key,created_by,request_payload)
 values(p_property,p_order,p_request_key,v_actor,v_payload) returning id into v_receipt;
 for v_line in select value from jsonb_array_elements(p_lines) order by (value->>'stock_item_id')::uuid loop
  v_item:=(v_line->>'stock_item_id')::uuid;v_quantity:=(v_line->>'quantity')::numeric;
  update public.purchase_order_lines set received_quantity=received_quantity+v_quantity where property_id=p_property and purchase_order_id=p_order and stock_item_id=v_item returning unit_cost_minor into v_cost;
  insert into public.purchase_order_receipt_lines(property_id,receipt_id,purchase_order_id,stock_item_id,quantity,unit_cost_minor)
  values(p_property,v_receipt,p_order,v_item,v_quantity,v_cost);
  insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key,created_by)
  values(p_property,v_item,v_quantity,'receipt','purchase_order_receipt',v_receipt,md5(v_receipt::text||':'||v_item::text)::uuid,v_actor);
 end loop;
 if not exists(select 1 from public.purchase_order_lines where property_id=p_property and purchase_order_id=p_order and received_quantity<quantity) then
  update public.purchase_orders set status='received' where property_id=p_property and id=p_order;
 else update public.purchase_orders set status='part_received' where property_id=p_property and id=p_order;end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'inventory.purchase_order_received','purchase_order',p_order,jsonb_build_object('receipt_id',v_receipt,'line_count',jsonb_array_length(p_lines)));
 return v_receipt;
end;
$$;
revoke all on function public.receive_hotel_purchase_order(uuid,uuid,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.receive_hotel_purchase_order(uuid,uuid,jsonb,uuid) to authenticated;


-- SKU replay is idempotent for the same active item and exact attributes.
create or replace function public.create_hotel_stock_item(p_property uuid,p_sku text,p_name text,p_unit text,p_reorder_level numeric) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_id uuid;v_existing public.stock_items%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if length(trim(coalesce(p_sku,''))) not between 1 and 120 or length(trim(coalesce(p_name,''))) not between 2 and 140 or p_unit is null or p_unit not in ('piece','kg','g','l','ml','pack')
 or p_reorder_level is null or p_reorder_level<0 or p_reorder_level>100000000 or p_reorder_level<>round(p_reorder_level,3) then raise exception 'Invalid stock item' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:stock-item:'||p_property::text||':'||trim(p_sku),0));
 select * into v_existing from public.stock_items where property_id=p_property and sku=trim(p_sku) for update;
 if found then
  if v_existing.name is distinct from trim(p_name) or v_existing.unit is distinct from p_unit or v_existing.reorder_level is distinct from p_reorder_level or not v_existing.active then raise exception 'Conflicting stock SKU' using errcode='23505';end if;
  return v_existing.id;
 end if;
 insert into public.stock_items(property_id,sku,name,unit,reorder_level) values(p_property,trim(p_sku),trim(p_name),p_unit,p_reorder_level) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id) values(p_property,auth.uid(),'stock.item_created','stock_item',v_id);
 return v_id;
end;
$$;
revoke all on function public.create_hotel_stock_item(uuid,text,text,text,numeric) from public,anon,authenticated,service_role;
grant execute on function public.create_hotel_stock_item(uuid,text,text,text,numeric) to authenticated;
