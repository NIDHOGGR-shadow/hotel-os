begin;

create table hotel_private.daily_closes (
  property_id uuid not null references public.properties(id),
  business_day date not null,
  snapshot jsonb not null,
  fingerprint text not null,
  note text not null check (length(note) between 10 and 1000),
  closed_by uuid not null references auth.users(id),
  closed_at timestamptz not null default now(),
  primary key (property_id,business_day)
);
alter table hotel_private.daily_closes enable row level security;
revoke all on hotel_private.daily_closes from public,anon,authenticated,service_role;

create function hotel_private.daily_report_fingerprint(p_report jsonb)
returns text language sql immutable strict set search_path='' as $$
  select pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    (p_report - 'generatedAt' - 'today')::text,'UTF8')), 'hex');
$$;
revoke all on function hotel_private.daily_report_fingerprint(jsonb) from public,anon,authenticated,service_role;

create function public.hotel_daily_close_state(p_property uuid,p_day date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_close hotel_private.daily_closes%rowtype;
  v_report jsonb;
begin
  if not public.has_staff_role(p_property,array['owner','manager']) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if not exists(select 1 from public.property_features where property_id=p_property and feature='reporting' and enabled) then
    raise exception 'Reporting disabled' using errcode='42501';
  end if;
  select * into v_close from hotel_private.daily_closes where property_id=p_property and business_day=p_day;
  if found then
    return pg_catalog.jsonb_build_object('report',v_close.snapshot,'closedAt',v_close.closed_at,'note',v_close.note);
  end if;
  v_report:=public.hotel_daily_reconciliation(p_property,p_day);
  return pg_catalog.jsonb_build_object('report',v_report,'closedAt',null,'fingerprint',hotel_private.daily_report_fingerprint(v_report));
end;
$$;
revoke all on function public.hotel_daily_close_state(uuid,date) from public,anon,authenticated,service_role;
grant execute on function public.hotel_daily_close_state(uuid,date) to authenticated;

create function public.hotel_record_daily_close(p_property uuid,p_day date,p_fingerprint text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_close hotel_private.daily_closes%rowtype;
  v_report jsonb;
  v_note text:=btrim(p_note);
begin
  if not public.has_staff_role(p_property,array['owner','manager']) then
    raise exception 'Forbidden' using errcode='42501';
  end if;
  if not exists(select 1 from public.property_features where property_id=p_property and feature='reporting' and enabled) then
    raise exception 'Reporting disabled' using errcode='42501';
  end if;
  if p_day is null or p_fingerprint is null or p_fingerprint !~ '^[0-9a-f]{64}$'
     or v_note is null or length(v_note) not between 10 and 1000 then
    raise exception 'Invalid day close review' using errcode='22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel_daily_close:'||p_property||':'||p_day,0));
  select * into v_close from hotel_private.daily_closes where property_id=p_property and business_day=p_day;
  if found then
    if v_close.fingerprint<>p_fingerprint or v_close.note<>v_note then
      raise exception 'This day has already been closed' using errcode='40001';
    end if;
  else
    v_report:=public.hotel_daily_reconciliation(p_property,p_day);
    if p_day>=(v_report->>'today')::date then
      raise exception 'Close the day after it ends in the hotel time zone' using errcode='22023';
    end if;
    if hotel_private.daily_report_fingerprint(v_report)<>p_fingerprint then
      raise exception 'Daily records changed before close' using errcode='40001';
    end if;
    insert into hotel_private.daily_closes(property_id,business_day,snapshot,fingerprint,note,closed_by)
    values(p_property,p_day,v_report,p_fingerprint,v_note,auth.uid()) returning * into v_close;
    insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
    values(p_property,auth.uid(),'finance.day_closed','daily_close',pg_catalog.jsonb_build_object('day',p_day,'fingerprint',p_fingerprint));
  end if;
  return pg_catalog.jsonb_build_object('report',v_close.snapshot,'closedAt',v_close.closed_at,'note',v_close.note);
end;
$$;
revoke all on function public.hotel_record_daily_close(uuid,date,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_record_daily_close(uuid,date,text,text) to authenticated;

commit;
