-- The guest enquiry RPC runs as service_role. Grant its property checks
-- explicitly so intake works without relying on platform default grants.
grant select (id, timezone) on public.properties to service_role;
grant select (property_id, feature, enabled) on public.property_features to service_role;
