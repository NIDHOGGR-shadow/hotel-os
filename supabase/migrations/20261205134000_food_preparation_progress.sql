alter table public.hotel_food_purchases add column preparation_status text not null default 'received'
 check(preparation_status in ('received','preparing','ready'));

-- Preparation is a kitchen update only. Receipt redemption remains the
-- terminal fulfillment decision, with its existing payment checks.
create function public.hotel_update_food_preparation(
 p_property uuid,p_reference text,p_status text
) returns text language plpgsql security definer set search_path='' as $$
declare v_order public.hotel_food_purchases%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager','restaurant']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if p_status is null or p_status not in ('preparing','ready') then
  raise exception 'Invalid preparation transition' using errcode='22023';
 end if;
 select * into v_order from public.hotel_food_purchases
 where property_id=p_property and reference=p_reference for update;
 if not found or v_order.paid_at is null or not exists(
  select 1 from public.paystack_verified_charges where reference=p_reference
    and amount_minor=v_order.amount_minor and currency='NGN' and environment='live'
 ) or exists(
  select 1 from public.hotel_receipt_redemptions where property_id=p_property and reference=p_reference
 ) or exists(
  select 1 from public.audit_events where property_id=p_property
    and action='payment.refund.dispatch_claimed' and details->>'reference'=p_reference
 ) then raise exception 'Order is not available for preparation' using errcode='22023';end if;
 if v_order.preparation_status=p_status then return p_status;end if;
 if not ((v_order.preparation_status='received' and p_status='preparing') or
         (v_order.preparation_status='preparing' and p_status='ready')) then
  raise exception 'Invalid preparation transition' using errcode='22023';
 end if;
 update public.hotel_food_purchases set preparation_status=p_status
 where property_id=p_property and reference=p_reference;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
 values(p_property,auth.uid(),'food.preparation_updated','food_purchase',
  jsonb_build_object('reference',p_reference,'status',p_status));
 return p_status;
end $$;
revoke all on function public.hotel_update_food_preparation(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_food_preparation(uuid,text,text) to authenticated;
