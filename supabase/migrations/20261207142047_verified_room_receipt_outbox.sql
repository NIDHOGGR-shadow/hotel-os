begin;

-- Queue confirmations from durable booking and payment records, never from a
-- provider-supplied email address or from a browser return URL. Do not backfill
-- historical payments or create any live email for a test-mode settlement.
create function hotel_private.queue_verified_room_receipt(p_property uuid,p_reference text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_session public.hotel_checkout_sessions%rowtype;v_email text;v_provider text;v_paid_at timestamptz;
begin
 select * into v_session from public.hotel_checkout_sessions
  where property_id=p_property and reference=p_reference and status='verified';
 if not found or v_session.currency<>'NGN' or v_session.paid_at is null or
    v_session.paid_at<=clock_timestamp()-interval '23 hours' then return null;end if;
 select lower(btrim(g.email)) into v_email from public.reservations r join public.guests g
  on g.property_id=r.property_id and g.id=r.guest_id
  where r.property_id=p_property and r.id=v_session.reservation_id and r.status in ('confirmed','checked_in');
 if v_email is null or length(v_email)>254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then return null;end if;
 v_provider:=coalesce(v_session.payment_provider,'paystack');
 if v_provider='stripe' then
  select paid_at into v_paid_at from public.stripe_verified_charges where reference=p_reference and environment='live'
   and stripe_checkout_session_id=v_session.provider_session_id and amount_minor=v_session.amount_minor and currency=v_session.currency;
 else
  select paid_at into v_paid_at from public.paystack_verified_charges where reference=p_reference and environment='live'
   and amount_minor=v_session.amount_minor and currency=v_session.currency;
 end if;
 if v_paid_at is distinct from v_session.paid_at or not hotel_private.room_payment_finance_matches(p_property,v_session.reservation_id,v_provider,p_reference,v_session.amount_minor,v_session.currency) then return null;end if;
 return hotel_private.enqueue_notification(p_property,'receipt:'||p_reference,'booking_receipt',
  pg_catalog.jsonb_build_object('reference',p_reference,'amountMinor',v_session.amount_minor,'to',v_email,'isDemo',false),v_paid_at+interval '23 hours');
end $$;
revoke all on function hotel_private.queue_verified_room_receipt(uuid,text) from public,anon,authenticated,service_role;

-- A status-recovery settlement and a webhook settlement use the same durable
-- queue. The finance write and its outbox entry commit in the same transaction.
create function hotel_private.queue_room_receipt_on_settlement()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform hotel_private.queue_verified_room_receipt(new.property_id,new.reference);
 return new;
end $$;
revoke all on function hotel_private.queue_room_receipt_on_settlement() from public,anon,authenticated,service_role;
create trigger queue_room_receipt_on_settlement after update of status on public.hotel_checkout_sessions
 for each row when (new.status='verified' and old.status is distinct from new.status)
 execute function hotel_private.queue_room_receipt_on_settlement();

-- Retain the existing service RPC and test-purchase behavior. For a real room,
-- the supplied address is deliberately ignored in favor of the stored guest.
create or replace function public.hotel_queue_booking_receipt(p_property uuid,p_reference text,p_recipient text,p_demo boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_amount bigint;v_paid_at timestamptz;
begin
 if p_property is null or p_reference is null or p_demo is null then return null;end if;
 if not p_demo then
  if p_reference !~ '^hotel-[0-9a-f-]{36}$' then return null;end if;
  return hotel_private.queue_verified_room_receipt(p_property,p_reference);
 end if;
 if p_recipient is null or length(p_recipient)>254 or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_reference !~ '^hoteldemo-[0-9a-f-]{36}$' then return null;end if;
 select amount_minor,paid_at into v_amount,v_paid_at from public.paystack_verified_charges
  where reference=p_reference and currency='NGN' and environment='test';
 if not found or v_paid_at<=clock_timestamp()-interval '23 hours' or v_amount not in (100000,200000,300000,400000) then return null;end if;
 return hotel_private.enqueue_notification(p_property,'receipt:'||p_reference,'booking_receipt',
  pg_catalog.jsonb_build_object('reference',p_reference,'amountMinor',v_amount,'to',p_recipient,'isDemo',true),v_paid_at+interval '23 hours');
end $$;
revoke all on function public.hotel_queue_booking_receipt(uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_queue_booking_receipt(uuid,text,text,boolean) to service_role;
commit;
