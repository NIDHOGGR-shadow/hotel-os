-- Inventory staff record a snapshot; management approves variances against the
-- still-current ledger balance before any correction is posted.
create table public.stock_counts(
 id uuid primary key,
 property_id uuid not null references public.properties(id),
 stock_item_id uuid not null,
 expected_quantity numeric(14,3) not null check(expected_quantity>=0),
 counted_quantity numeric(14,3) not null check(counted_quantity>=0),
 variance numeric(14,3) generated always as (counted_quantity-expected_quantity) stored,
 status text not null default 'pending' check(status in ('pending','approved','rejected','stale')),
 count_note text not null check(length(btrim(count_note)) between 10 and 1000),
 counted_by uuid not null references auth.users(id),
 decision text check(decision in ('approve','reject')),
 decision_note text,
 decided_by uuid references auth.users(id),
 version integer not null default 1 check(version>0),
 created_at timestamptz not null default now(),
 decided_at timestamptz,
 unique(property_id,id),
 foreign key(property_id,stock_item_id) references public.stock_items(property_id,id),
 check((status='pending' and decision is null and decided_by is null and decided_at is null)
    or (status<>'pending' and decision is not null and decided_by is not null and decided_at is not null))
);
create unique index one_pending_stock_count_per_item on public.stock_counts(property_id,stock_item_id) where status='pending';
create index stock_counts_review_queue on public.stock_counts(property_id,created_at desc) where status='pending';
alter table public.stock_counts enable row level security;
revoke all on public.stock_counts from public,anon,authenticated;
grant select on public.stock_counts to authenticated;
create policy inventory_roles_read_stock_counts on public.stock_counts for select to authenticated
 using(public.has_staff_role(property_id,array['owner','manager','inventory']));

-- Serialize every ledger writer on its item row so a physical count cannot be
-- approved against a balance that changed between review and adjustment.
create function hotel_private.lock_stock_movement_item() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.stock_items where property_id=new.property_id and id=new.stock_item_id for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 return new;
end $$;
revoke all on function hotel_private.lock_stock_movement_item() from public,anon,authenticated,service_role;
create trigger stock_movement_lock_item before insert on public.stock_movements
 for each row execute function hotel_private.lock_stock_movement_item();

