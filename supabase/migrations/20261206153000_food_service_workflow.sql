-- Paid dining operational workflow: one version for assignment, kitchen and handoff.
-- Deploy with the corresponding API and staff UI. No new hotel roles or payment policy.
alter table public.hotel_food_purchases
 add column assigned_to uuid references auth.users(id) on delete set null,
 add column preparation_issue_note text check(length(preparation_issue_note)<=1000);
alter table public.hotel_food_purchases drop constraint hotel_food_purchases_preparation_status_check;
alter table public.hotel_food_purchases add constraint hotel_food_purchases_preparation_status_check
 check(preparation_status in ('received','preparing','exception','ready'));
create index hotel_food_purchases_service_queue on public.hotel_food_purchases(property_id,paid_at,reference) where paid_at is not null;

-- Called only within the existing privileged, authenticated operation functions.
create function hotel_private.lock_food_service(p_property uuid,p_reference text,p_actor uuid)
returns public.hotel_food_purchases language plpgsql set search_path='' as $$
declare o public.hotel_food_purchases%rowtype;
begin
 if not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_actor and active and role in ('owner','manager','restaurant')) then
  raise exception 'Forbidden' using errcode='42501';end if;
 select * into o from public.hotel_food_purchases where property_id=p_property and reference=p_reference for update;
 if not found or o.paid_at is null or not exists(select 1 from public.paystack_verified_charges c where c.reference=p_reference and c.amount_minor=o.amount_minor and c.currency='NGN' and c.environment='live' and c.paid_at=o.paid_at) then
  raise exception 'Paid food order unavailable' using errcode='22023';end if;
 if exists(select 1 from public.audit_events where property_id=p_property and action='payment.refund.dispatch_claimed' and details->>'reference'=p_reference) then
  raise exception 'Food order requires payment review' using errcode='22023';end if;
 return o;
end $$;
revoke all on function hotel_private.lock_food_service(uuid,text,uuid) from public,anon,authenticated,service_role;

create function hotel_private.check_food_service_version(o public.hotel_food_purchases,p_actor uuid,p_version integer)
returns void language plpgsql set search_path='' as $$
begin
 if p_version is null or p_version<1 or p_version>=2147483647 then raise exception 'Invalid food workflow version' using errcode='22023';end if;
 if o.handoff_version<>p_version then raise exception 'Food order changed. Refresh before saving.' using errcode='40001';end if;
 if o.handoff_status='delivered' or exists(select 1 from public.hotel_receipt_redemptions where property_id=o.property_id and reference=o.reference) then
  raise exception 'Food service already attended' using errcode='22023';end if;
 if o.assigned_to is not null and o.assigned_to<>p_actor and not exists(select 1 from public.staff_memberships where property_id=o.property_id and user_id=p_actor and active and role in ('owner','manager')) then
  raise exception 'Order assigned to another staff member' using errcode='42501';end if;
end $$;
revoke all on function hotel_private.check_food_service_version(public.hotel_food_purchases,uuid,integer) from public,anon,authenticated,service_role;

create function public.hotel_assign_food_order(p_property uuid,p_reference text,p_assignee uuid,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype; actor uuid:=auth.uid();
begin
 o:=hotel_private.lock_food_service(p_property,p_reference,actor);
 perform hotel_private.check_food_service_version(o,actor,p_version);
 if not public.has_staff_role(p_property,array['owner','manager']) and p_assignee is not null and p_assignee<>actor then raise exception 'Forbidden' using errcode='42501';end if;
 if p_assignee is not null and not exists(select 1 from public.staff_memberships where property_id=p_property and user_id=p_assignee and active and role='restaurant') then raise exception 'Restaurant staff member unavailable' using errcode='22023';end if;
 if o.assigned_to is not distinct from p_assignee then return p_reference;end if;
 update public.hotel_food_purchases set assigned_to=p_assignee,handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details) values(p_property,actor,'food.assigned','food_purchase',pg_catalog.jsonb_build_object('reference',p_reference,'assigned_to',p_assignee,'previous_assignee',o.assigned_to));
 return p_reference;
