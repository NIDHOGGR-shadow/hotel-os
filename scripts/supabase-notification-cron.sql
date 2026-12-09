-- Hosted Supabase only. Apply after confirming pg_net is unused or explicitly
-- approved, the production property and origin are correct, and the Vault token
-- is configured. Do not apply this operational script to a generic local DB.
create extension if not exists pg_net with schema extensions;
revoke all on schema net from public,anon,authenticated,service_role;
revoke all on all tables in schema net from public,anon,authenticated,service_role;
revoke all on all functions in schema net from public,anon,authenticated,service_role;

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

-- Invoker rights: only the database operator/cron role may run this function.
-- No arbitrary URL, user data or bearer token is written to scheduler logs.
create or replace function hotel_private.tick_notification_scheduler(p_property uuid,p_origin text)
returns text language plpgsql security invoker set search_path='' as $fn$
declare s hotel_private.notification_scheduler_state%rowtype; r record;
 v_token text; v_due boolean; v_now timestamptz:=clock_timestamp(); v_state text; v_id bigint;
begin
 if p_origin is null or p_origin !~ '^https://[a-z0-9-]+[.]vercel[.]app$'
  or not exists(select 1 from public.properties where id=p_property) then
  raise exception 'Invalid scheduler target' using errcode='22023';end if;
 select * into s from hotel_private.notification_scheduler_state where singleton for update;
 if s.request_id is not null then
  select status_code,timed_out,error_msg,content into r from net._http_response where id=s.request_id;
  if found then
   v_state:='http_error';
   if r.timed_out then v_state:='timeout';
   elsif r.status_code=200 and r.error_msg is null then
    begin v_state:=r.content::jsonb->>'state';exception when others then v_state:='invalid_response';end;
    if v_state is null or v_state not in ('accepted','queued','queued_or_already_sent','review','waiting_for_configuration') then v_state:='invalid_response';end if;
   end if;
   update hotel_private.notification_scheduler_state set request_id=null,last_http_status=r.status_code,last_state=v_state,last_checked_at=v_now where singleton;
  elsif s.requested_at>v_now-interval '2 minutes' then return 'pending';
  else
   update hotel_private.notification_scheduler_state set request_id=null,last_http_status=null,last_state='timeout',last_checked_at=v_now where singleton;
  end if;
 end if;
 select decrypted_secret into v_token from vault.decrypted_secrets where name='hotel_os_notification_worker_token' limit 1;
 if v_token is null or length(v_token)<32 then
  update hotel_private.notification_scheduler_state set last_state='not_configured',last_checked_at=v_now where singleton;
  return 'not_configured';
 end if;
 select exists(select 1 from public.notification_jobs j join hotel_private.notification_deliveries d on d.job_id=j.id and d.property_id=j.property_id
   where j.property_id=p_property and j.status='queued' and j.scheduled_at<=v_now
    and (d.lease_expires_at is null or d.lease_expires_at<=v_now)) into v_due;
 -- No idle requests more often than 15 minutes. A due job is checked each
 -- minute; the worker's admission gate prevents lease consumption.
 if not v_due and s.requested_at is not null and s.requested_at>v_now-interval '15 minutes' then return 'idle';end if;
 v_id:=net.http_post(url:=p_origin||'/api/notification-worker',
   body:jsonb_build_object('source','supabase-cron'),
   headers:jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_token),
   timeout_milliseconds:=30000);
 update hotel_private.notification_scheduler_state set request_id=v_id,requested_at=v_now,last_checked_at=v_now where singleton;
 return 'pending';
end $fn$;
revoke all on function hotel_private.tick_notification_scheduler(uuid,text) from public,anon,authenticated,service_role;
-- Schedule using the exact property UUID and the approved origin. The token
-- is read inside the function from Vault, never placed in cron.job.command.
