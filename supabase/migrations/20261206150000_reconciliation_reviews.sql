begin;

create index finance_reconciliation_review_history on public.audit_events(property_id,(details->>'reference'),created_at desc,id desc)
 where action='finance.reconciliation_reviewed';

create function public.hotel_list_reconciliation_reviews(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_result jsonb;
begin
 if not public.has_staff_role(p_property,array['owner','manager','accountant']) then raise exception 'Forbidden' using errcode='42501';end if;
 with latest as (
  select distinct on (details->>'reference') details,created_at,id
  from public.audit_events where property_id=p_property and action='finance.reconciliation_reviewed'
  order by details->>'reference',created_at desc,id desc
 ), recent as (select * from latest order by created_at desc,id desc limit 100)
 select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('reference',details->>'reference',
  'disposition',details->>'disposition','note',details->>'note','reviewedAt',created_at) order by created_at desc,id desc),'[]'::jsonb)
 into v_result from recent;
 return v_result;
end;
$$;
revoke all on function public.hotel_list_reconciliation_reviews(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_reconciliation_reviews(uuid) to authenticated;

create function public.hotel_record_reconciliation_review(p_property uuid,p_review uuid,p_reference text,p_follow_up boolean,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=auth.uid();
 v_note text:=btrim(p_note);
 v_disposition text:=case when p_follow_up then 'follow_up' else 'reviewed' end;
 v_details jsonb;
 v_event public.audit_events%rowtype;
begin
 if not public.has_staff_role(p_property,array['owner','manager','accountant']) then raise exception 'Forbidden' using errcode='42501';end if;
 if p_review is null or p_follow_up is null or p_reference is null or p_reference !~ '^(hotel|food)-[a-f0-9-]{36}$'
    or v_note is null or length(v_note) not between 10 and 1000 then raise exception 'Invalid reconciliation review' using errcode='22023';end if;
 if not exists(select 1 from public.hotel_checkout_sessions where property_id=p_property and reference=p_reference)
    and not exists(select 1 from public.hotel_food_purchases where property_id=p_property and reference=p_reference) then
  raise exception 'Payment reference unavailable for review' using errcode='22023';
 end if;
 v_details:=pg_catalog.jsonb_build_object('reference',p_reference,'disposition',v_disposition,'note',v_note);
 insert into public.audit_events(id,property_id,actor_user_id,action,entity_type,details)
 values(p_review,p_property,v_actor,'finance.reconciliation_reviewed','payment',v_details)
 on conflict(id) do nothing returning * into v_event;
 if not found then
  select * into v_event from public.audit_events where id=p_review and property_id=p_property and actor_user_id=v_actor
   and action='finance.reconciliation_reviewed' and details=v_details;
  if not found then raise exception 'Conflicting reconciliation review' using errcode='23505';end if;
 end if;
 return v_details||pg_catalog.jsonb_build_object('reviewedAt',v_event.created_at);
end;
$$;
revoke all on function public.hotel_record_reconciliation_review(uuid,uuid,text,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_record_reconciliation_review(uuid,uuid,text,boolean,text) to authenticated;

commit;
