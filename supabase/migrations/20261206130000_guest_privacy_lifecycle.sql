-- Accountless guest privacy lifecycle. The verified checkout reference proves the
-- same-tab guest context; temporary transfer codes deliberately cannot call these RPCs.
create table hotel_private.guest_contact_preferences (
  property_id uuid not null references public.properties(id) on delete cascade,
  guest_id uuid not null,
  marketing boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (property_id,guest_id),
  foreign key (property_id,guest_id) references public.guests(property_id,id) on delete cascade
);

create table hotel_private.guest_privacy_requests (
  id uuid primary key,
  property_id uuid not null references public.properties(id) on delete cascade,
  reservation_id uuid not null,
  guest_id uuid not null,
  kind text not null check (kind in ('contact_change','data_access','data_erasure')),
  requested_email text,
  requested_phone text,
  status text not null default 'open' check (status in ('open','in_progress','completed','declined')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  foreign key (property_id,reservation_id) references public.reservations(property_id,id) on delete cascade,
  foreign key (property_id,guest_id) references public.guests(property_id,id) on delete cascade,
  check ((kind='contact_change' and (requested_email is not null or requested_phone is not null))
    or (kind<>'contact_change' and requested_email is null and requested_phone is null))
);
create unique index guest_one_open_privacy_request
  on hotel_private.guest_privacy_requests(property_id,guest_id,kind)
  where status in ('open','in_progress');

alter table hotel_private.guest_contact_preferences enable row level security;
alter table hotel_private.guest_privacy_requests enable row level security;
revoke all on table hotel_private.guest_contact_preferences from public,anon,authenticated,service_role;
revoke all on table hotel_private.guest_privacy_requests from public,anon,authenticated,service_role;

create function public.hotel_guest_for_verified_reference(p_property uuid,p_reference text)
returns table(reservation_id uuid,guest_id uuid) language sql stable security definer set search_path='' as $$
  select r.id,r.guest_id from public.hotel_checkout_sessions c
  join public.reservations r on r.property_id=c.property_id and r.id=c.reservation_id
  where c.property_id=p_property and c.reference=p_reference and c.status='verified'
$$;
revoke all on function public.hotel_guest_for_verified_reference(uuid,text) from public,anon,authenticated,service_role;

create function public.hotel_get_guest_contact_consent(p_property uuid,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_guest uuid;
begin
 select x.guest_id into v_guest from public.hotel_guest_for_verified_reference(p_property,p_reference) x;
 if v_guest is null then raise exception 'Stay unavailable' using errcode='42501';end if;
 return jsonb_build_object('marketing',coalesce((select p.marketing from hotel_private.guest_contact_preferences p
   where p.property_id=p_property and p.guest_id=v_guest),false));
end $$;

create function public.hotel_set_guest_contact_consent(p_property uuid,p_reference text,p_marketing boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_guest uuid;
begin
 if p_marketing is null then raise exception 'Invalid contact preference' using errcode='22023';end if;
 select x.guest_id into v_guest from public.hotel_guest_for_verified_reference(p_property,p_reference) x;
 if v_guest is null then raise exception 'Stay unavailable' using errcode='42501';end if;
 insert into hotel_private.guest_contact_preferences(property_id,guest_id,marketing)
 values(p_property,v_guest,p_marketing)
 on conflict(property_id,guest_id) do update set marketing=excluded.marketing,updated_at=now();
 insert into public.audit_events(property_id,action,entity_type,entity_id,details)
 values(p_property,'guest.contact_consent_changed','guest',v_guest,jsonb_build_object('marketing',p_marketing));
 return true;
end $$;

create function public.hotel_request_guest_privacy_action(
 p_property uuid,p_reference text,p_request uuid,p_kind text,p_email text default null,p_phone text default null
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_reservation uuid;v_guest uuid;v_existing hotel_private.guest_privacy_requests%rowtype;
begin
 if p_request is null or p_kind not in ('contact_change','data_access','data_erasure')
    or (p_kind='contact_change' and p_email is null and p_phone is null)
    or (p_kind<>'contact_change' and (p_email is not null or p_phone is not null))
    or (p_email is not null and (length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
    or (p_phone is not null and (length(p_phone)<7 or length(p_phone)>25 or p_phone !~ '^\+?[0-9][0-9 ()-]+$')) then
  raise exception 'Invalid privacy request' using errcode='22023';
 end if;
 select x.reservation_id,x.guest_id into v_reservation,v_guest
 from public.hotel_guest_for_verified_reference(p_property,p_reference) x;
 if v_guest is null then raise exception 'Stay unavailable' using errcode='42501';end if;
 select * into v_existing from hotel_private.guest_privacy_requests where id=p_request;
 if found then
  if v_existing.property_id<>p_property or v_existing.guest_id<>v_guest or v_existing.kind<>p_kind
     or v_existing.requested_email is distinct from p_email or v_existing.requested_phone is distinct from p_phone then
   raise exception 'Conflicting privacy request' using errcode='23505';
  end if;
  return v_existing.id;
 end if;
 insert into hotel_private.guest_privacy_requests(id,property_id,reservation_id,guest_id,kind,requested_email,requested_phone)
 values(p_request,p_property,v_reservation,v_guest,p_kind,lower(p_email),p_phone);
 insert into public.audit_events(property_id,action,entity_type,entity_id,details)
 values(p_property,'guest.privacy_requested','guest',v_guest,jsonb_build_object('request_id',p_request,'kind',p_kind));
 return p_request;
end $$;

create function public.hotel_list_guest_privacy_requests(p_property uuid)
returns table(id uuid,reservation_id uuid,kind text,status text,created_at timestamptz,requested_email text,requested_phone text)
language plpgsql security definer set search_path='' as $$
declare v_can_decide boolean;
begin
 if not public.has_staff_role(p_property,array['owner','manager','front_desk']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 select public.has_staff_role(p_property,array['owner','manager']) into v_can_decide;
 return query select r.id,r.reservation_id,r.kind,r.status,r.created_at,
  case when v_can_decide then r.requested_email else null end,
  case when v_can_decide then r.requested_phone else null end
 from hotel_private.guest_privacy_requests r where r.property_id=p_property
 order by r.created_at desc limit 100;
end $$;

create function public.hotel_decide_guest_privacy_request(p_property uuid,p_request uuid,p_status text)
returns text language plpgsql security definer set search_path='' as $$
declare v_request hotel_private.guest_privacy_requests%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_status not in ('in_progress','completed','declined') then raise exception 'Invalid privacy decision' using errcode='22023';end if;
 select * into v_request from hotel_private.guest_privacy_requests
 where property_id=p_property and id=p_request for update;
 if not found then raise exception 'Privacy request unavailable' using errcode='22023';end if;
 if v_request.status in ('completed','declined') and v_request.status<>p_status then
  raise exception 'Privacy request already decided' using errcode='23505';end if;
 if p_status='completed' and v_request.kind='contact_change' then
  update public.guests set email=coalesce(v_request.requested_email,email),phone=coalesce(v_request.requested_phone,phone)
  where property_id=p_property and id=v_request.guest_id;
  if not found then raise exception 'Guest unavailable' using errcode='42501';end if;
 end if;
 update hotel_private.guest_privacy_requests set status=p_status,decided_by=auth.uid(),
  decided_at=case when p_status in ('completed','declined') then now() else null end
 where property_id=p_property and id=p_request;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'guest.privacy_decided','guest',v_request.guest_id,
  jsonb_build_object('request_id',p_request,'kind',v_request.kind,'status',p_status));
 return p_status;
end $$;

revoke all on function public.hotel_get_guest_contact_consent(uuid,text) from public,anon,authenticated;
revoke all on function public.hotel_set_guest_contact_consent(uuid,text,boolean) from public,anon,authenticated;
revoke all on function public.hotel_request_guest_privacy_action(uuid,text,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.hotel_get_guest_contact_consent(uuid,text) to service_role;
grant execute on function public.hotel_set_guest_contact_consent(uuid,text,boolean) to service_role;
grant execute on function public.hotel_request_guest_privacy_action(uuid,text,uuid,text,text,text) to service_role;
revoke all on function public.hotel_list_guest_privacy_requests(uuid) from public,anon,service_role;
revoke all on function public.hotel_decide_guest_privacy_request(uuid,uuid,text) from public,anon,service_role;
grant execute on function public.hotel_list_guest_privacy_requests(uuid) to authenticated;
grant execute on function public.hotel_decide_guest_privacy_request(uuid,uuid,text) to authenticated;
