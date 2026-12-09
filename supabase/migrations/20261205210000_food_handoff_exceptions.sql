alter table public.hotel_food_purchases
 add column handoff_status text not null default 'waiting'
  check(handoff_status in ('waiting','in_progress','exception','delivered')),
 add column handoff_issue_note text,
 add column handoff_version integer not null default 1 check(handoff_version>0);

update public.hotel_food_purchases p set handoff_status='delivered'
 where exists(select 1 from public.hotel_receipt_redemptions r
   where r.property_id=p.property_id and r.reference=p.reference);

create table public.hotel_food_handoff_events(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id) on delete cascade,
 reference text not null references public.hotel_food_purchases(reference) on delete cascade,
 actor_user_id uuid not null references auth.users(id),
 status text not null check(status in ('in_progress','exception','delivered')),
 note text not null default '' check(length(note)<=1000),
 created_at timestamptz not null default now()
);
create index hotel_food_handoff_events_order on public.hotel_food_handoff_events(property_id,reference,created_at);
alter table public.hotel_food_handoff_events enable row level security;
revoke all on public.hotel_food_handoff_events from public,anon,authenticated;
grant select on public.hotel_food_handoff_events to authenticated;
create policy restaurant_view_food_handoff_events on public.hotel_food_handoff_events
 for select to authenticated using(public.has_staff_role(property_id,array['owner','manager','restaurant']));

create function public.hotel_update_food_handoff(
 p_property uuid,p_reference text,p_status text,p_note text,p_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_order public.hotel_food_purchases%rowtype;v_note text;
begin
 if not public.has_staff_role(p_property,array['owner','manager','restaurant']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_status not in ('in_progress','exception') or p_note is null or length(p_note)>1000
  or (p_status='exception' and length(btrim(p_note))<10) or p_version is null or p_version<1 then
  raise exception 'Invalid food handoff update' using errcode='22023';end if;
 select * into v_order from public.hotel_food_purchases
  where property_id=p_property and reference=p_reference for update;
 if not found or v_order.paid_at is null or v_order.preparation_status<>'ready'
  or v_order.handoff_status='delivered'
  or not exists(select 1 from public.paystack_verified_charges c where c.reference=p_reference
    and c.amount_minor=v_order.amount_minor and c.currency='NGN' and c.environment='live')
  or exists(select 1 from public.hotel_receipt_redemptions r where r.property_id=p_property and r.reference=p_reference)
  or exists(select 1 from public.audit_events a where a.property_id=p_property
    and a.action='payment.refund.dispatch_claimed' and a.details->>'reference'=p_reference) then
  raise exception 'Order is not available for handoff' using errcode='22023';end if;
 if v_order.handoff_version<>p_version then
  raise exception 'This food handoff changed. Refresh before saving.' using errcode='40001';end if;
 if not ((v_order.handoff_status='waiting' and p_status='in_progress')
   or (v_order.handoff_status='exception' and p_status='in_progress')
   or (v_order.handoff_status='in_progress' and p_status='exception')) then
  raise exception 'Invalid food handoff transition' using errcode='22023';end if;
 v_note:=case when p_status='exception' then btrim(p_note) else '' end;
 update public.hotel_food_purchases set handoff_status=p_status,
  handoff_issue_note=case when p_status='exception' then v_note else handoff_issue_note end,
  handoff_version=handoff_version+1
  where property_id=p_property and reference=p_reference;
 insert into public.hotel_food_handoff_events(property_id,reference,actor_user_id,status,note)
  values(p_property,p_reference,auth.uid(),p_status,v_note);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
  values(p_property,auth.uid(),'food.handoff_updated','food_purchase',
   pg_catalog.jsonb_build_object('reference',p_reference,'status',p_status,'note',v_note));
 return p_status;
end $$;
revoke all on function public.hotel_update_food_handoff(uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_food_handoff(uuid,text,text,text,integer) to authenticated;

-- Receipt redemption is the durable proof of handoff. Mirror the first
-- redemption to the food order so staff and guest progress agree.
create function public.hotel_record_food_handoff_redemption()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.hotel_food_purchases set handoff_status='delivered',handoff_version=handoff_version+1
  where property_id=new.property_id and reference=new.reference and handoff_status<>'delivered';
 if found then
  insert into public.hotel_food_handoff_events(property_id,reference,actor_user_id,status,note)
   values(new.property_id,new.reference,new.staff_user_id,'delivered','Verified receipt redeemed');
  insert into public.audit_events(property_id,actor_user_id,action,entity_type,details)
   values(new.property_id,new.staff_user_id,'food.handoff_delivered','food_purchase',
    pg_catalog.jsonb_build_object('reference',new.reference,'redeemed_at',new.redeemed_at));
 end if;
 return new;
end $$;
revoke all on function public.hotel_record_food_handoff_redemption() from public,anon,authenticated,service_role;
create trigger record_food_handoff_redemption after insert on public.hotel_receipt_redemptions
 for each row when (new.reference like 'food-%') execute function public.hotel_record_food_handoff_redemption();
