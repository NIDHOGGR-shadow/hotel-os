-- Bind stock movement retries to the authenticated actor and exact payload.
-- Serialize identical keys before looking up the existing durable movement.
create or replace function public.record_stock_adjustment(
 p_property uuid,p_item uuid,p_delta numeric,p_reason text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_existing public.stock_movements%rowtype;v_id uuid;v_balance numeric;v_actor uuid:=auth.uid();
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then
  raise exception 'Inventory disabled' using errcode='22023';
 end if;
 if p_property is null or p_item is null or p_request_key is null or p_delta is null or p_delta=0
    or abs(p_delta)>100000000 or p_delta<>round(p_delta,3)
    or p_reason is null or p_reason not in ('receipt','waste','adjustment','return') then
  raise exception 'Invalid movement' using errcode='22023';
 end if;

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
  'hotel:stock-movement:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.stock_movements
 where property_id=p_property and request_key=p_request_key;
 if found then
  if v_existing.stock_item_id is distinct from p_item or
     v_existing.quantity_delta is distinct from p_delta or
     v_existing.reason is distinct from p_reason or
     v_existing.created_by is distinct from v_actor then
   raise exception 'Conflicting stock movement request key' using errcode='23505';
  end if;
  return v_existing.id;
 end if;

 perform 1 from public.stock_items where property_id=p_property and id=p_item and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements
 where property_id=p_property and stock_item_id=p_item;
 if v_balance+p_delta<0 then raise exception 'Insufficient stock' using errcode='22023';end if;
 insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,request_key,created_by)
 values(p_property,p_item,p_delta,p_reason,p_request_key,v_actor) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'stock.movement_recorded','stock_item',p_item,
  jsonb_build_object('delta',p_delta,'reason',p_reason,'movement_id',v_id));
 return v_id;
end;
$$;

revoke all on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) from public,anon;
grant execute on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) to authenticated;
