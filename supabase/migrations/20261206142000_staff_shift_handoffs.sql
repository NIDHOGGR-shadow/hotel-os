begin;

create table hotel_private.shift_handoffs (
 property_id uuid not null references public.properties(id),
 id uuid not null,
 team text not null check(team in ('front_desk','concierge')),
 note text not null check(length(note) between 10 and 1000),
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 acknowledged_by uuid references auth.users(id),
 acknowledged_at timestamptz,
 primary key(property_id,id),
 check((acknowledged_by is null)=(acknowledged_at is null)),
 check(acknowledged_by is distinct from created_by)
);
create index shift_handoff_queue on hotel_private.shift_handoffs(property_id,team,created_at desc) where acknowledged_at is null;
alter table hotel_private.shift_handoffs enable row level security;
revoke all on hotel_private.shift_handoffs from public,anon,authenticated,service_role;

create function public.hotel_list_shift_handoffs(p_property uuid)
returns table(id uuid,team text,note text,created_at timestamptz,acknowledged_at timestamptz,can_acknowledge boolean)
language sql stable security definer set search_path='' as $$
 select h.id,h.team,h.note,h.created_at,h.acknowledged_at,
        h.acknowledged_at is null and h.created_by<>auth.uid()
 from hotel_private.shift_handoffs h
 where h.property_id=p_property and public.has_staff_role(p_property,array['owner','manager',h.team])
 order by (h.acknowledged_at is not null),h.created_at desc,h.id
 limit 100;
$$;
revoke all on function public.hotel_list_shift_handoffs(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_shift_handoffs(uuid) to authenticated;

create function public.hotel_create_shift_handoff(p_property uuid,p_handoff uuid,p_team text,p_note text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_note text:=btrim(p_note);
 v_saved hotel_private.shift_handoffs%rowtype;
begin
 if p_team is null or p_team not in ('front_desk','concierge') or p_handoff is null or v_note is null or length(v_note) not between 10 and 1000 then
  raise exception 'Invalid shift handoff' using errcode='22023';
 end if;
 if not public.has_staff_role(p_property,array['owner','manager',p_team]) then raise exception 'Forbidden' using errcode='42501';end if;
 insert into hotel_private.shift_handoffs(property_id,id,team,note,created_by)
 values(p_property,p_handoff,p_team,v_note,v_actor)
 on conflict(property_id,id) do nothing returning * into v_saved;
 if found then
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
  values(p_property,v_actor,'shift.handoff_created','shift_handoff',p_handoff,pg_catalog.jsonb_build_object('team',p_team));
 else
  select * into v_saved from hotel_private.shift_handoffs where property_id=p_property and id=p_handoff;
  if v_saved.created_by is distinct from v_actor or v_saved.team is distinct from p_team or v_saved.note is distinct from v_note then
   raise exception 'Conflicting shift handoff request' using errcode='23505';
  end if;
 end if;
 return p_handoff;
end;
$$;
revoke all on function public.hotel_create_shift_handoff(uuid,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_create_shift_handoff(uuid,uuid,text,text) to authenticated;

create function public.hotel_acknowledge_shift_handoff(p_property uuid,p_handoff uuid)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_saved hotel_private.shift_handoffs%rowtype;
begin
 select * into v_saved from hotel_private.shift_handoffs
 where property_id=p_property and id=p_handoff and public.has_staff_role(p_property,array['owner','manager',team]) for update;
 if not found or v_saved.created_by=v_actor then raise exception 'Forbidden' using errcode='42501';end if;
 if v_saved.acknowledged_at is not null then return v_saved.acknowledged_at;end if;
 update hotel_private.shift_handoffs set acknowledged_by=v_actor,acknowledged_at=now()
 where property_id=p_property and id=p_handoff returning * into v_saved;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'shift.handoff_acknowledged','shift_handoff',p_handoff,pg_catalog.jsonb_build_object('team',v_saved.team));
 return v_saved.acknowledged_at;
end;
$$;
revoke all on function public.hotel_acknowledge_shift_handoff(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_acknowledge_shift_handoff(uuid,uuid) to authenticated;

commit;
