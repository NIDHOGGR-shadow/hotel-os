-- Inventory purchasing and receipts are internal records only. No supplier
-- message or payment is initiated by these functions.
alter table public.purchase_orders
 add column request_key uuid,
 add column created_by uuid references auth.users(id),
 add column request_payload jsonb;
alter table public.purchase_orders drop constraint if exists purchase_orders_status_check;
alter table public.purchase_orders add constraint purchase_orders_status_check
 check(status in ('draft','pending_approval','submitted','part_received','received','cancelled'));
create unique index purchase_orders_request_key
 on public.purchase_orders(property_id,request_key) where request_key is not null;
alter table public.suppliers add column request_key uuid,add column created_by uuid references auth.users(id),add column request_payload jsonb;
create unique index suppliers_request_key on public.suppliers(property_id,request_key) where request_key is not null;
alter table public.purchase_order_lines
 add column received_quantity numeric(14,3) not null default 0
 check(received_quantity>=0 and received_quantity<=quantity);

create table public.purchase_order_receipts (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id),
 purchase_order_id uuid not null,
 request_key uuid not null,
 created_by uuid not null references auth.users(id),
 request_payload jsonb not null,
 created_at timestamptz not null default now(),
 unique(property_id,id), unique(property_id,request_key),
 foreign key(property_id,purchase_order_id) references public.purchase_orders(property_id,id)
);
create table public.purchase_order_receipt_lines (
 property_id uuid not null references public.properties(id),
 receipt_id uuid not null,
 purchase_order_id uuid not null,
 stock_item_id uuid not null,
 quantity numeric(14,3) not null check(quantity>0),
 unit_cost_minor bigint not null check(unit_cost_minor>=0),
 primary key(property_id,receipt_id,stock_item_id),
 foreign key(property_id,receipt_id) references public.purchase_order_receipts(property_id,id),
 foreign key(property_id,purchase_order_id,stock_item_id) references public.purchase_order_lines(property_id,purchase_order_id,stock_item_id)
);
alter table public.purchase_order_receipts enable row level security;
alter table public.purchase_order_receipt_lines enable row level security;
revoke all on public.purchase_order_receipts,public.purchase_order_receipt_lines from public,anon,authenticated;
grant select on public.purchase_order_receipts,public.purchase_order_receipt_lines to authenticated;
create policy inventory_read_purchase_receipts on public.purchase_order_receipts for select to authenticated
 using (public.has_staff_role(property_id,array['owner','manager','inventory']));
create policy inventory_read_purchase_receipt_lines on public.purchase_order_receipt_lines for select to authenticated
 using (public.has_staff_role(property_id,array['owner','manager','inventory']));

create or replace function public.create_hotel_supplier(p_property uuid,p_name text,p_contact text,p_request_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_existing public.suppliers%rowtype;v_id uuid;v_payload jsonb;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_request_key is null or length(trim(coalesce(p_name,''))) not between 2 and 140 or length(coalesce(p_contact,''))>240 then
  raise exception 'Invalid supplier details' using errcode='22023';
 end if;
 v_payload:=jsonb_build_object('name',trim(p_name),'contact',nullif(trim(coalesce(p_contact,'')),''));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:supplier:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.suppliers where property_id=p_property and request_key=p_request_key for update;
 if found then
  if v_existing.created_by is distinct from v_actor or v_existing.request_payload is distinct from v_payload then raise exception 'Conflicting supplier request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 insert into public.suppliers(property_id,name,contact,request_key,created_by,request_payload)
 values(p_property,trim(p_name),nullif(trim(coalesce(p_contact,'')),''),p_request_key,v_actor,v_payload) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id)
 values(p_property,auth.uid(),'inventory.supplier_created','supplier',v_id);
 return v_id;
end;
$$;
revoke all on function public.create_hotel_supplier(uuid,text,text,uuid) from public,anon;
grant execute on function public.create_hotel_supplier(uuid,text,text,uuid) to authenticated;

