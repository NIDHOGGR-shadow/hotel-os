begin;
create table hotel_private.notification_cron_grants (
 nonce uuid primary key,
 property_id uuid not null references public.properties(id) on delete cascade,
 expires_at timestamptz not null
);
alter table hotel_private.notification_cron_grants enable row level security;
revoke all on table hotel_private.notification_cron_grants from public,anon,authenticated,authenticator,service_role;
create index notification_cron_grants_expiry on hotel_private.notification_cron_grants(expires_at);
create function public.hotel_consume_notification_cron_nonce(p_property uuid,p_nonce uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_property is null or p_nonce is null then return false; end if;
 delete from hotel_private.notification_cron_grants
  where property_id=p_property and nonce=p_nonce and expires_at>clock_timestamp();
 return found;
end $$;
revoke all on function public.hotel_consume_notification_cron_nonce(uuid,uuid) from public,anon,authenticated,authenticator,service_role;
grant execute on function public.hotel_consume_notification_cron_nonce(uuid,uuid) to service_role;
commit;
