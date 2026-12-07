-- Snapshot recipe quantities when the online order is recorded, then consume
-- the snapshotted stock atomically when kitchen preparation completes. Existing
-- purchases have no trustworthy recipe snapshot and are sent to explicit review.
alter table public.hotel_food_purchases
 add column inventory_status text not null default 'pending'
  check(inventory_status in ('pending','deducted','not_tracked','legacy_review')),
 add column inventory_tracked boolean not null default false,
 add column ingredient_snapshot jsonb not null default '[]'::jsonb
  check(pg_catalog.jsonb_typeof(ingredient_snapshot)='array');

update public.hotel_food_purchases p
 set inventory_tracked=m.tracks_ingredients,
     inventory_status=case when m.tracks_ingredients then 'legacy_review' else 'not_tracked' end
 from public.menu_items m
 where m.property_id=p.property_id and m.id=p.menu_item_id;

create unique index online_food_purchase_stock_line_once
 on public.stock_movements(property_id,stock_item_id,source_type,source_id)
 where source_type='online_food_purchase' and source_id is not null;

-- Recipe edits and order-time snapshots serialize through the parent menu row.
create function hotel_private.lock_recipe_menu_item() returns trigger
 language plpgsql security definer set search_path='' as $$
declare v_property uuid;v_menu uuid;
begin
 if tg_op='UPDATE' and (old.property_id is distinct from new.property_id or old.menu_item_id is distinct from new.menu_item_id) then
  raise exception 'Recipe ownership cannot be changed' using errcode='22023';
 end if;
 if tg_op='DELETE' then v_property:=old.property_id;v_menu:=old.menu_item_id;
 else v_property:=new.property_id;v_menu:=new.menu_item_id;end if;
 perform 1 from public.menu_items where property_id=v_property and id=v_menu for update;
 if not found then raise exception 'Menu item not found' using errcode='22023';end if;
 if tg_op='DELETE' then return old;end if;
 return new;
end $$;
revoke all on function hotel_private.lock_recipe_menu_item() from public,anon,authenticated,service_role;
create trigger lock_recipe_menu_item before insert or update or delete on public.recipe_ingredients
 for each row execute function hotel_private.lock_recipe_menu_item();

create function hotel_private.food_inventory_snapshot(p_property uuid,p_menu uuid,p_unit_minor bigint,p_require_price_match boolean)
returns table(tracked boolean,snapshot jsonb) language plpgsql security definer set search_path='' as $$
declare v_menu public.menu_items%rowtype;v_count integer;v_all_active boolean;v_snapshot jsonb;
begin
 select * into v_menu from public.menu_items where property_id=p_property and id=p_menu for update;
 if not found or not v_menu.active or (p_require_price_match and v_menu.price_minor<>p_unit_minor) then
  raise exception 'Food catalogue item changed' using errcode='40001';
 end if;
 if not v_menu.tracks_ingredients then return query select false,'[]'::jsonb;return;end if;
 select count(*),pg_catalog.bool_and(si.active),
   pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'stock_item_id',ri.stock_item_id,'quantity_per_serving',ri.quantity_per_serving,'unit',si.unit
   ) order by ri.stock_item_id)
  into v_count,v_all_active,v_snapshot
  from public.recipe_ingredients ri
  join public.stock_items si on si.property_id=ri.property_id and si.id=ri.stock_item_id
  where ri.property_id=p_property and ri.menu_item_id=p_menu;
 if v_count=0 then raise exception 'Recipe missing for a stock-tracked item' using errcode='22023';end if;
 if not coalesce(v_all_active,false) then raise exception 'Required stock item unavailable' using errcode='22023';end if;
 return query select true,v_snapshot;
end $$;
revoke all on function hotel_private.food_inventory_snapshot(uuid,uuid,bigint,boolean) from public,anon,authenticated,service_role;

create function hotel_private.capture_food_inventory_snapshot() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 select s.tracked,s.snapshot into new.inventory_tracked,new.ingredient_snapshot
  from hotel_private.food_inventory_snapshot(new.property_id,new.menu_item_id,new.unit_minor,true) s;
 return new;
end $$;
revoke all on function hotel_private.capture_food_inventory_snapshot() from public,anon,authenticated,service_role;
create trigger capture_food_inventory_snapshot before insert on public.hotel_food_purchases
 for each row execute function hotel_private.capture_food_inventory_snapshot();

create or replace function public.hotel_update_food_preparation(
 p_property uuid,p_reference text,p_status text
) returns text language plpgsql security definer set search_path='' as $$
declare
 v_order public.hotel_food_purchases%rowtype;
 v_charge public.paystack_verified_charges%rowtype;
 v_need record;
 v_balance numeric;
 v_source uuid;
 v_inventory_status text;
 v_actor uuid:=auth.uid();
