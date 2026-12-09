-- Hosted Supabase operational script. No third-party worker or paid cron.
-- Do not install in a generic CI database. Confirm the private HTTP schema
-- and target before storing the dedicated token in Vault.
create schema if not exists hotel_scheduler_transport;
revoke all on schema hotel_scheduler_transport from public,anon,authenticated,service_role;
create extension if not exists http with schema hotel_scheduler_transport;
revoke all on schema hotel_scheduler_transport from public,anon,authenticated,service_role;
grant usage on schema hotel_scheduler_transport to postgres;
do $check$
begin
 if not exists(select 1 from pg_extension e join pg_namespace n on n.oid=e.extnamespace
  where e.extname='http' and n.nspname='hotel_scheduler_transport')
  or has_schema_privilege('anon','hotel_scheduler_transport','USAGE')
  or has_schema_privilege('authenticated','hotel_scheduler_transport','USAGE')
  or has_schema_privilege('service_role','hotel_scheduler_transport','USAGE') then
  raise exception 'Unsafe HTTP transport privileges or extension location';end if;
end; $check$;

create table if not exists hotel_private.notification_scheduler_state (
 singleton boolean primary key default true check(singleton),
 request_id bigint,
 requested_at timestamptz,
 last_checked_at timestamptz,
 last_http_status integer,
 last_state text not null default 'not_started'
 check(last_state in ('not_started','pending','idle','accepted','queued','queued_or_already_sent',
 'review','waiting_for_configuration','not_configured','http_error','timeout','invalid_response'))
);
alter table hotel_private.notification_scheduler_state enable row level security;
revoke all on hotel_private.notification_scheduler_state from public,anon,authenticated,service_role;
insert into hotel_private.notification_scheduler_state(singleton) values(true) on conflict do nothing;

-- A synchronous HTTPS request avoids persisting a reusable bearer token in
-- pg_net's readable queue. This is an operator-only, invoker-rights routine.
create or replace function hotel_private.tick_notification_scheduler(p_property uuid,p_origin text)
returns text language plpgsql security invoker set search_path='' as $fn$
declare s hotel_private.notification_scheduler_state%rowtype;
 r hotel_scheduler_transport.http_response;
 v_token text; v_due boolean; v_now timestamptz:=clock_timestamp();
 v_state text; v_status integer;
begin
 if p_origin is null or p_origin !~ '^https://[a-z0-9-]+[.]vercel[.]app$'
  or not exists(select 1 from public.properties where id=p_property) then
  raise exception 'Invalid scheduler target' using errcode='22023';end if;
 select * into s from hotel_private.notification_scheduler_state where singleton for update;
 select decrypted_secret into v_token from vault.decrypted_secrets
  where name='hotel_os_notification_worker_token' limit 1;
 if v_token is null or length(v_token)<32 then
  update hotel_private.notification_scheduler_state set last_state='not_configured',last_checked_at=v_now where singleton;
  return 'not_configured';end if;
 select exists(select 1 from public.notification_jobs j join hotel_private.notification_deliveries d
  on d.job_id=j.id and d.property_id=j.property_id
  where j.property_id=p_property and j.status='queued' and j.scheduled_at<=v_now
  and (d.lease_expires_at is null or d.lease_expires_at<=v_now)) into v_due;
 if not v_due and s.requested_at is not null and s.requested_at>v_now-interval '15 minutes' then
  update hotel_private.notification_scheduler_state set last_checked_at=v_now where singleton;
  return 'idle';end if;
 begin
  perform set_config('http.curlopt_connecttimeout_msec','5000',true);
  perform set_config('http.curlopt_timeout_msec','30000',true);
  perform set_config('http.curlopt_followlocation','0',true);
  select * into r from hotel_scheduler_transport.http(
   row('POST',p_origin||'/api/notification-worker',
    array[hotel_scheduler_transport.http_header('Authorization','Bearer '||v_token)],
    'application/json','{"source":"supabase-cron"}')::hotel_scheduler_transport.http_request);
  v_status:=r.status;
  if v_status=200 then
   begin v_state:=cast(r.content as jsonb)->>'state';
   exception when others then v_state:='invalid_response';end;
   if v_state is null or v_state not in ('accepted','queued','queued_or_already_sent','review','waiting_for_configuration') then
    v_state:='invalid_response';end if;
  else v_state:='http_error';end if;
 exception when others then
  -- Never persist response bodies, curl error details, headers or token.
  v_state:='http_error';v_status:=null;
 end;
 update hotel_private.notification_scheduler_state set request_id=null,requested_at=v_now,
  last_checked_at=clock_timestamp(),last_http_status=v_status,last_state=v_state where singleton;
 return v_state;
end; $fn$;
revoke all on function hotel_private.tick_notification_scheduler(uuid,text) from public,anon,authenticated,service_role;
-- Register via cron.schedule with the exact property and trusted origin.
-- No token is included in the cron command. Do not add a second scheduler.
