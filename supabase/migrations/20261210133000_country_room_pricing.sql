begin;

create table public.hotel_room_markets (
 property_id uuid not null references public.properties(id) on delete cascade,
 country_code text not null check (country_code ~ '^[A-Z]{2}$' and country_code <> 'NG'),
 currency text not null check (currency in ('NGN','USD')),
 primary key (property_id,country_code)
);
create table public.hotel_room_market_rates (
 property_id uuid not null,
 country_code text not null,
 room_type_id uuid not null,
 nightly_rate_minor bigint not null check (nightly_rate_minor between 200 and 3333333333),
 primary key (property_id,country_code,room_type_id),
 foreign key (property_id,country_code) references public.hotel_room_markets(property_id,country_code) on delete cascade,
 foreign key (property_id,room_type_id) references public.room_types(property_id,id) on delete cascade
);
alter table public.reservations add column room_price_market text
 check (room_price_market in ('NG','INTL') or room_price_market ~ '^[A-Z]{2}$');
alter table public.hotel_room_markets enable row level security;
alter table public.hotel_room_market_rates enable row level security;
revoke all on public.hotel_room_markets,public.hotel_room_market_rates from public,anon,authenticated,service_role;

-- NG and INTL use the existing independent NGN and USD base rates.
-- A country can override an individual category in its configured currency.
create function hotel_private.room_market_nightly_rate(
 p_property uuid,p_room_type uuid,p_market text,p_currency text
) returns bigint language sql stable set search_path='' as $$
 select coalesce(r.nightly_rate_minor,
   case when p_currency='USD' then t.nightly_rate_usd_minor else t.nightly_rate_minor end)
 from public.room_types t
 left join public.hotel_room_markets m on m.property_id=t.property_id and m.country_code=p_market
 left join public.hotel_room_market_rates r on r.property_id=m.property_id and r.country_code=m.country_code
  and r.room_type_id=t.id
 where t.property_id=p_property and t.id=p_room_type and t.active
  and p_currency=case p_market when 'NG' then 'NGN' when 'INTL' then 'USD' else m.currency end;
$$;
revoke all on function hotel_private.room_market_nightly_rate(uuid,uuid,text,text) from public,anon,authenticated,service_role;

create function public.hotel_set_room_market_rate(
 p_property uuid,p_room_type uuid,p_market text,p_currency text,p_rate_minor bigint
) returns void language plpgsql security definer set search_path='' as $$
declare
 v_current_currency text;
 v_minimum bigint;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 v_minimum:=case p_currency when 'USD' then 200 when 'NGN' then 5000 end;
 if p_market is null or (p_market<>'INTL' and p_market !~ '^[A-Z]{2}$') or p_market='NG'
  or v_minimum is null or (p_market='INTL' and p_currency<>'USD') or p_rate_minor is null
  or (p_rate_minor<>0 and p_rate_minor not between v_minimum and 3333333333) then
  raise exception 'Invalid country room rate' using errcode='22023';
 end if;
 if not exists(select 1 from public.properties where id=p_property and currency='NGN') then
  raise exception 'Unsupported property currency' using errcode='22023';
 end if;
 if p_market='INTL' then
  update public.room_types set nightly_rate_usd_minor=nullif(p_rate_minor,0)
   where id=p_room_type and property_id=p_property;
  if not found then raise exception 'Room type not found' using errcode='22023';end if;
 else
  perform 1 from public.room_types where id=p_room_type and property_id=p_property for share;
  if not found then raise exception 'Room type not found' using errcode='22023';end if;
  -- All edits and quote reads use the market row as the serialization point.
  if p_rate_minor>0 then
   insert into public.hotel_room_markets(property_id,country_code,currency)
    values(p_property,p_market,p_currency) on conflict do nothing;
  end if;
  select currency into v_current_currency from public.hotel_room_markets
   where property_id=p_property and country_code=p_market for update;
  if not found then
   if p_rate_minor=0 then return;end if;
   raise exception 'Room pricing country changed' using errcode='40001';
  end if;
  if v_current_currency is distinct from p_currency then
   raise exception 'Country already has a different booking currency' using errcode='22023';
  end if;
  if p_rate_minor>0 then
   insert into public.hotel_room_market_rates(property_id,country_code,room_type_id,nightly_rate_minor)
    values(p_property,p_market,p_room_type,p_rate_minor)
    on conflict(property_id,country_code,room_type_id) do update set nightly_rate_minor=excluded.nightly_rate_minor;
  else
   delete from public.hotel_room_market_rates
    where property_id=p_property and country_code=p_market and room_type_id=p_room_type;
   delete from public.hotel_room_markets m where m.property_id=p_property and m.country_code=p_market
    and not exists(select 1 from public.hotel_room_market_rates r
      where r.property_id=m.property_id and r.country_code=m.country_code);
  end if;
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'room_type.market_rate_updated','room_type',p_room_type,
  pg_catalog.jsonb_build_object('market',p_market,'currency',p_currency,'rate_minor',nullif(p_rate_minor,0)));