begin
 if not public.has_staff_role(p_property,array['owner','manager','restaurant']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('preparing','ready') then
  raise exception 'Invalid preparation transition' using errcode='22023';
 end if;
 select * into v_order from public.hotel_food_purchases
  where property_id=p_property and reference=p_reference for update;
 if not found or v_order.paid_at is null then
  raise exception 'Order is not available for preparation' using errcode='22023';
 end if;
 select * into v_charge from public.paystack_verified_charges where reference=p_reference;
 if not found or v_charge.environment<>'live' or v_charge.currency<>'NGN'
  or v_charge.amount_minor<>v_order.amount_minor or v_charge.paid_at is distinct from v_order.paid_at
  or exists(select 1 from public.hotel_receipt_redemptions r where r.property_id=p_property and r.reference=p_reference)
  or exists(select 1 from public.audit_events a where a.property_id=p_property
    and a.action='payment.refund.dispatch_claimed' and a.details->>'reference'=p_reference) then
  raise exception 'Order is not available for preparation' using errcode='22023';
 end if;
 if v_order.preparation_status=p_status then return p_status;end if;
 if not ((v_order.preparation_status='received' and p_status='preparing') or
         (v_order.preparation_status='preparing' and p_status='ready')) then
  raise exception 'Invalid preparation transition' using errcode='22023';
 end if;

 if p_status='preparing' then
  update public.hotel_food_purchases set preparation_status='preparing',handoff_version=handoff_version+1
   where property_id=p_property and reference=p_reference;
 else
  if v_order.inventory_status='legacy_review' then
   raise exception 'Food order inventory requires manager review' using errcode='22023';
  end if;
  if v_order.inventory_tracked then
   if v_order.inventory_status<>'pending' or pg_catalog.jsonb_array_length(v_order.ingredient_snapshot)=0 then
    raise exception 'Food order inventory snapshot unavailable' using errcode='22023';
   end if;
   v_source:=pg_catalog.md5('hotel-os:online-food-purchase:v1:'||p_property::text||':'||p_reference)::uuid;
   for v_need in
    select (inventory_parts.part->>'stock_item_id')::uuid as stock_item_id,
      ((inventory_parts.part->>'quantity_per_serving')::numeric*v_order.quantity)::numeric(14,3) as consumed,
      inventory_parts.part->>'unit' as unit
     from pg_catalog.jsonb_array_elements(v_order.ingredient_snapshot) as inventory_parts(part)
     order by (inventory_parts.part->>'stock_item_id')::uuid
   loop
    if v_need.consumed is null or v_need.consumed<=0 then raise exception 'Invalid food inventory snapshot' using errcode='22023';end if;
    perform 1 from public.stock_items where property_id=p_property and id=v_need.stock_item_id
     and active and unit=v_need.unit for update;
    if not found then raise exception 'Required stock item unavailable' using errcode='22023';end if;
    select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements
     where property_id=p_property and stock_item_id=v_need.stock_item_id;
    if v_balance<v_need.consumed then raise exception 'Insufficient ingredient stock' using errcode='22023';end if;
    insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key,created_by)
     values(p_property,v_need.stock_item_id,-v_need.consumed,'sale','online_food_purchase',v_source,
      pg_catalog.md5('hotel-os:online-food-stock:v1:'||p_property::text||':'||p_reference||':'||v_need.stock_item_id::text)::uuid,v_actor);
   end loop;
   v_inventory_status:='deducted';
  else v_inventory_status:='not_tracked';
  end if;
  update public.hotel_food_purchases set preparation_status='ready',inventory_status=v_inventory_status,
    handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
   values(p_property,v_actor,'restaurant.online_purchase_inventory_resolved','food_purchase',
    pg_catalog.jsonb_build_object('reference',p_reference,'inventory_status',v_inventory_status));
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
  values(p_property,v_actor,'food.preparation_updated','food_purchase',
   pg_catalog.jsonb_build_object('reference',p_reference,'status',p_status));
 return p_status;
end $$;
revoke all on function public.hotel_update_food_preparation(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_food_preparation(uuid,text,text) to authenticated;

-- A manager explicitly reconciles pre-migration paid orders with the current
-- recipe before the kitchen can finalize a new stock deduction.
create function public.hotel_review_food_inventory(p_property uuid,p_reference text,p_version integer,p_confirmed boolean)
returns text language plpgsql security definer set search_path='' as $$
declare v_order public.hotel_food_purchases%rowtype;v_charge public.paystack_verified_charges%rowtype;
 v_tracked boolean;v_snapshot jsonb;v_status text;v_actor uuid:=auth.uid();
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_confirmed is distinct from true or p_version is null or p_version<1 or p_version>=2147483647 then
  raise exception 'Explicit manager confirmation is required' using errcode='22023';
 end if;
 select * into v_order from public.hotel_food_purchases where property_id=p_property and reference=p_reference for update;
 if not found or v_order.paid_at is null or v_order.inventory_status<>'legacy_review'
  or v_order.preparation_status='ready' or v_order.handoff_status<>'waiting' then
  raise exception 'Food inventory review is unavailable' using errcode='22023';
 end if;
 if v_order.handoff_version<>p_version then raise exception 'Food order changed. Refresh before saving.' using errcode='40001';end if;
 select * into v_charge from public.paystack_verified_charges where reference=p_reference;
 if not found or v_charge.environment<>'live' or v_charge.currency<>'NGN'
  or v_charge.amount_minor<>v_order.amount_minor or v_charge.paid_at is distinct from v_order.paid_at
  or exists(select 1 from public.hotel_receipt_redemptions r where r.property_id=p_property and r.reference=p_reference)
  or exists(select 1 from public.audit_events a where a.property_id=p_property
    and a.action='payment.refund.dispatch_claimed' and a.details->>'reference'=p_reference) then
  raise exception 'Order is not available for inventory review' using errcode='22023';
 end if;
 select tracked,snapshot into v_tracked,v_snapshot
  from hotel_private.food_inventory_snapshot(p_property,v_order.menu_item_id,v_order.unit_minor,false);
 v_status:=case when v_tracked then 'pending' else 'not_tracked' end;
 update public.hotel_food_purchases set inventory_tracked=v_tracked,ingredient_snapshot=v_snapshot,
   inventory_status=v_status,handoff_version=handoff_version+1
  where property_id=p_property and reference=p_reference;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
  values(p_property,v_actor,'restaurant.online_purchase_inventory_reviewed','food_purchase',
   pg_catalog.jsonb_build_object('reference',p_reference,'inventory_status',v_status));
 return v_status;
end $$;
revoke all on function public.hotel_review_food_inventory(uuid,text,integer,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_review_food_inventory(uuid,text,integer,boolean) to authenticated;
