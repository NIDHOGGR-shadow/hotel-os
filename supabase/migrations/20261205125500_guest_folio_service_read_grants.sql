-- Guest folio lookup selects only the property, reservation and posted entry fields.
grant select (currency) on public.reservations to service_role;
grant select (id, property_id, reservation_id) on public.folios to service_role;
grant select (id, property_id, folio_id, kind, amount_minor, created_at) on public.folio_entries to service_role;