end $$;
revoke all on function public.hotel_set_room_market_rate(uuid,uuid,text,text,bigint) from public,anon,authenticated,service_role;
grant execute on function public.hotel_set_room_market_rate(uuid,uuid,text,text,bigint) to authenticated;

create function public.hotel_list_room_market_rates(p_property uuid,p_room_type uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_base_rate bigint;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 select t.nightly_rate_usd_minor into v_base_rate from public.room_types t
  where t.property_id=p_property and t.id=p_room_type;
 if not found then raise exception 'Room type not found' using errcode='22023';end if;
 return pg_catalog.jsonb_build_object('internationalRateMinor',v_base_rate,
  'markets',(select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'country',m.country_code,'currency',m.currency,'rateMinor',r.nightly_rate_minor
   ) order by m.country_code),'[]'::jsonb)
   from public.hotel_room_markets m
   left join public.hotel_room_market_rates r on r.property_id=m.property_id and r.country_code=m.country_code
    and r.room_type_id=p_room_type
   where m.property_id=p_property));
end $$;
revoke all on function public.hotel_list_room_market_rates(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_room_market_rates(uuid,uuid) to authenticated;

create function hotel_private.available_room_markets(p_property uuid)
returns table(market text,currency text) language sql stable set search_path='' as $$
 select 'NG'::text,'NGN'::text
 where exists(select 1 from public.properties p where p.id=p_property and p.currency='NGN')
 union all
 select 'INTL','USD'
 where exists(select 1 from public.room_types t where t.property_id=p_property
  and t.active and t.nightly_rate_usd_minor is not null)
 union all
 select m.country_code,m.currency from public.hotel_room_markets m
 where m.property_id=p_property and exists(
  select 1 from public.hotel_room_market_rates r
  join public.room_types t on t.property_id=r.property_id and t.id=r.room_type_id and t.active
  where r.property_id=m.property_id and r.country_code=m.country_code
 );
$$;
revoke all on function hotel_private.available_room_markets(uuid) from public,anon,authenticated,service_role;

create function hotel_private.select_room_market(p_property uuid,p_requested text,p_country text)
returns table(market text,currency text) language sql stable set search_path='' as $$
 select m.market,m.currency from hotel_private.available_room_markets(p_property) m
 order by case
  when m.market=p_requested then 1
  when m.market=p_country then 2
  when m.market='INTL' then 3
  when m.market='NG' then 4
  else 5 end,m.market limit 1;
$$;
revoke all on function hotel_private.select_room_market(uuid,text,text) from public,anon,authenticated,service_role;

create function public.hotel_public_room_market(p_property uuid,p_requested text,p_country text)
returns jsonb language sql stable security definer set search_path='' as $$
 select pg_catalog.jsonb_build_object('market',selected.market,'currency',selected.currency,
  'options',(select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('market',m.market,'currency',m.currency)
    order by case m.market when 'NG' then 1 when 'INTL' then 2 else 3 end,m.market)
   from hotel_private.available_room_markets(p_property) m),
  'rates',(select coalesce(pg_catalog.jsonb_object_agg(rate.id,rate.amount),'{}'::jsonb)
   from (select t.id,hotel_private.room_market_nightly_rate(p_property,t.id,selected.market,selected.currency) amount
     from public.room_types t where t.property_id=p_property and t.active
     order by t.nightly_rate_minor,t.name limit 100) rate
   where rate.amount>0))
 from hotel_private.select_room_market(p_property,p_requested,p_country) selected;
