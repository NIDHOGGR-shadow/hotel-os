-- Production-only operating procedure, not a canonical schema migration.
-- Requires the canonical nonce migration, pg_cron, pg_net and Vault.
-- The static token is never placed in pg_net, cron text, source or logs.
begin;
create extension if not exists pg_net with schema extensions;
create or replace function hotel_private.dispatch_due_notification_worker(p_property uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare v_token text; v_nonce uuid; v_signature text;
begin
 if p_property is null or not exists(select 1 from public.properties where id=p_property) then return 'invalid_property'; end if;
 delete from hotel_private.notification_cron_grants where expires_at<=clock_timestamp();
 if not exists(select 1 from vault.decrypted_secrets where name='hotel_os_notification_sender_ready' and decrypted_secret='true') then return 'waiting_for_sender'; end if;
 if not exists(select 1 from public.notification_jobs j join hotel_private.notification_deliveries d on d.job_id=j.id and d.property_id=j.property_id
   where j.property_id=p_property and j.status='queued' and j.scheduled_at<=clock_timestamp()
     and (d.lease_expires_at is null or d.lease_expires_at<=clock_timestamp())) then return 'nothing_due'; end if;
 select decrypted_secret into v_token from vault.decrypted_secrets where name='hotel_os_notification_worker_token';
 if v_token is null or v_token !~ '^[0-9a-f]{64}$' then return 'waiting_for_credential'; end if;
 v_nonce:=pg_catalog.gen_random_uuid();
 insert into hotel_private.notification_cron_grants(nonce,property_id,expires_at)
 values(v_nonce,p_property,clock_timestamp()+interval '90 seconds');
 v_signature:=encode(extensions.hmac(convert_to('hotel-os-notification-v1:'||p_property::text||':'||v_nonce::text,'UTF8'),convert_to(v_token,'UTF8'),'sha256'),'hex');
 perform net.http_post(url:='https://hotel-os-livid.vercel.app/api/notification-worker',
   headers:=jsonb_build_object('Authorization','HotelCron '||v_signature,'X-Hotel-Cron-Nonce',v_nonce::text,'Content-Type','application/json'),
   body:='{}'::jsonb,timeout_milliseconds:=20000);
 return 'dispatch_enqueued';
end $$;
revoke all on function hotel_private.dispatch_due_notification_worker(uuid) from public,anon,authenticated,authenticator,service_role;
grant execute on function hotel_private.dispatch_due_notification_worker(uuid) to postgres;
do $setup$
declare v_property uuid; v_count integer;
begin
 select count(*) into v_count from public.properties;
 if v_count<>1 then raise exception 'Expected one verified production property; select an explicit property before scheduling';end if;
 select id into v_property from public.properties;
 if not exists(select 1 from cron.job where jobname='hotel-os-notification-dispatch') then
  perform cron.schedule('hotel-os-notification-dispatch','* * * * *',
   format('select hotel_private.dispatch_due_notification_worker(%L::uuid);',v_property));
 end if;
end $setup$;
commit;
