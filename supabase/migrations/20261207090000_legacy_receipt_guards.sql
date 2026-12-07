begin;
-- Apply only to legacy attendance references. Signed Worthkind identities are
-- resolved to the authoritative record before entering this table.
set local lock_timeout='1500ms';
DO $preflight$
begin
 if exists(select 1 from public.hotel_receipt_redemptions where reference !~ '^(hotel|food)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
  raise exception 'Existing receipt references need reconciliation';
 end if;
end $preflight$;
alter table public.hotel_receipt_redemptions add constraint hotel_receipt_redemptions_canonical_reference_chk
 check(reference ~ '^(hotel|food)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') not valid;
alter table public.hotel_receipt_redemptions validate constraint hotel_receipt_redemptions_canonical_reference_chk;

create or replace function hotel_private.guard_room_redemption() returns trigger
language plpgsql security definer set search_path='' as $room_redemption$
declare v_session public.hotel_checkout_sessions%rowtype;v_booking public.reservations%rowtype;
begin
 if new.reference not like 'hotel-%' then return new;end if;
 -- Lock the matching active membership until the attendance transaction ends.
 -- Revocation or a role change cannot slip between this check and insertion.
 perform 1 from public.staff_memberships where property_id=new.property_id and user_id=new.staff_user_id
  and active and role in ('owner','manager','front_desk') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_session from public.hotel_checkout_sessions where property_id=new.property_id and reference=new.reference;
 if not found or v_session.status<>'verified' or v_session.currency<>'NGN' then raise exception 'Room payment is not verified' using errcode='22023';end if;
 select * into v_booking from public.reservations where property_id=new.property_id and id=v_session.reservation_id for update;
 if not found or v_booking.status not in ('confirmed','checked_in') or v_booking.currency<>'NGN' or v_booking.total_minor<>v_session.amount_minor then
  raise exception 'Reservation no longer authorizes room fulfillment' using errcode='22023';
 end if;
 return new;
end $room_redemption$;
revoke all on function hotel_private.guard_room_redemption() from public,anon,authenticated,service_role;
commit;