create function public.hotel_submit_stock_count(
 p_property uuid,p_item uuid,p_counted numeric,p_note text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_existing public.stock_counts%rowtype;v_id uuid;v_expected numeric;
begin
 if not public.has_staff_role(p_property,array['owner','manager','inventory']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then
  raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_property is null or p_item is null or p_request_key is null or p_counted is null
    or p_counted<0 or p_counted>100000000 or p_counted<>round(p_counted,3)
    or p_note is null or length(btrim(p_note)) not between 10 and 1000 then
  raise exception 'Invalid stock count' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:stock-count:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.stock_counts where property_id=p_property and id=p_request_key;
 if found then
  if v_existing.stock_item_id is distinct from p_item or v_existing.counted_quantity is distinct from p_counted
    or v_existing.count_note is distinct from btrim(p_note) or v_existing.counted_by is distinct from auth.uid() then
   raise exception 'Conflicting stock count request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 perform 1 from public.stock_items where property_id=p_property and id=p_item and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 if exists(select 1 from public.stock_counts where property_id=p_property and stock_item_id=p_item and status='pending') then
  raise exception 'A count is already awaiting review for this item' using errcode='23505';end if;
 select coalesce(sum(quantity_delta),0) into v_expected from public.stock_movements
  where property_id=p_property and stock_item_id=p_item;
 if v_expected<0 then raise exception 'Invalid stock balance' using errcode='22023';end if;
 insert into public.stock_counts(id,property_id,stock_item_id,expected_quantity,counted_quantity,count_note,counted_by)
 values(p_request_key,p_property,p_item,v_expected,p_counted,btrim(p_note),auth.uid()) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'stock.count_submitted','stock_item',p_item,
  jsonb_build_object('count_id',v_id,'expected',v_expected,'counted',p_counted,'variance',p_counted-v_expected));
 return v_id;
end $$;
revoke all on function public.hotel_submit_stock_count(uuid,uuid,numeric,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_submit_stock_count(uuid,uuid,numeric,text,uuid) to authenticated;

create function public.hotel_decide_stock_count(
 p_property uuid,p_count uuid,p_approve boolean,p_note text,p_version integer
) returns text language plpgsql security definer set search_path='' as $$
declare v_count public.stock_counts%rowtype;v_balance numeric;v_status text;v_decision text;
begin
 if not public.has_staff_role(p_property,array['owner','manager']) then
  raise exception 'Forbidden' using errcode='42501';end if;
 if p_property is null or p_count is null or p_approve is null or p_version is null or p_version<1
    or p_note is null or length(btrim(p_note)) not between 10 and 1000 then
  raise exception 'Invalid stock count decision' using errcode='22023';end if;
 select * into v_count from public.stock_counts where property_id=p_property and id=p_count for update;
 if not found then raise exception 'Stock count not found' using errcode='22023';end if;
 v_decision:=case when p_approve then 'approve' else 'reject' end;
 if v_count.status<>'pending' then
  if v_count.decision=v_decision and v_count.decision_note=btrim(p_note) then return v_count.status;end if;
  raise exception 'Stock count decision already recorded' using errcode='23505';end if;
 if v_count.version<>p_version then raise exception 'Stock count changed; refresh before reviewing' using errcode='40001';end if;
 perform 1 from public.stock_items where property_id=p_property and id=v_count.stock_item_id and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 v_status:=case when p_approve then 'approved' else 'rejected' end;
 if p_approve then
  select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements
   where property_id=p_property and stock_item_id=v_count.stock_item_id;
  if v_balance<>v_count.expected_quantity then
   v_status:='stale';
  elsif v_count.variance<>0 then
   perform public.record_stock_adjustment(p_property,v_count.stock_item_id,v_count.variance,'adjustment',p_count);
  end if;
 end if;
 update public.stock_counts set status=v_status,decision=v_decision,decision_note=btrim(p_note),
  decided_by=auth.uid(),decided_at=clock_timestamp(),version=version+1
  where property_id=p_property and id=p_count;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,auth.uid(),'stock.count_decided','stock_item',v_count.stock_item_id,
  jsonb_build_object('count_id',p_count,'decision',v_decision,'status',v_status,'expected',v_count.expected_quantity,'counted',v_count.counted_quantity,'variance',v_count.variance));
 return v_status;
end $$;
revoke all on function public.hotel_decide_stock_count(uuid,uuid,boolean,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_decide_stock_count(uuid,uuid,boolean,text,integer) to authenticated;

-- Direct corrections are manager-only; inventory staff must submit a physical
-- count for an independently reviewed variance.
create or replace function public.record_stock_adjustment(
 p_property uuid,p_item uuid,p_delta numeric,p_reason text,p_request_key uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_existing public.stock_movements%rowtype;v_id uuid;v_balance numeric;v_actor uuid:=auth.uid();
begin
 if p_reason='adjustment' then
  if not public.has_staff_role(p_property,array['owner','manager']) then raise exception 'Forbidden' using errcode='42501';end if;
 elsif not public.has_staff_role(p_property,array['owner','manager','inventory']) then
  raise exception 'Forbidden' using errcode='42501';
 end if;
 if not exists(select 1 from public.property_features where property_id=p_property and feature='inventory' and enabled) then
  raise exception 'Inventory disabled' using errcode='22023';end if;
 if p_property is null or p_item is null or p_request_key is null or p_delta is null or p_delta=0
    or abs(p_delta)>100000000 or p_delta<>round(p_delta,3)
    or p_reason is null or p_reason not in ('receipt','waste','adjustment','return') then
  raise exception 'Invalid movement' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('hotel:stock-movement:'||p_property::text||':'||p_request_key::text,0));
 select * into v_existing from public.stock_movements where property_id=p_property and request_key=p_request_key;
 if found then
  if v_existing.stock_item_id is distinct from p_item or v_existing.quantity_delta is distinct from p_delta
    or v_existing.reason is distinct from p_reason or v_existing.created_by is distinct from v_actor then
   raise exception 'Conflicting stock movement request key' using errcode='23505';end if;
  return v_existing.id;
 end if;
 perform 1 from public.stock_items where property_id=p_property and id=p_item and active for update;
 if not found then raise exception 'Stock item not found' using errcode='22023';end if;
 select coalesce(sum(quantity_delta),0) into v_balance from public.stock_movements where property_id=p_property and stock_item_id=p_item;
 if v_balance+p_delta<0 then raise exception 'Insufficient stock' using errcode='22023';end if;
 insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,request_key,created_by)
 values(p_property,p_item,p_delta,p_reason,p_request_key,v_actor) returning id into v_id;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'stock.movement_recorded','stock_item',p_item,jsonb_build_object('delta',p_delta,'reason',p_reason,'movement_id',v_id));
 return v_id;
end $$;
revoke all on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) from public,anon;
grant execute on function public.record_stock_adjustment(uuid,uuid,numeric,text,uuid) to authenticated;