$$;
revoke all on function public.hotel_public_room_market(uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_public_room_market(uuid,text,text) to service_role;

create function public.hotel_public_room_market_availability(
 p_property uuid,p_check_in date,p_check_out date,p_guests integer,p_market text,p_country text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_market text;
 v_currency text;
 v_rooms jsonb;
begin
 select m.market,m.currency into v_market,v_currency from hotel_private.select_room_market(p_property,p_market,p_country) m;
 if not found or (p_market is not null and v_market<>p_market) then
  raise exception 'Room price changed' using errcode='P0001';
 end if;
 select coalesce(pg_catalog.jsonb_agg(to_jsonb(r) order by r.nightly_rate_minor,r.name),'[]'::jsonb) into v_rooms
 from (
  select a.id,a.name,a.capacity,a.available_rooms,
   hotel_private.room_market_nightly_rate(p_property,a.id,v_market,v_currency) nightly_rate_minor
  from public.hotel_public_availability(p_property,p_check_in,p_check_out,p_guests) a
 ) r where r.nightly_rate_minor>0;
 return pg_catalog.jsonb_build_object('market',v_market,'currency',v_currency,'rooms',v_rooms);
end $$;
revoke all on function public.hotel_public_room_market_availability(uuid,date,date,integer,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.hotel_public_room_market_availability(uuid,date,date,integer,text,text) to service_role;

CREATE FUNCTION hotel_private.create_market_room_checkout(p_property uuid, p_room_type uuid, p_check_in date, p_check_out date, p_guests integer, p_name text, p_email text, p_phone text, p_reference text, p_currency text,p_market text)
 RETURNS TABLE(reference text, amount_minor bigint, currency text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rate bigint; v_capacity integer; v_currency text;
  v_room uuid;v_guest uuid;v_reservation uuid;v_amount bigint;
begin
  if p_property is null or p_room_type is null or p_check_in is null or p_check_out is null
    or p_check_out <= p_check_in
    or p_check_out > p_check_in + 30 or p_guests<1 or p_guests>8
    or p_name is null or length(btrim(p_name)) not between 2 and 140
    or p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
    or p_reference !~ '^hotel-[a-f0-9-]{36}$'
    or length(coalesce(p_phone,''))>25 then
    raise exception 'Invalid checkout input' using errcode='22023';
  end if;
  if p_check_in < hotel_private.property_booking_today(p_property) then raise exception 'Invalid hotel-local stay dates' using errcode='22023';end if;
  select p.currency into v_currency from public.properties p where p.id=p_property;
  if v_currency is distinct from 'NGN' or p_currency is null or p_currency not in ('NGN','USD') then raise exception 'Unsupported property currency' using errcode='22023'; end if;
  select case
    when p_market is not null then hotel_private.room_market_nightly_rate(p_property,p_room_type,p_market,p_currency)
    when p_currency='USD' then t.nightly_rate_usd_minor
    else t.nightly_rate_minor end,t.capacity into v_rate,v_capacity from public.room_types t
   where t.id=p_room_type and t.property_id=p_property and t.active=true;
  if v_rate is null or v_rate<=0 or p_guests>v_capacity then
    raise exception 'Room type unavailable' using errcode='22023';
  end if;

  -- Release expired unpaid holds using the same lock order as the payment webhook.
  perform public.hotel_expire_checkout_holds(p_property,250);

  select r.id into v_room from public.rooms r
   where r.property_id=p_property and r.room_type_id=p_room_type
     and r.active=true
     and not exists(
      select 1 from public.reservations b
       where b.room_id=r.id and b.status in ('payment_pending','confirmed','checked_in')
         and b.check_in<p_check_out and b.check_out>p_check_in
     )
   order by r.room_number
   for update of r skip locked
   limit 1;
  if v_room is null then
    raise exception 'No available room for these dates' using errcode='P0001';
  end if;
  v_amount:=v_rate*(p_check_out-p_check_in);
  if v_amount<=0 or v_amount>100000000000 or (p_currency='USD' and v_amount<200) then
    raise exception 'Invalid room charge' using errcode='22023';
  end if;
  insert into public.guests(property_id,full_name,email,phone)
    values(p_property,btrim(p_name),lower(btrim(p_email)),nullif(btrim(coalesce(p_phone,'')),''))
    returning id into v_guest;
  insert into public.reservations(
    property_id,guest_id,room_type_id,room_id,check_in,check_out,status,
    nightly_rate_minor,total_minor,currency,request_key,room_price_market
  ) values(
    p_property,v_guest,p_room_type,v_room,p_check_in,p_check_out,'payment_pending',
    v_rate,v_amount,p_currency,gen_random_uuid(),p_market
  ) returning id into v_reservation;
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency)
    values(p_reference,p_property,v_reservation,v_amount,p_currency);
  return query select p_reference,v_amount,p_currency;
end $function$;

revoke all on function hotel_private.create_market_room_checkout(uuid,uuid,date,date,integer,text,text,text,text,text,text)
 from public,anon,authenticated,service_role;

create or replace function hotel_private.create_room_checkout(
 p_property uuid,p_room_type uuid,p_check_in date,p_check_out date,p_guests integer,
 p_name text,p_email text,p_phone text,p_reference text,p_currency text
) returns table(reference text,amount_minor bigint,currency text)
language sql security definer set search_path='' as $$
 select * from hotel_private.create_market_room_checkout(p_property,p_room_type,p_check_in,p_check_out,p_guests,
  p_name,p_email,p_phone,p_reference,p_currency,null);
$$;

create function public.hotel_create_market_quoted_checkout(
 p_property uuid,p_room_type uuid,p_check_in date,p_check_out date,p_guests integer,
 p_name text,p_email text,p_phone text,p_reference text,p_quoted_rate_minor bigint,
 p_market text,p_quoted_currency text
) returns table(reference text,amount_minor bigint,currency text)
language plpgsql security definer set search_path='' as $$
declare
 v_rate bigint;
begin
 perform 1 from public.room_types where property_id=p_property and id=p_room_type and active for share;
 if not found then raise exception 'Room price changed' using errcode='P0001';end if;
 if p_market not in ('NG','INTL') then
  perform 1 from public.hotel_room_markets
   where property_id=p_property and country_code=p_market for share;
 end if;
 v_rate:=hotel_private.room_market_nightly_rate(p_property,p_room_type,p_market,p_quoted_currency);
 if v_rate is null or p_quoted_rate_minor is distinct from v_rate then
  raise exception 'Room price changed' using errcode='P0001';
 end if;
 return query select * from hotel_private.create_market_room_checkout(
  p_property,p_room_type,p_check_in,p_check_out,p_guests,p_name,p_email,p_phone,
  p_reference,p_quoted_currency,p_market
 );
end $$;
revoke all on function public.hotel_create_market_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint,text,text)
 from public,anon,authenticated,service_role;
grant execute on function public.hotel_create_market_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint,text,text) to service_role;

create or replace function hotel_private.request_reservation_change(
 p_property uuid,p_reservation uuid,p_request_key uuid,p_kind text,p_reason text,
 p_replacement_check_in date,p_replacement_check_out date,p_actor uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_booking public.reservations%rowtype;
 v_existing public.reservation_change_requests%rowtype;
 v_policy public.reservation_change_policies%rowtype;
 v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
 v_now timestamptz:=clock_timestamp();v_arrival timestamptz;v_expiry timestamptz;v_cutoff integer;
 v_rate bigint;v_total bigint;v_refund bigint:=0;
begin
 if p_reservation is null or p_request_key is null or p_kind is null or p_kind not in ('cancel','reschedule','no_show') or
    p_reason is null or length(btrim(p_reason)) not between 10 and 1000 or
    (p_kind='reschedule' and (p_replacement_check_in is null or p_replacement_check_out is null or p_replacement_check_out<=p_replacement_check_in or p_replacement_check_out-p_replacement_check_in>30)) or
    (p_kind<>'reschedule' and (p_replacement_check_in is not null or p_replacement_check_out is not null)) then
   raise exception 'Invalid reservation change request' using errcode='22023';
 end if;
 select * into v_booking from public.reservations where property_id=p_property and id=p_reservation for update;
 if not found then raise exception 'Reservation not found' using errcode='22023';end if;
 select * into v_existing from public.reservation_change_requests where property_id=p_property and id=p_request_key;
 if found then
  if v_existing.reservation_id is distinct from p_reservation or v_existing.requested_by is distinct from p_actor or
     v_existing.kind is distinct from p_kind or v_existing.reason is distinct from btrim(p_reason) or
     v_existing.replacement_check_in is distinct from p_replacement_check_in or v_existing.replacement_check_out is distinct from p_replacement_check_out then
   raise exception 'Conflicting reservation request key' using errcode='23505';
  end if;
  return p_request_key;
 end if;
 if v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency not in ('NGN','USD') then
  raise exception 'Only a confirmed reservation in a supported currency can be changed' using errcode='22023';
 end if;
 select * into v_snapshot from hotel_private.reservation_policy_snapshots where property_id=p_property and reservation_id=p_reservation;
 if not found then raise exception 'No original policy snapshot; manual review required' using errcode='22023';end if;
 select * into strict v_policy from public.reservation_change_policies where property_id=p_property and version=v_snapshot.policy_version;
 v_now:=clock_timestamp();
 v_arrival:=(v_booking.check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone;
 if p_kind='no_show' then
  if v_now<v_arrival then raise exception 'Cannot request no-show before scheduled arrival' using errcode='22023';end if;
  v_expiry:=v_now+make_interval(mins=>v_policy.response_minutes);
 else
  v_cutoff:=case when p_kind='cancel' then v_policy.cancellation_notice_minutes else v_policy.reschedule_notice_minutes end;
  if v_now>v_arrival-make_interval(mins=>v_cutoff) or v_now>=v_arrival then
   raise exception 'Outside the original reservation change window' using errcode='22023';
  end if;
  v_expiry:=least(v_arrival,v_now+make_interval(mins=>v_policy.response_minutes));
 end if;
 if p_kind='reschedule' then
  if p_replacement_check_in<(v_now at time zone v_snapshot.property_timezone)::date or
     (p_replacement_check_in=v_booking.check_in and p_replacement_check_out=v_booking.check_out) or
     (p_replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
   raise exception 'Invalid replacement stay' using errcode='22023';
  end if;
  select case when v_booking.room_price_market is not null then
    hotel_private.room_market_nightly_rate(p_property,v_booking.room_type_id,v_booking.room_price_market,v_booking.currency)
   when v_booking.currency='USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate is null or v_rate<=0 or v_rate>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
  v_total:=v_rate*(p_replacement_check_out-p_replacement_check_in);
  if v_total>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
 elsif p_kind='cancel' then
  -- Booked-price policy estimate, NOT a captured-payment refund entitlement.
  v_refund:=floor(v_booking.total_minor::numeric*v_policy.cancellation_refund_bps/10000)::bigint;
 end if;
 update public.reservation_change_requests set status='expired',outcome_reason='Response deadline elapsed'
  where property_id=p_property and reservation_id=p_reservation and status='pending' and expires_at<=v_now;
 if exists(select 1 from public.reservation_change_requests where property_id=p_property and reservation_id=p_reservation and status in ('pending','executing')) then
  raise exception 'A reservation change already awaits review' using errcode='23505';
 end if;
 insert into public.reservation_change_requests(property_id,id,reservation_id,policy_version,requested_by,kind,reason,
 original_room_id,original_check_in,original_check_out,original_rate_minor,original_total_minor,original_updated_at,
 replacement_check_in,replacement_check_out,replacement_rate_minor,replacement_total_minor,refund_estimate_minor,financial_review_required,created_at,expires_at,currency)
 values(p_property,p_request_key,p_reservation,v_snapshot.policy_version,p_actor,p_kind,btrim(p_reason),
 v_booking.room_id,v_booking.check_in,v_booking.check_out,v_booking.nightly_rate_minor,v_booking.total_minor,v_booking.updated_at,
 p_replacement_check_in,p_replacement_check_out,v_rate,v_total,v_refund,
 (p_kind in ('cancel','no_show') and v_booking.total_minor>0) or (p_kind='reschedule' and v_total<>v_booking.total_minor),
 v_now,v_expiry,v_booking.currency);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,p_actor,'reservation.change_requested','reservation',p_reservation,jsonb_build_object('request_id',p_request_key,'source',case when p_actor is null then 'guest_checkout' else 'staff' end,'kind',p_kind,'policy_version',v_snapshot.policy_version,'expires_at',v_expiry));
 return p_request_key;
end $$;
revoke all on function hotel_private.request_reservation_change(uuid,uuid,uuid,text,text,date,date,uuid)
 from public,anon,authenticated,service_role;

create or replace function public.hotel_decide_reservation_change_before_guest_price_consent(
 p_property uuid,p_request uuid,p_approve boolean,p_note text
) returns text language plpgsql security definer set search_path='' as $$
declare
 v_request public.reservation_change_requests%rowtype;v_booking public.reservations%rowtype;
 v_reservation uuid;v_room uuid;v_rate bigint;v_now timestamptz;
 v_policy public.reservation_change_policies%rowtype;v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
 v_outcome text;v_reason text;v_decision text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_request is null or p_approve is null or p_note is null or length(btrim(p_note)) not between 10 and 1000 then raise exception 'Invalid reservation decision' using errcode='22023';end if;
 v_decision:=case when p_approve then 'approve' else 'decline' end;
 select reservation_id into v_reservation from public.reservation_change_requests where property_id=p_property and id=p_request;
 if not found then raise exception 'Reservation change request not found' using errcode='22023';end if;
 select * into strict v_booking from public.reservations where property_id=p_property and id=v_reservation for update;
 select * into strict v_request from public.reservation_change_requests where property_id=p_property and id=p_request for update;
 if v_request.status<>'pending' then
  if v_request.status='expired' then return 'expired';end if;
  if v_request.decision=v_decision and v_request.decision_note=btrim(p_note) then return v_request.status;end if;
  raise exception 'Reservation decision already recorded' using errcode='23505';
 end if;
 v_now:=clock_timestamp();
 if v_now>=v_request.expires_at then
  update public.reservation_change_requests set status='expired',outcome_reason='Response deadline elapsed' where property_id=p_property and id=p_request;
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,auth.uid(),'reservation.change_expired','reservation',v_reservation,jsonb_build_object('request_id',p_request));
  return 'expired';
 end if;
 if not p_approve then
  v_outcome:='declined';v_reason:='Hotel declined request';
 elsif v_booking.status<>'confirmed' or v_booking.updated_at is distinct from v_request.original_updated_at or
       v_booking.room_id is distinct from v_request.original_room_id or v_booking.check_in<>v_request.original_check_in or v_booking.check_out<>v_request.original_check_out or
       v_booking.total_minor<>v_request.original_total_minor or v_booking.nightly_rate_minor<>v_request.original_rate_minor or v_booking.currency is distinct from v_request.currency then
  v_outcome:='review_required';v_reason:='Original reservation changed';
 elsif v_request.kind in ('cancel','no_show') and exists(
  select 1 from public.hotel_checkout_sessions s join public.hotel_receipt_redemptions d
    on d.reference=s.reference and d.property_id=s.property_id
  where s.property_id=p_property and s.reservation_id=v_reservation
 ) then
  v_outcome:='review_required';v_reason:='Receipt already redeemed; manual review required';
 elsif v_request.kind='reschedule' then
  select * into strict v_snapshot from hotel_private.reservation_policy_snapshots where property_id=p_property and reservation_id=v_reservation;
  select * into strict v_policy from public.reservation_change_policies where property_id=p_property and version=v_request.policy_version;
  if (v_request.replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
   v_outcome:='review_required';v_reason:='Replacement arrival has passed';
  else
   select case when v_booking.room_price_market is not null then
    hotel_private.room_market_nightly_rate(p_property,v_booking.room_type_id,v_booking.room_price_market,v_request.currency)
   when v_request.currency='USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types where property_id=p_property and id=v_booking.room_type_id and active for share;
   if not found or v_rate is distinct from v_request.replacement_rate_minor then
    v_outcome:='review_required';v_reason:='Replacement price changed';
   elsif v_request.replacement_total_minor<>v_booking.total_minor then
    v_outcome:='review_required';v_reason:='Price difference requires separate financial approval';
   else
    select r.id into v_room from public.rooms r
    where r.property_id=p_property and r.room_type_id=v_booking.room_type_id and r.active and r.condition<>'maintenance'
      and not exists(select 1 from public.reservations b where b.property_id=p_property and b.room_id=r.id and b.id<>v_reservation
        and b.status in ('payment_pending','confirmed','checked_in') and b.check_in<v_request.replacement_check_out and b.check_out>v_request.replacement_check_in)
    order by (r.id=v_booking.room_id) desc,r.room_number for update of r skip locked limit 1;
    if v_room is null then v_outcome:='review_required';v_reason:='Replacement room unavailable';end if;
   end if;
  end if;
 end if;
 if v_outcome is null then
  -- This subtransaction rolls back the executing claim and any booking update
  -- on a real exclusion/unique conflict. The old stay is never released first.
  begin
   update public.reservation_change_requests set status='executing',decision='approve',decided_by=auth.uid(),decided_at=v_now,
       decision_note=btrim(p_note),replacement_room_id=v_room where property_id=p_property and id=p_request;
   if v_request.kind='reschedule' then
    update public.reservations set room_id=v_room,check_in=v_request.replacement_check_in,check_out=v_request.replacement_check_out,
      nightly_rate_minor=v_request.replacement_rate_minor,updated_at=clock_timestamp() where property_id=p_property and id=v_reservation;
   else
    update public.reservations set status=case when v_request.kind='cancel' then 'cancelled' else 'no_show' end,updated_at=clock_timestamp()
      where property_id=p_property and id=v_reservation;
   end if;
   update public.reservation_change_requests set status='executed',executed_at=clock_timestamp(),outcome_reason='Approved reservation change applied'
      where property_id=p_property and id=p_request;
   v_outcome:='executed';v_reason:='Approved reservation change applied';
  exception when exclusion_violation or unique_violation then
   v_outcome:='review_required';v_reason:='Replacement inventory conflict';
  end;
 end if;
 if v_outcome<>'executed' then
  update public.reservation_change_requests set status=v_outcome,decision=v_decision,decided_by=auth.uid(),decided_at=v_now,
      decision_note=btrim(p_note),outcome_reason=v_reason where property_id=p_property and id=p_request;
 end if;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'reservation.change_decided','reservation',v_reservation,jsonb_build_object('request_id',p_request,'decision',v_decision,'status',v_outcome,'outcome',v_reason,'refund_automatic',false,'financial_review_required',v_request.financial_review_required));
 return v_outcome;
end $$;
create or replace function public.hotel_quote_guest_reschedule(
  p_property uuid,p_reference text,p_replacement_check_in date,p_replacement_check_out date
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_reservation uuid;v_booking public.reservations%rowtype;
  v_snapshot hotel_private.reservation_policy_snapshots%rowtype;
  v_policy public.reservation_change_policies%rowtype;
  v_now timestamptz:=clock_timestamp();v_arrival timestamptz;v_cutoff integer;
  v_rate bigint;v_nights integer;v_total bigint;
begin
  if p_property is null or p_reference is null
     or p_reference !~ '^hotel-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or p_replacement_check_in is null or p_replacement_check_out is null
     or p_replacement_check_out<=p_replacement_check_in
     or p_replacement_check_out-p_replacement_check_in>30 then
    raise exception 'Invalid replacement quote request' using errcode='22023';
  end if;
  select reservation_id into v_reservation from public.hotel_checkout_sessions
    where property_id=p_property and reference=p_reference and status='verified';
  if v_reservation is null then raise exception 'Stay unavailable' using errcode='42501';end if;
  select * into v_booking from public.reservations where property_id=p_property and id=v_reservation;
  if not found or v_booking.status<>'confirmed' or v_booking.room_id is null or v_booking.currency not in ('NGN','USD') then
    raise exception 'Only a confirmed reservation in a supported currency can be rescheduled' using errcode='22023';
  end if;
  select * into v_snapshot from hotel_private.reservation_policy_snapshots
    where property_id=p_property and reservation_id=v_reservation;
  if not found then raise exception 'No original policy snapshot; manual review required' using errcode='22023';end if;
  select * into strict v_policy from public.reservation_change_policies
    where property_id=p_property and version=v_snapshot.policy_version;
  v_arrival:=(v_booking.check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone;
  v_cutoff:=v_policy.reschedule_notice_minutes;
  if v_now>v_arrival-make_interval(mins=>v_cutoff) or v_now>=v_arrival then
    raise exception 'Outside the original reservation change window' using errcode='22023';
  end if;
  if p_replacement_check_in<(v_now at time zone v_snapshot.property_timezone)::date
     or (p_replacement_check_in=v_booking.check_in and p_replacement_check_out=v_booking.check_out)
     or (p_replacement_check_in+v_policy.arrival_time) at time zone v_snapshot.property_timezone<=v_now then
    raise exception 'Invalid replacement stay' using errcode='22023';
  end if;
  select case when v_booking.room_price_market is not null then
    hotel_private.room_market_nightly_rate(p_property,v_booking.room_type_id,v_booking.room_price_market,v_booking.currency)
   when v_booking.currency='USD' then nightly_rate_usd_minor else nightly_rate_minor end into v_rate from public.room_types
    where property_id=p_property and id=v_booking.room_type_id and active;
  if not found or v_rate is null or v_rate<=0 or v_rate>100000000000 then
    raise exception 'Replacement quote unavailable' using errcode='22023';
  end if;
  v_nights:=p_replacement_check_out-p_replacement_check_in;
  v_total:=v_rate*v_nights;
  if v_total>100000000000 then raise exception 'Replacement quote unavailable' using errcode='22023';end if;
  return jsonb_build_object(
    'currency',v_booking.currency,'originalTotalMinor',v_booking.total_minor,
    'replacementTotalMinor',v_total,'differenceMinor',v_total-v_booking.total_minor,
    'nightlyRateMinor',v_rate,'nights',v_nights
  );
end $$;
revoke all on function public.hotel_quote_guest_reschedule(uuid,text,date,date)
  from public,anon,authenticated,service_role;
grant execute on function public.hotel_quote_guest_reschedule(uuid,text,date,date) to service_role;

commit;
