begin;

-- One statement is read in a single PostgreSQL snapshot. The browser never
-- receives source IDs, payment credentials, free-text notes or guest identity.
create function public.hotel_guest_folio_statement(p_property uuid,p_reference text)
returns jsonb language sql stable security definer set search_path='' as $$
 select pg_catalog.jsonb_build_object('currency',r.currency,'checkIn',r.check_in,'checkOut',r.check_out,
  'through',statement_timestamp(),'hasMore',posted.entry_count>1000,
  'entries',case when posted.entry_count<=1000 then posted.entries else '[]'::jsonb end)
 from public.hotel_checkout_sessions c
 join public.reservations r on r.id=c.reservation_id and r.property_id=c.property_id
 join public.folios f on f.property_id=r.property_id and f.reservation_id=r.id
 cross join lateral (
  select count(*) as entry_count, coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
   'kind',e.kind,'amountMinor',e.amount_minor,'postedAt',e.created_at) order by e.created_at,e.id),'[]'::jsonb) as entries
  from (
   select id,kind,amount_minor,created_at from public.folio_entries
   where property_id=f.property_id and folio_id=f.id order by created_at,id limit 1001
  ) e
 ) posted
 where c.property_id=p_property and c.reference=p_reference and c.status='verified';
$$;
revoke all on function public.hotel_guest_folio_statement(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_guest_folio_statement(uuid,text) to service_role;

commit;
