begin;

-- Payload and delivery leases are service-only. Staff keep the existing job status view.
create table hotel_private.notification_deliveries (
 job_id uuid primary key references public.notification_jobs(id) on delete cascade,
 property_id uuid not null references public.properties(id),
 event_key text not null,
 payload jsonb not null,
 retry_until timestamptz,
 first_attempt_at timestamptz,
 attempts integer not null default 0,
 lease_token uuid,
 lease_expires_at timestamptz,
 unique(property_id,event_key)
);
alter table hotel_private.notification_deliveries enable row level security;
revoke all on hotel_private.notification_deliveries from public,anon,authenticated,service_role;
create index notification_jobs_ready on public.notification_jobs(property_id,scheduled_at,id) where status='queued';

create function hotel_private.enqueue_notification(p_property uuid,p_key text,p_template text,p_payload jsonb,p_retry_until timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_job uuid;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel_notification:'||p_property||':'||p_key,0));
 select job_id into v_job from hotel_private.notification_deliveries where property_id=p_property and event_key=p_key;
 if found then return v_job;end if;
 insert into public.notification_jobs(property_id,channel,template_key) values(p_property,'email',p_template) returning id into v_job;
 insert into hotel_private.notification_deliveries(job_id,property_id,event_key,payload,retry_until) values(v_job,p_property,p_key,p_payload,p_retry_until);
 return v_job;
end;
$$;
revoke all on function hotel_private.enqueue_notification(uuid,text,text,jsonb,timestamptz) from public,anon,authenticated,service_role;

create function public.hotel_queue_booking_receipt(p_property uuid,p_reference text,p_recipient text,p_demo boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_amount bigint;
 v_paid_at timestamptz;
begin
 if p_property is null or p_reference is null or p_demo is null or p_recipient is null
   or length(p_recipient)>254 or p_recipient !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then return null;end if;
 select amount_minor,paid_at into v_amount,v_paid_at from public.paystack_verified_charges
 where reference=p_reference and currency='NGN' and environment=case when p_demo then 'test' else 'live' end;
 -- Older receipts may already have been sent before the outbox was installed.
 if not found or v_paid_at<=clock_timestamp()-interval '23 hours' then return null;end if;
 if p_demo then
  if p_reference !~ '^hoteldemo-[0-9a-f-]{36}$' or v_amount not in (100000,200000,300000,400000) then return null;end if;
 elsif p_reference !~ '^hotel-[0-9a-f-]{36}$' or not exists(
  select 1 from public.hotel_checkout_sessions s join public.reservations r
    on r.id=s.reservation_id and r.property_id=s.property_id
   where s.property_id=p_property and s.reference=p_reference and s.status='verified' and s.amount_minor=v_amount
     and s.currency='NGN' and r.status in ('confirmed','checked_in')) then return null;
 end if;
 return hotel_private.enqueue_notification(p_property,'receipt:'||p_reference,'booking_receipt',
  pg_catalog.jsonb_build_object('reference',p_reference,'amountMinor',v_amount,'to',p_recipient,'isDemo',p_demo),v_paid_at+interval '23 hours');
end;
$$;
revoke all on function public.hotel_queue_booking_receipt(uuid,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_queue_booking_receipt(uuid,text,text,boolean) to service_role;

create function hotel_private.queue_arrangement_confirmation()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 v_payload jsonb;
begin
 select pg_catalog.jsonb_build_object('to',e.guest_email,'reference',e.reference,'resourceName',r.name,
   'date',s.service_date,'start',left(s.starts_at::text,5),'end',left(s.ends_at::text,5)) into v_payload
 from public.guest_enquiries e join public.hotel_service_resources r on r.property_id=e.property_id and r.id=new.resource_id
 join public.hotel_service_availability_slots s on s.property_id=e.property_id and s.id=new.slot_id
 where e.property_id=new.property_id and e.id=new.enquiry_id and e.guest_email is not null;
 if v_payload is not null then
  perform hotel_private.enqueue_notification(new.property_id,'arrangement:'||new.id,'service_arrangement',v_payload);
 end if;
 return new;
end;
$$;
revoke all on function hotel_private.queue_arrangement_confirmation() from public,anon,authenticated,service_role;
create trigger enqueue_arrangement_confirmation after insert on public.hotel_service_bookings
 for each row execute function hotel_private.queue_arrangement_confirmation();

create function public.hotel_claim_notification(p_property uuid,p_job uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_job public.notification_jobs%rowtype;
 v_delivery hotel_private.notification_deliveries%rowtype;
 v_now timestamptz:=clock_timestamp();
begin
 select j.* into v_job from public.notification_jobs j join hotel_private.notification_deliveries d on d.job_id=j.id
 where j.property_id=p_property and j.status='queued' and j.scheduled_at<=v_now and (p_job is null or j.id=p_job)
   and (d.lease_expires_at is null or d.lease_expires_at<=v_now)
 order by j.scheduled_at,j.id limit 1 for update of j skip locked;
 if not found then return null;end if;
 select * into v_delivery from hotel_private.notification_deliveries where job_id=v_job.id;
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

create function public.hotel_finish_notification(p_property uuid,p_job uuid,p_token uuid,p_accepted boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare
 v_delivery hotel_private.notification_deliveries%rowtype;
begin
 if p_accepted is null or p_token is null then return false;end if;
 perform 1 from public.notification_jobs where property_id=p_property and id=p_job and status='queued' for update;
 if not found then return false;end if;
 select * into v_delivery from hotel_private.notification_deliveries where property_id=p_property and job_id=p_job;
 if not found or v_delivery.lease_token is distinct from p_token then return false;end if;
 if p_accepted then
  update public.notification_jobs set status='sent',sent_at=clock_timestamp() where id=p_job;
 else
  update public.notification_jobs set scheduled_at=clock_timestamp()+make_interval(mins=>least(60,2^least(v_delivery.attempts,6))::integer)
  where id=p_job;
 end if;
 update hotel_private.notification_deliveries set lease_token=null,lease_expires_at=null where job_id=p_job;
 return true;
end;
$$;
revoke all on function public.hotel_finish_notification(uuid,uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hotel_finish_notification(uuid,uuid,uuid,boolean) to service_role;

commit;