create or replace function public.create_hotel_purchase_order(p_property uuid,p_supplier uuid,p_lines jsonb,p_request_key uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid();v_existing public.purchase_orders%rowtype;v_id uuid;v_line jsonb;v_item uuid;v_quantity numeric;v_cost bigint;v_payload jsonb;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_supplier is null or p_request_key is null or p_lines is null or jsonb_typeof(p_lines)<>'array' then
  raise exception 'Invalid purchase order' using errcode='22023';
 end if;
 if jsonb_array_length(p_lines)<1 or jsonb_array_length(p_lines)>50 then raise exception 'Invalid purchase order' using errcode='22023';end if;
 if not exists(select 1 from public.suppliers where property_id=p_property and id=p_supplier) then raise exception 'Supplier not found' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x where case when jsonb_typeof(x.value)<>'object' then true else
   x.value - array['stock_item_id','quantity','unit_cost_minor']<>'{}'::jsonb or not (x.value ?& array['stock_item_id','quantity','unit_cost_minor']) or
   coalesce(x.value->>'stock_item_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' or
   jsonb_typeof(x.value->'quantity')<>'number' or jsonb_typeof(x.value->'unit_cost_minor')<>'number' end) then
  raise exception 'Invalid purchase order line' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x where (x.value->>'quantity')::numeric<=0 or (x.value->>'quantity')::numeric>100000000 or
   (x.value->>'quantity')::numeric<>round((x.value->>'quantity')::numeric,3) or (x.value->>'unit_cost_minor')::numeric<0 or
   (x.value->>'unit_cost_minor')::numeric>9000000000000000 or (x.value->>'unit_cost_minor')::numeric<>trunc((x.value->>'unit_cost_minor')::numeric)) then
  raise exception 'Invalid purchase order quantity or cost' using errcode='22023';
 end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x group by x.value->>'stock_item_id' having count(*)>1) then raise exception 'Duplicate stock item line' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x where (x.value->>'quantity')::numeric<=0 or (x.value->>'quantity')::numeric>100000000 or
   (x.value->>'unit_cost_minor')::numeric>9000000000000000) then raise exception 'Invalid purchase order quantity or cost' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x left join public.stock_items i on i.property_id=p_property and i.id=(x.value->>'stock_item_id')::uuid and i.active where i.id is null) then
  raise exception 'Stock item not found' using errcode='22023';
 end if;
 v_payload:=jsonb_build_object('supplier_id',p_supplier,'lines',p_lines);
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:purchase-order:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.purchase_orders where property_id=p_property and request_key=p_request_key for update;
 if found then
  if v_existing.created_by is distinct from v_actor or v_existing.supplier_id is distinct from p_supplier or v_existing.request_payload is distinct from v_payload then raise exception 'Conflicting purchase order request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 insert into public.purchase_orders(property_id,supplier_id,status,request_key,created_by,request_payload)
 values(p_property,p_supplier,'draft',p_request_key,v_actor,v_payload) returning id into v_id;
 for v_line in select value from jsonb_array_elements(p_lines) loop
  v_item:=(v_line->>'stock_item_id')::uuid;v_quantity:=(v_line->>'quantity')::numeric;v_cost:=(v_line->>'unit_cost_minor')::bigint;
  insert into public.purchase_order_lines(property_id,purchase_order_id,stock_item_id,quantity,unit_cost_minor)
  values(p_property,v_id,v_item,v_quantity,v_cost);
 end loop;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'inventory.purchase_order_created','purchase_order',v_id,jsonb_build_object('supplier_id',p_supplier,'line_count',jsonb_array_length(p_lines)));
 return v_id;
end;
$$;
revoke all on function public.create_hotel_purchase_order(uuid,uuid,jsonb,uuid) from public,anon;
grant execute on function public.create_hotel_purchase_order(uuid,uuid,jsonb,uuid) to authenticated;

