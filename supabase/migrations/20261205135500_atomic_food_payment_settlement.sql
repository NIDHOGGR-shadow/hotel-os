-- Atomically record a verified food charge and the paid order. The caller
-- independently verifies the provider event before invoking this RPC.
create function public.hotel_settle_food_payment(
 p_property uuid,p_reference text,p_transaction_id text,p_amount_minor bigint,
 p_currency text,p_environment text,p_paid_at timestamptz
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_order public.hotel_food_purchases%rowtype;v_charge public.paystack_verified_charges%rowtype;
begin
 if p_property is null or p_reference is null or p_reference !~ '^food-[a-f0-9-]{36}$'
    or p_transaction_id is null or p_transaction_id !~ '^[1-9][0-9]{0,19}$'
    or p_amount_minor is null or p_amount_minor<=0 or p_currency is distinct from 'NGN'
    or p_environment is distinct from 'live' or p_paid_at is null or not isfinite(p_paid_at) then
  return jsonb_build_object('state','review');
 end if;
 if p_transaction_id::numeric>18446744073709551615 then
  return jsonb_build_object('state','review');
 end if;
 perform pg_advisory_xact_lock(hashtextextended('hotel:food-settlement:'||p_transaction_id,0));
 select * into v_order from public.hotel_food_purchases
 where property_id=p_property and reference=p_reference for update;
 if not found then return jsonb_build_object('state','unknown');end if;
 if v_order.amount_minor<>p_amount_minor or (v_order.paid_at is not null and v_order.paid_at<>p_paid_at)
    or exists(select 1 from public.paystack_verified_charges where environment=p_environment
      and paystack_transaction_id=p_transaction_id and reference<>p_reference) then
  return jsonb_build_object('state','review');
 end if;
 insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at)
 values(p_reference,p_transaction_id,p_amount_minor,p_currency,p_environment,p_paid_at)
 on conflict (reference) do nothing;
 select * into strict v_charge from public.paystack_verified_charges where reference=p_reference;
 if v_charge.paystack_transaction_id<>p_transaction_id or v_charge.amount_minor<>p_amount_minor
    or v_charge.currency<>p_currency or v_charge.environment<>p_environment
    or (v_charge.paid_at is not null and v_charge.paid_at<>p_paid_at) then
  return jsonb_build_object('state','review');
 end if;
 if v_order.paid_at is null then
  update public.hotel_food_purchases set paid_at=p_paid_at
   where property_id=p_property and reference=p_reference returning * into strict v_order;
 end if;
 return jsonb_build_object('state','settled','order',jsonb_build_object(
  'reference',v_order.reference,'property_id',v_order.property_id,'amount_minor',v_order.amount_minor,
  'item_name',v_order.item_name,'quantity',v_order.quantity,'delivery_kind',v_order.delivery_kind,
  'delivery_label',v_order.delivery_label,'paid_at',v_order.paid_at));
end $$;
revoke all on function public.hotel_settle_food_payment(uuid,text,text,bigint,text,text,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function public.hotel_settle_food_payment(uuid,text,text,bigint,text,text,timestamptz) to service_role;
