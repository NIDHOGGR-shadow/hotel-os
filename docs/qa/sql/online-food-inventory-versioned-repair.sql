-- QA integration proposal. Requires both original immutable migrations:
-- 20261206153000_food_service_workflow.sql and
-- 20261207153000_online_food_inventory_settlement.sql.
-- Register as a new forward migration through the approved migration workflow.
-- Preserve version, assignee, exception, payment and handoff guards while posting stock.
create or replace function public.hotel_update_food_preparation(p_property uuid,p_reference text,p_status text,p_note text,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype; actor uuid:=auth.uid(); note text:=pg_catalog.btrim(p_note);
 v_need record; v_balance numeric; v_source uuid; v_inventory_status text;
begin
 if p_status is null or p_status not in ('preparing','ready','exception') or note is null or length(note)>1000 or (p_status='exception' and length(note)<10) then raise exception 'Invalid preparation transition' using errcode='22023';end if;
 o:=hotel_private.lock_food_service(p_property,p_reference,actor);
 perform hotel_private.check_food_service_version(o,actor,p_version);
 if o.handoff_status<>'waiting' then raise exception 'Order is not available for preparation' using errcode='22023';end if;
 if not ((o.preparation_status in ('received','exception') and p_status='preparing') or (o.preparation_status='preparing' and p_status='ready') or (o.preparation_status in ('received','preparing') and p_status='exception')) then raise exception 'Invalid preparation transition' using errcode='22023';end if;
 if p_status='ready' then
  if o.inventory_status='legacy_review' then
   raise exception 'Food order inventory requires manager review' using errcode='22023';
  end if;
  if o.inventory_tracked then
   if o.inventory_status<>'pending' or pg_catalog.jsonb_array_length(o.ingredient_snapshot)=0 then
    raise exception 'Food order inventory snapshot unavailable' using errcode='22023';
   end if;
   v_source:=pg_catalog.md5('hotel-os:online-food-purchase:v1:'||p_property::text||':'||p_reference)::uuid;
   for v_need in
    select (inventory_parts.part->>'stock_item_id')::uuid as stock_item_id,
      ((inventory_parts.part->>'quantity_per_serving')::numeric*o.quantity)::numeric(14,3) as consumed,
      inventory_parts.part->>'unit' as unit
     from pg_catalog.jsonb_array_elements(o.ingredient_snapshot) as inventory_parts(part)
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
      pg_catalog.md5('hotel-os:online-food-stock:v1:'||p_property::text||':'||p_reference||':'||v_need.stock_item_id::text)::uuid,actor);
   end loop;
   v_inventory_status:='deducted';
  else v_inventory_status:='not_tracked';
  end if;
  update public.hotel_food_purchases set preparation_status='ready',preparation_issue_note=null,inventory_status=v_inventory_status,handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
   values(p_property,actor,'restaurant.online_purchase_inventory_resolved','food_purchase',pg_catalog.jsonb_build_object('reference',p_reference,'inventory_status',v_inventory_status));
 else
 update public.hotel_food_purchases set preparation_status=p_status,preparation_issue_note=case when p_status='exception' then note else null end,handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details) values(p_property,actor,'food.preparation_updated','food_purchase',pg_catalog.jsonb_build_object('reference',p_reference,'status',p_status,'note',case when p_status='exception' then note else '' end));
 return p_status;
end $$;
revoke all on function public.hotel_update_food_preparation(uuid,text,text) from public,anon,authenticated,service_role;
revoke all on function public.hotel_update_food_preparation(uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_food_preparation(uuid,text,text,text,integer) to authenticated;
