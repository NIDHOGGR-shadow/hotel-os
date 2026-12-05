-- Same-tab guest stay lookup obtains only scoped reservation status and dates.
grant select (reference, property_id, reservation_id, status) on public.hotel_checkout_sessions to service_role;
grant select (id, property_id, status, check_in, check_out) on public.reservations to service_role;
