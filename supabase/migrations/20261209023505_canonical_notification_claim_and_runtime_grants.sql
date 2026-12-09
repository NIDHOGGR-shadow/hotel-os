-- Forward-only fix for a reproduced canonical notification claim race.
-- No new public grants or payment/provider operations.
begin;
create or replace function public.hotel_claim_notification(p_property uuid,p_job uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_job public.notification_jobs%rowtype;
 v_delivery hotel_private.notification_deliveries%rowtype;
 v_now timestamptz:=clock_timestamp();
begin
 select j.* into v_job from public.notification_jobs j join hotel_private.notification_deliveries d on d.job_id=j.id
 where j.property_id=p_property and d.property_id=p_property and j.status='queued' and j.scheduled_at<=v_now and (p_job is null or j.id=p_job)
   and (d.lease_expires_at is null or d.lease_expires_at<=v_now)
 order by j.scheduled_at,j.id limit 1 for update of j skip locked;
 if not found then return null;end if;
 -- The join above uses the caller's statement snapshot. A second worker
 -- may acquire the unchanged job row after the first commits its delivery
 -- update. Lock and re-read the delivery before issuing any new lease.
 select * into v_delivery from hotel_private.notification_deliveries
  where job_id=v_job.id and property_id=p_property for update;
 if not found then return null;end if;
 v_now:=clock_timestamp();
 if v_delivery.lease_expires_at>v_now or (v_delivery.lease_token is not null and v_delivery.lease_expires_at is null) then
  return null;
 end if;
 if v_delivery.retry_until<=v_now or v_delivery.first_attempt_at<=v_now-interval '23 hours' then
  update public.notification_jobs set status='failed' where id=v_job.id;
  return pg_catalog.jsonb_build_object('state','review');
 end if;
 update hotel_private.notification_deliveries set lease_token=pg_catalog.gen_random_uuid(),lease_expires_at=v_now+interval '60 seconds',
   first_attempt_at=coalesce(first_attempt_at,v_now),attempts=attempts+1 where job_id=v_job.id returning * into v_delivery;
 return pg_catalog.jsonb_build_object('state','claimed','id',v_job.id,'token',v_delivery.lease_token,
   'template',v_job.template_key,'payload',v_delivery.payload);
end;
$$;
revoke all on function public.hotel_claim_notification(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_claim_notification(uuid,uuid) to service_role;
-- Declare the server's already-required Data API permissions explicitly,
-- rather than relying on project-wide default table privileges.
grant select on public.hotel_checkout_sessions to service_role;
grant update (status,payment_provider,provider_session_id) on public.hotel_checkout_sessions to service_role;
grant select,insert on public.paystack_verified_charges,public.audit_events to service_role;
grant select (id,timezone,currency) on public.properties to service_role;
grant select (property_id,user_id,role,active) on public.staff_memberships to service_role;
grant select (id,property_id,name,capacity,nightly_rate_minor,image_path,active) on public.room_types to service_role;
grant select (id,property_id,room_type_id,active) on public.rooms to service_role;
grant select (id,property_id,name,category,description,price_minor,image_path,active) on public.menu_items to service_role;
grant select (id,property_id,guest_id,status,check_in,check_out,currency,total_minor) on public.reservations to service_role;
grant select (id,property_id,full_name,email,phone) on public.guests to service_role;
grant select (id,property_id,request_key,kind,reference,status) on public.guest_enquiries to service_role;
grant select (id,property_id,reservation_id,requested_by,kind,status,created_at) on public.reservation_change_requests to service_role;
grant select (id,property_id,reservation_id,category,status,created_at) on public.guest_requests to service_role;
grant select (id,property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at) on public.payment_transactions to service_role;
grant select (source_id) on public.folio_entries to service_role;
-- Existing service-only invoker routines lock folio rows and append exactly
-- scoped journal records. PostgreSQL requires UPDATE on at least one column
-- for SELECT FOR UPDATE; allow only the creation timestamp column for that
-- purpose, rather than all folio identifiers or arbitrary table updates.
grant update (created_at) on public.folios to service_role;
grant insert (property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at)
 on public.payment_transactions to service_role;
grant insert (property_id,folio_id,kind,amount_minor,description,source_id)
 on public.folio_entries to service_role;
commit;
