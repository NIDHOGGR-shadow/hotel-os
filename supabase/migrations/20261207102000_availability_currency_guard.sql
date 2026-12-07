begin;
-- Forward-only guard for existing Q1 installations.
CREATE OR REPLACE FUNCTION public.hotel_public_availability(p_property uuid, p_check_in date, p_check_out date, p_guests integer)
 RETURNS TABLE(id uuid, name text, capacity integer, nightly_rate_minor bigint, available_rooms bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_check_in is null or p_check_out is null
    or p_check_out <= p_check_in or p_check_out > p_check_in+30
    or p_guests < 1 or p_guests > 30 then
    raise exception 'Invalid stay dates or guests' using errcode='22023';
  end if;
  if p_check_in < hotel_private.property_booking_today(p_property) then raise exception 'Invalid hotel-local stay dates' using errcode='22023';end if;
  if not exists(select 1 from public.properties p where p.id=p_property and p.currency='NGN') then raise exception 'Unsupported property currency' using errcode='22023';end if;
  perform public.hotel_expire_checkout_holds(p_property,100);
  return query
  select t.id,t.name,t.capacity,t.nightly_rate_minor,
    count(r.id)::bigint as available_rooms
  from public.room_types t
  left join public.rooms r on r.property_id=t.property_id
    and r.room_type_id=t.id and r.active=true
    and not exists(
      select 1 from public.reservations b
      where b.room_id=r.id and b.status in ('payment_pending','confirmed','checked_in')
        and b.check_in < p_check_out and b.check_out > p_check_in
    )
  where t.property_id=p_property and t.active=true and t.nightly_rate_minor>0 and t.capacity>=p_guests
  group by t.id,t.name,t.capacity,t.nightly_rate_minor
  order by t.nightly_rate_minor,t.name;
end $function$;
commit;
