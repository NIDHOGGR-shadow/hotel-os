-- Durable email retry queue for confirmed paid reservations. The queue stores
-- a reservation reference, not a copied guest address or message payload.
alter table public.notification_jobs
 add column reservation_id uuid,
 add column source_reference text,
 add column attempt_count integer not null default 0 check(attempt_count between 0 and 5),
 add column claim_token uuid,
 add column claimed_until timestamptz,
 add column last_attempt_at timestamptz,
 add column last_error_code text;

alter table public.notification_jobs
 add constraint notification_jobs_reservation_fk
 foreign key(property_id,reservation_id) references public.reservations(property_id,id),
 add constraint notification_jobs_reference_check
 check(source_reference is null or source_reference ~ '^hotel-[a-f0-9-]{36}$'),
 add constraint notification_jobs_error_code_check
 check(last_error_code is null or last_error_code in ('provider_failed','invalid_details','queue_unavailable'));

create unique index reservation_confirmation_notification_once
 on public.notification_jobs(reservation_id,template_key)
 where reservation_id is not null and template_key='reservation_confirmation';
create index notification_jobs_due_queue_idx
 on public.notification_jobs(scheduled_at,id)
 where channel='email' and status='queued';

-- New worker state is never readable through a staff JWT. Keep only the safe
-- operational columns available to authorized staff with the existing policy.
revoke select on public.notification_jobs from authenticated;
grant select(id,property_id,guest_id,channel,template_key,status,scheduled_at,sent_at)
 on public.notification_jobs to authenticated;

-- Both Paystack and Stripe settlement update the checkout session only after
-- payment verification and reservation confirmation have committed.
create function hotel_private.enqueue_reservation_confirmation_email()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='verified' and old.status is distinct from new.status then
  insert into public.notification_jobs(property_id,guest_id,channel,template_key,
   scheduled_at,reservation_id,source_reference)
  select r.property_id,r.guest_id,'email','reservation_confirmation',now(),r.id,new.reference
   from public.reservations r
   join public.guests g on g.property_id=r.property_id and g.id=r.guest_id
   where r.property_id=new.property_id and r.id=new.reservation_id
    and r.status='confirmed' and g.email is not null
  on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function hotel_private.enqueue_reservation_confirmation_email() from public,anon,authenticated,service_role;
create trigger enqueue_reservation_confirmation_email
 after update of status on public.hotel_checkout_sessions
 for each row execute function hotel_private.enqueue_reservation_confirmation_email();

-- Claims are short leases. SKIP LOCKED lets multiple workers drain the queue
-- without double-sending the same row.
create function public.hotel_claim_notification_jobs(p_limit integer,p_reference text default null)
returns table(job_id uuid,lease_token uuid,reference text,amount_minor bigint,currency text,recipient text)
language plpgsql security definer set search_path='' as $$
begin
 if p_limit is null or p_limit<1 or p_limit>25 or
   (p_reference is not null and p_reference !~ '^hotel-[a-f0-9-]{36}$') then
  raise exception 'Invalid notification claim' using errcode='22023';
 end if;
 return query
 with candidates as (
  select n.id from public.notification_jobs n
   join public.hotel_checkout_sessions s on s.reference=n.source_reference
    and s.reservation_id=n.reservation_id and s.status='verified'
   join public.reservations r on r.id=n.reservation_id and r.property_id=n.property_id
    and r.status='confirmed' and r.total_minor>0
   join public.guests g on g.id=r.guest_id and g.property_id=r.property_id and g.email is not null
   where n.channel='email' and n.template_key='reservation_confirmation' and n.status='queued'
    and n.scheduled_at<=now() and (n.claimed_until is null or n.claimed_until<=now())
    and (p_reference is null or n.source_reference=p_reference)
   order by n.scheduled_at,n.id
   for update skip locked limit p_limit
 ), claimed as (
  update public.notification_jobs n set claim_token=gen_random_uuid(),
   claimed_until=now()+interval '2 minutes',attempt_count=n.attempt_count+1,
   last_attempt_at=now()
  from candidates c where n.id=c.id
  returning n.id,n.claim_token,n.reservation_id,n.source_reference
 )
 select c.id,c.claim_token,s.reference,r.total_minor,r.currency,g.email
  from claimed c
  join public.hotel_checkout_sessions s on s.reference=c.source_reference
   and s.reservation_id=c.reservation_id and s.status='verified'
  join public.reservations r on r.id=c.reservation_id and r.property_id=s.property_id
   and r.status='confirmed' and r.total_minor>0
  join public.guests g on g.id=r.guest_id and g.property_id=r.property_id
   and g.email is not null;
end $$;
revoke all on function public.hotel_claim_notification_jobs(integer,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_claim_notification_jobs(integer,text) to service_role;

create function public.hotel_finish_notification_job(
 p_job uuid,p_lease uuid,p_accepted boolean,p_error_code text default null
) returns text language plpgsql security definer set search_path='' as $$
declare v_attempt integer;v_status text;
begin
 if p_job is null or p_lease is null or p_accepted is null or
   (p_accepted and p_error_code is not null) or
   (not p_accepted and (p_error_code is null or p_error_code not in ('provider_failed','invalid_details','queue_unavailable'))) then
  raise exception 'Invalid notification result' using errcode='22023';
 end if;
 if p_accepted then
  update public.notification_jobs set status='sent',sent_at=now(),claim_token=null,claimed_until=null,last_error_code=null
   where id=p_job and status='queued' and claim_token=p_lease and claimed_until>now();
  if found then return 'sent';end if;
  if exists(select 1 from public.notification_jobs where id=p_job and status='sent') then return 'sent';end if;
  return 'stale';
 end if;
 select attempt_count into v_attempt from public.notification_jobs
  where id=p_job and status='queued' and claim_token=p_lease and claimed_until>now() for update;
 if not found then return 'stale';end if;
 v_status:=case when p_error_code='invalid_details' or v_attempt>=5 then 'failed' else 'queued' end;
 update public.notification_jobs set status=v_status,scheduled_at=case v_attempt
   when 1 then now()+interval '1 minute' when 2 then now()+interval '5 minutes'
   when 3 then now()+interval '30 minutes' when 4 then now()+interval '2 hours'
   else scheduled_at end,
   claim_token=null,claimed_until=null,last_error_code=p_error_code
  where id=p_job and claim_token=p_lease;
 return v_status;
end $$;
revoke all on function public.hotel_finish_notification_job(uuid,uuid,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_finish_notification_job(uuid,uuid,boolean,text) to service_role;

-- Existing immediate Paystack email delivery can acknowledge the same durable
-- job. Repeated webhooks remain safe; the unique provider idempotency key is
-- the reservation reference.
create function public.hotel_mark_notification_sent(p_reference text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_reference is null or p_reference !~ '^hotel-[a-f0-9-]{36}$' then return false;end if;
 update public.notification_jobs set status='sent',sent_at=coalesce(sent_at,now()),
  claim_token=null,claimed_until=null,last_error_code=null
 where source_reference=p_reference and template_key='reservation_confirmation'
  and status in ('queued','sent','failed');
 return found or exists(select 1 from public.notification_jobs
  where source_reference=p_reference and template_key='reservation_confirmation' and status='sent');
end $$;
revoke all on function public.hotel_mark_notification_sent(text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_mark_notification_sent(text) to service_role;
