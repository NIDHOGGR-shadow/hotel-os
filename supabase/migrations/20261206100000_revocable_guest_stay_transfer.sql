-- Cross-device stay codes are temporary read-only capabilities. Store only
-- their SHA-256 digest so an exposed database row cannot be used as a code.
create table hotel_private.guest_stay_transfer_grants (
  property_id uuid not null references public.properties(id) on delete cascade,
  token_hash text not null check (token_hash ~ '^[a-f0-9]{64}$'),
  reference text not null check (reference ~ '^hotel-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (property_id, token_hash)
);
alter table hotel_private.guest_stay_transfer_grants enable row level security;
revoke all on table hotel_private.guest_stay_transfer_grants from public, anon, authenticated, service_role;

create function public.hotel_issue_guest_stay_transfer(
  p_property uuid,p_reference text,p_token_hash text,p_expires_at timestamptz
) returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_property is null or p_reference is null
     or p_reference !~ '^hotel-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$'
     or p_expires_at is null or p_expires_at<=now()+interval '14 minutes'
     or p_expires_at>now()+interval '16 minutes'
     or not exists(select 1 from public.hotel_checkout_sessions s
       where s.property_id=p_property and s.reference=p_reference
         and s.status='verified' and s.reservation_id is not null) then
    return false;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('hotel:guest-stay-transfer:'||p_property::text||':'||p_reference,0));
  update hotel_private.guest_stay_transfer_grants set revoked_at=now()
    where property_id=p_property and reference=p_reference and revoked_at is null;
  delete from hotel_private.guest_stay_transfer_grants
    where property_id=p_property and expires_at<=now();
  insert into hotel_private.guest_stay_transfer_grants(property_id,token_hash,reference,expires_at)
    values(p_property,p_token_hash,p_reference,p_expires_at);
  return true;
end $$;

create function public.hotel_validate_guest_stay_transfer(p_property uuid,p_token_hash text)
returns text language plpgsql security definer set search_path='' as $$
declare v_reference text;
begin
  if p_property is null or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then return null; end if;
  select reference into v_reference from hotel_private.guest_stay_transfer_grants
    where property_id=p_property and token_hash=p_token_hash
      and expires_at>now() and revoked_at is null;
  return v_reference;
end $$;

create function public.hotel_revoke_guest_stay_transfer(p_property uuid,p_token_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  if p_property is null or p_token_hash is null or p_token_hash !~ '^[a-f0-9]{64}$' then return false; end if;
  update hotel_private.guest_stay_transfer_grants set revoked_at=coalesce(revoked_at,now())
    where property_id=p_property and token_hash=p_token_hash;
  return found;
end $$;

revoke all on function public.hotel_issue_guest_stay_transfer(uuid,text,text,timestamptz) from public,anon,authenticated;
revoke all on function public.hotel_validate_guest_stay_transfer(uuid,text) from public,anon,authenticated;
revoke all on function public.hotel_revoke_guest_stay_transfer(uuid,text) from public,anon,authenticated;
grant execute on function public.hotel_issue_guest_stay_transfer(uuid,text,text,timestamptz) to service_role;
grant execute on function public.hotel_validate_guest_stay_transfer(uuid,text) to service_role;
grant execute on function public.hotel_revoke_guest_stay_transfer(uuid,text) to service_role;
