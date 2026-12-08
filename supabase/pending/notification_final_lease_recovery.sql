-- Forward migration body for the backend reservation-confirmation queue only.
-- Agent 05: do not apply to the alternate notification_deliveries queue.
-- Requires 20261207180000_reservation_email_outbox.sql.
create or replace function public.hotel_claim_notification_jobs(p_limit integer,p_reference text default null)
returns table(job_id uuid,lease_token uuid,reference text,amount_minor bigint,currency text,recipient text)
language plpgsql security definer set search_path='' as $$
begin
 if p_limit is null or p_limit<1 or p_limit>25 or
   (p_reference is not null and p_reference !~ '^hotel-[a-f0-9-]{36}$') then
  raise exception 'Invalid notification claim' using errcode='22023';
 end if;
 -- A worker can disappear after its last claim without calling finish.
 -- Expire exhausted leases before selecting new work. A final unknown
 -- provider outcome is reviewable, not proof that delivery failed.
 with exhausted as (
  select n.id from public.notification_jobs n
  where n.channel='email' and n.template_key='reservation_confirmation'
   and n.status='queued' and n.attempt_count>=5
   and n.scheduled_at<=now()
   and (n.claimed_until is null or n.claimed_until<=now())
   and (p_reference is null or n.source_reference=p_reference)
  order by n.scheduled_at,n.id
  for update of n skip locked limit p_limit
 )
 update public.notification_jobs n set status='failed',claim_token=null,
  claimed_until=null,last_error_code='queue_unavailable'
 from exhausted e where n.id=e.id;
 return query
 with candidates as (
  select n.id from public.notification_jobs n
   join public.hotel_checkout_sessions s on s.reference=n.source_reference
    and s.reservation_id=n.reservation_id and s.status='verified'
   join public.reservations r on r.id=n.reservation_id and r.property_id=n.property_id
    and r.status='confirmed' and r.total_minor>0
   join public.guests g on g.id=r.guest_id and g.property_id=r.property_id and g.email is not null
   where n.channel='email' and n.template_key='reservation_confirmation' and n.status='queued'
    and n.attempt_count<5 and n.scheduled_at<=now() and (n.claimed_until is null or n.claimed_until<=now())
    and (p_reference is null or n.source_reference=p_reference)
   order by n.scheduled_at,n.id
   for update of n skip locked limit p_limit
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
