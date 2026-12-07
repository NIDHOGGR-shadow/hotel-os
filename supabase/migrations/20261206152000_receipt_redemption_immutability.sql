-- Supabase default grants may include UPDATE, DELETE, TRUNCATE, REFERENCES
-- and TRIGGER for service_role. Receipt attendance is append-only.
revoke all on public.hotel_receipt_redemptions from public, anon, authenticated, service_role;
grant select, insert on public.hotel_receipt_redemptions to service_role;
