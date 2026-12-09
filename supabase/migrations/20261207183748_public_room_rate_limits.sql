-- Bound unauthenticated reads and room-checkout initialization per client IP.
-- Only keyed hashes are stored; the source IP is never persisted.
create table hotel_private.public_room_rate_limits (
  property_id uuid not null references public.properties(id) on delete cascade,
  scope text not null check (scope in ('availability','checkout')),
  subject_key text not null check (subject_key ~ '^[a-f0-9]{64}$'),
  bucket_start timestamptz not null,
  hits integer not null check (hits > 0),
  primary key(property_id,scope,subject_key)
);
alter table hotel_private.public_room_rate_limits enable row level security;
revoke all on table hotel_private.public_room_rate_limits from public,anon,authenticated,service_role;
create index public_room_rate_limits_bucket_idx
  on hotel_private.public_room_rate_limits(bucket_start);

create function public.hotel_consume_public_room_rate_limit(
  p_property uuid,p_scope text,p_subject_key text
) returns boolean language plpgsql security definer set search_path='' as $$
declare
  v_limit integer;
  v_bucket timestamptz;
  v_hits integer;
begin
  if p_property is null or p_scope is null or p_scope not in ('availability','checkout')
     or p_subject_key is null or p_subject_key !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid public rate limit key' using errcode='22023';
  end if;
  v_limit:=case p_scope when 'availability' then 120 else 10 end;
  v_bucket:=pg_catalog.date_trunc('hour',pg_catalog.now() at time zone 'UTC') at time zone 'UTC';

  delete from hotel_private.public_room_rate_limits
   where ctid in (
    select stale.ctid from hotel_private.public_room_rate_limits stale
     where stale.bucket_start<v_bucket-interval '1 hour'
     order by stale.bucket_start limit 100
   );

  insert into hotel_private.public_room_rate_limits as quota(
    property_id,scope,subject_key,bucket_start,hits
  ) values(p_property,p_scope,p_subject_key,v_bucket,1)
  on conflict(property_id,scope,subject_key)
  do update set
    hits=case when quota.bucket_start<excluded.bucket_start then 1 else quota.hits+1 end,
    bucket_start=case when quota.bucket_start<excluded.bucket_start then excluded.bucket_start else quota.bucket_start end
  where quota.bucket_start<excluded.bucket_start or quota.hits<v_limit
  returning hits into v_hits;

  if not found then
    raise exception 'Public request rate exceeded' using errcode='P0001',
      detail=pg_catalog.ceil(extract(epoch from (v_bucket+interval '1 hour'-pg_catalog.now())))::text;
  end if;
  return true;
end;
$$;
revoke all on function public.hotel_consume_public_room_rate_limit(uuid,text,text)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_consume_public_room_rate_limit(uuid,text,text) to service_role;