end $$;
revoke all on function public.hotel_assign_food_order(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_assign_food_order(uuid,text,uuid,integer) to authenticated;

create function public.hotel_update_food_preparation(p_property uuid,p_reference text,p_status text,p_note text,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype; actor uuid:=auth.uid(); note text:=pg_catalog.btrim(p_note);
begin
 if p_status is null or p_status not in ('preparing','ready','exception') or note is null or length(note)>1000 or (p_status='exception' and length(note)<10) then raise exception 'Invalid preparation transition' using errcode='22023';end if;
 o:=hotel_private.lock_food_service(p_property,p_reference,actor);
 perform hotel_private.check_food_service_version(o,actor,p_version);
 if o.handoff_status<>'waiting' then raise exception 'Order is not available for preparation' using errcode='22023';end if;
 if not ((o.preparation_status in ('received','exception') and p_status='preparing') or (o.preparation_status='preparing' and p_status='ready') or (o.preparation_status in ('received','preparing') and p_status='exception')) then raise exception 'Invalid preparation transition' using errcode='22023';end if;
 update public.hotel_food_purchases set preparation_status=p_status,preparation_issue_note=case when p_status='exception' then note else null end,handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details) values(p_property,actor,'food.preparation_updated','food_purchase',pg_catalog.jsonb_build_object('reference',p_reference,'status',p_status,'note',case when p_status='exception' then note else '' end));
 return p_status;
end $$;
revoke all on function public.hotel_update_food_preparation(uuid,text,text) from public,anon,authenticated,service_role;
revoke all on function public.hotel_update_food_preparation(uuid,text,text,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_update_food_preparation(uuid,text,text,text,integer) to authenticated;

create or replace function public.hotel_update_food_handoff(p_property uuid,p_reference text,p_status text,p_note text,p_version integer)
returns text language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype; actor uuid:=auth.uid(); note text:=pg_catalog.btrim(p_note);
begin
 if p_status is null or p_status not in ('in_progress','exception') or note is null or length(note)>1000 or (p_status='exception' and length(note)<10) then raise exception 'Invalid food handoff update' using errcode='22023';end if;
 o:=hotel_private.lock_food_service(p_property,p_reference,actor);
 -- A delivered order must not re-enter the service queue.
 if o.preparation_status<>'ready' or o.handoff_status='delivered' then raise exception 'Order is not available for handoff' using errcode='22023';end if;
 perform hotel_private.check_food_service_version(o,actor,p_version);
 if not ((o.handoff_status in ('waiting','exception') and p_status='in_progress') or (o.handoff_status='in_progress' and p_status='exception')) then raise exception 'Invalid food handoff transition' using errcode='22023';end if;
 note:=case when p_status='exception' then note else '' end;
 update public.hotel_food_purchases set handoff_status=p_status,handoff_issue_note=case when p_status='exception' then note else handoff_issue_note end,handoff_version=handoff_version+1 where property_id=p_property and reference=p_reference;
 insert into public.hotel_food_handoff_events(property_id,reference,actor_user_id,status,note) values(p_property,p_reference,actor,p_status,note);
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,details) values(p_property,actor,'food.handoff_updated','food_purchase',pg_catalog.jsonb_build_object('reference',p_reference,'status',p_status,'note',note));
 return p_status;
end $$;

-- Defense in depth for legacy trusted-server INSERT callers; the existing AFTER
-- INSERT trigger records delivery, the actor and audit atomically.
create function hotel_private.guard_food_redemption() returns trigger language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype;
begin
 if new.reference not like 'food-%' then return new;end if;
 o:=hotel_private.lock_food_service(new.property_id,new.reference,new.staff_user_id);
 if exists(select 1 from public.hotel_receipt_redemptions where reference=new.reference and property_id=new.property_id) then return new;end if;
 perform hotel_private.check_food_service_version(o,new.staff_user_id,o.handoff_version);
 if o.preparation_status<>'ready' or o.handoff_status<>'in_progress' then raise exception 'Complete preparation and start handoff before attendance' using errcode='22023';end if;
 return new;
end $$;
revoke all on function hotel_private.guard_food_redemption() from public,anon,authenticated,service_role;
create trigger guard_food_service_redemption before insert on public.hotel_receipt_redemptions for each row when(new.reference like 'food-%') execute function hotel_private.guard_food_redemption();

-- Same deterministic terminal claim as server/payment-terminal-action.js.
-- Claim and attendance commit together, so a failed readiness/version check never
-- leaves an orphan fulfillment claim that prevents an authorized refund review.
create function public.hotel_redeem_food_attendance(p_property uuid,p_reference text,p_actor uuid,p_version integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.hotel_food_purchases%rowtype; digest_hex text; claim_id uuid; event public.audit_events%rowtype; r public.hotel_receipt_redemptions%rowtype;
begin
 o:=hotel_private.lock_food_service(p_property,p_reference,p_actor);
 if exists(select 1 from public.hotel_receipt_redemptions where reference=p_reference and property_id=p_property) then return null;end if;
 perform hotel_private.check_food_service_version(o,p_actor,p_version);
 if o.preparation_status<>'ready' or o.handoff_status<>'in_progress' then raise exception 'Complete preparation and start handoff before attendance' using errcode='22023';end if;
 digest_hex:=pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('hotel-os:paystack:terminal-action:v1:'||p_property::text||':'||p_reference,'UTF8')),'hex');
 claim_id:=(substr(digest_hex,1,8)||'-'||substr(digest_hex,9,4)||'-8'||substr(digest_hex,14,3)||'-a'||substr(digest_hex,18,3)||'-'||substr(digest_hex,21,12))::uuid;
 insert into public.audit_events(id,property_id,actor_user_id,action,entity_type,details) values(claim_id,p_property,p_actor,'payment.fulfillment.claimed','payment',pg_catalog.jsonb_build_object('reference',p_reference)) on conflict(id) do nothing;
 select * into event from public.audit_events where id=claim_id;
 if not found or event.property_id<>p_property or event.action<>'payment.fulfillment.claimed' or event.entity_type<>'payment' or event.details->>'reference' is distinct from p_reference then raise exception 'Food order requires payment review' using errcode='22023';end if;
 insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values(p_reference,p_property,p_actor) on conflict(reference) do nothing returning * into r;
 if not found then raise exception 'Conflicting receipt attendance' using errcode='40001';end if;
 return pg_catalog.to_jsonb(r);
end $$;
revoke all on function public.hotel_redeem_food_attendance(uuid,text,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_redeem_food_attendance(uuid,text,uuid,integer) to service_role;
