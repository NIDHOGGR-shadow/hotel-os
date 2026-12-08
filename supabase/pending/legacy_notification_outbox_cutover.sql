-- Forward-only cutover for deployments that already applied the older
-- reservation_email_outbox migration. Fresh canonical installations no-op.
-- Prerequisites: canonical notification_outbox + verified_room_receipt_outbox;
-- all old dispatchers stopped and in-flight provider sends reconciled.
-- Abort rather than discard an unresolved legacy delivery or assume it was sent.
do $cutover$
begin
 if to_regclass('hotel_private.notification_deliveries') is null
  or to_regprocedure('hotel_private.queue_verified_room_receipt(uuid,text)') is null then
  raise exception 'Canonical receipt outbox is not installed' using errcode='55000';
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='notification_jobs' and column_name='source_reference') then
  return;
 end if;
 lock table public.hotel_checkout_sessions in share row exclusive mode;
 lock table public.notification_jobs in share row exclusive mode;
 lock table hotel_private.notification_deliveries in share row exclusive mode;
 if exists(
  select 1 from public.notification_jobs j
  where j.template_key='reservation_confirmation' and (j.source_reference is not null or j.reservation_id is not null)
   and (j.status is distinct from 'sent' or j.sent_at is null or j.claim_token is not null or j.claimed_until is not null
    or j.source_reference is null or j.source_reference !~ '^hotel-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
    or j.reservation_id is null
    or not exists(select 1 from public.hotel_checkout_sessions s where s.property_id=j.property_id and s.reference=j.source_reference and s.reservation_id=j.reservation_id))
 ) then
  raise exception 'Legacy receipt deliveries require reconciliation before cutover' using errcode='55000';
 end if;
 if exists(
  select 1 from public.notification_jobs j join hotel_private.notification_deliveries d
   on (d.property_id=j.property_id and d.event_key='receipt:'||j.source_reference) or d.job_id=j.id
  where j.template_key='reservation_confirmation' and j.source_reference is not null
   and (d.job_id is distinct from j.id or d.property_id is distinct from j.property_id or d.event_key is distinct from 'receipt:'||j.source_reference)
 ) then
  raise exception 'Overlapping receipt deliveries require reconciliation before cutover' using errcode='55000';
 end if;
 -- Keep accepted historical jobs, attaching only a minimal deduplication
 -- tombstone. Their status remains sent and no email address is copied.
 insert into hotel_private.notification_deliveries(job_id,property_id,event_key,payload)
 select j.id,j.property_id,'receipt:'||j.source_reference,
  pg_catalog.jsonb_build_object('reference',j.source_reference,'legacyAccepted',true)
 from public.notification_jobs j
 where j.template_key='reservation_confirmation' and j.source_reference is not null and j.status='sent'
 on conflict(property_id,event_key) do nothing;
 if exists(select 1 from pg_trigger where tgrelid='public.hotel_checkout_sessions'::regclass and tgname='enqueue_reservation_confirmation_email' and not tgisinternal) then
  alter table public.hotel_checkout_sessions disable trigger enqueue_reservation_confirmation_email;
 end if;
 if to_regprocedure('public.hotel_claim_notification_jobs(integer,text)') is not null then
  revoke all on function public.hotel_claim_notification_jobs(integer,text) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.hotel_finish_notification_job(uuid,uuid,boolean,text)') is not null then
  revoke all on function public.hotel_finish_notification_job(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
 end if;
 if to_regprocedure('public.hotel_mark_notification_sent(text)') is not null then
  revoke all on function public.hotel_mark_notification_sent(text) from public,anon,authenticated,service_role;
 end if;
end $cutover$;