create or replace function public.submit_hotel_purchase_order(p_property uuid,p_order uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 if not public.has_staff_role(p_property,array['inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 select status into v_status from public.purchase_orders where property_id=p_property and id=p_order for update;
 if not found then raise exception 'Purchase order not found' using errcode='22023';end if;
 if v_status='pending_approval' then return;end if;
 if v_status<>'draft' or not exists(select 1 from public.purchase_order_lines where property_id=p_property and purchase_order_id=p_order) then raise exception 'Purchase order cannot be submitted' using errcode='22023';end if;
 update public.purchase_orders set status='pending_approval' where property_id=p_property and id=p_order;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id) values(p_property,auth.uid(),'inventory.purchase_order_approval_requested','purchase_order',p_order);
end;
$$;
revoke all on function public.submit_hotel_purchase_order(uuid,uuid) from public,anon;
grant execute on function public.submit_hotel_purchase_order(uuid,uuid) to authenticated;

create or replace function public.approve_hotel_purchase_order(p_property uuid,p_order uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 select status into v_status from public.purchase_orders where property_id=p_property and id=p_order for update;
 if not found then raise exception 'Purchase order not found' using errcode='22023';end if;
 if v_status='submitted' then return;end if;
 if v_status<>'pending_approval' then raise exception 'Purchase order is not awaiting manager approval' using errcode='22023';end if;
 update public.purchase_orders set status='submitted' where property_id=p_property and id=p_order;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id)
 values(p_property,auth.uid(),'inventory.purchase_order_approved','purchase_order',p_order);
end;
$$;
revoke all on function public.approve_hotel_purchase_order(uuid,uuid) from public,anon;
grant execute on function public.approve_hotel_purchase_order(uuid,uuid) to authenticated;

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
 for v_line in select value from jsonb_array_elements(p_lines) loop
  v_item:=(v_line->>'stock_item_id')::uuid;v_quantity:=(v_line->>'quantity')::numeric;
  select quantity-received_quantity into v_remaining from public.purchase_order_lines where property_id=p_property and purchase_order_id=p_order and stock_item_id=v_item for update;
  if not found or v_quantity>v_remaining then raise exception 'Delivery exceeds outstanding quantity' using errcode='22023';end if;
 end loop;
 insert into public.purchase_order_receipts(property_id,purchase_order_id,request_key,created_by,request_payload)
 values(p_property,p_order,p_request_key,v_actor,v_payload) returning id into v_receipt;
 for v_line in select value from jsonb_array_elements(p_lines) loop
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
revoke all on function public.receive_hotel_purchase_order(uuid,uuid,jsonb,uuid) from public,anon;
grant execute on function public.receive_hotel_purchase_order(uuid,uuid,jsonb,uuid) to authenticated;

create or replace function public.cancel_draft_hotel_purchase_order(p_property uuid,p_order uuid,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
declare v_status text;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then raise exception 'Inventory disabled' using errcode='22023';end if;
 if length(trim(coalesce(p_reason,''))) not between 10 and 1000 then raise exception 'Provide a cancellation reason' using errcode='22023';end if;
 select status into v_status from public.purchase_orders where property_id=p_property and id=p_order for update;
 if not found then raise exception 'Purchase order not found' using errcode='22023';end if;
 if v_status<>'draft' then raise exception 'Only an unsent draft order may be cancelled here' using errcode='22023';end if;
 update public.purchase_orders set status='cancelled' where property_id=p_property and id=p_order;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'inventory.purchase_order_cancelled','purchase_order',p_order,jsonb_build_object('reason',trim(p_reason)));
end;
$$;
revoke all on function public.cancel_draft_hotel_purchase_order(uuid,uuid,text) from public,anon;
grant execute on function public.cancel_draft_hotel_purchase_order(uuid,uuid,text) to authenticated;
