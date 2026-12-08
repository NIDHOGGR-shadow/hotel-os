begin;
-- A review is separate from private guest feedback and has explicit publication
-- consent. Never expose the reservation, guest identity or raw checkout reference
-- through the public catalog. One review per verified completed stay.
create table public.hotel_guest_reviews(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.properties(id),
 reservation_id uuid not null,
 rating integer,
 comment text not null,
 consent_version integer not null check(consent_version=1),
 consented_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','published','rejected','withdrawn','hidden')),
 version integer not null default 1 check(version between 1 and 2147483646),
 published_at timestamptz,
 withdrawn_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(property_id,reservation_id),
 foreign key(property_id,reservation_id) references public.reservations(property_id,id),
 check((status='withdrawn' and rating is null and comment='' and withdrawn_at is not null) or
       (status<>'withdrawn' and rating is not null and rating between 1 and 5 and length(comment) between 10 and 1500 and withdrawn_at is null)),
 check(status<>'published' or published_at is not null)
);
create index hotel_guest_review_moderation_idx on public.hotel_guest_reviews(property_id,status,created_at desc,id desc);
create index hotel_guest_review_published_idx on public.hotel_guest_reviews(property_id,published_at desc,id desc) where status='published';
alter table public.hotel_guest_reviews enable row level security;
revoke all on public.hotel_guest_reviews from public,anon,authenticated,service_role;
grant select on public.hotel_guest_reviews to authenticated;
create policy hotel_guest_review_manager_read on public.hotel_guest_reviews for select to authenticated using(public.has_staff_role(property_id,array['owner','manager']));

-- The server resolves the original unshared checkout attempt to a verified
-- checkout reference; read-only transfer access is not authorized to use this.
create function public.hotel_guest_review(p_property uuid,p_reference text,p_action text,p_rating integer,p_comment text,p_consent_version integer)
returns jsonb language plpgsql security definer set search_path='' as $review$
declare v_reservation uuid; v_state text; v_review public.hotel_guest_reviews%rowtype;
begin
 if p_action is null or p_action not in ('view','submit','withdraw') then raise exception 'Invalid review action' using errcode='22023';end if;
 select s.reservation_id into v_reservation from public.hotel_checkout_sessions s
 where s.property_id=p_property and s.reference=p_reference and s.status='verified' and s.paid_at is not null;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 select r.status into v_state from public.reservations r where r.property_id=p_property and r.id=v_reservation for update;
 if not found or v_state<>'checked_out' then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_review from public.hotel_guest_reviews where property_id=p_property and reservation_id=v_reservation for update;
 if p_action='submit' then
  if p_consent_version is distinct from 1 or p_rating is null or p_rating not between 1 and 5 or p_comment is null or
    p_comment<>btrim(p_comment) or length(p_comment) not between 10 and 1500 or p_comment ~ '[[:cntrl:]]' then
    raise exception 'Invalid public review or consent' using errcode='22023';end if;
  if v_review.id is null then
   insert into public.hotel_guest_reviews(property_id,reservation_id,rating,comment,consent_version)
   values(p_property,v_reservation,p_rating,p_comment,p_consent_version) returning * into v_review;
   insert into public.audit_events(property_id,action,entity_type,entity_id,details)
   values(p_property,'review.submitted','guest_review',v_review.id,jsonb_build_object('consent_version',1));
  elsif v_review.rating is distinct from p_rating or v_review.comment is distinct from p_comment or v_review.status='withdrawn' then
   raise exception 'A review already exists for this stay' using errcode='23505';
  end if;
 elsif p_action='withdraw' then
  if v_review.id is not null and v_review.status<>'withdrawn' then
   update public.hotel_guest_reviews set rating=null,comment='',status='withdrawn',version=version+1,withdrawn_at=now(),updated_at=now()
    where id=v_review.id returning * into v_review;
   insert into public.audit_events(property_id,action,entity_type,entity_id,details)
   values(p_property,'review.withdrawn','guest_review',v_review.id,jsonb_build_object('version',v_review.version));
  end if;
 end if;
 if v_review.id is null then return jsonb_build_object('status','not_submitted');end if;
 return jsonb_build_object('status',v_review.status,'rating',v_review.rating,'comment',v_review.comment,'version',v_review.version);
end $review$;
revoke all on function public.hotel_guest_review(uuid,text,text,integer,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.hotel_guest_review(uuid,text,text,integer,text,integer) to service_role;

create function public.hotel_moderate_guest_review(p_property uuid,p_review uuid,p_expected_version integer,p_decision text)
returns jsonb language plpgsql security definer set search_path='' as $moderate$
declare v_actor uuid:=auth.uid(); v_review public.hotel_guest_reviews%rowtype;
begin
 if v_actor is null then raise exception 'Forbidden' using errcode='42501';end if;
 perform 1 from public.staff_memberships where property_id=p_property and user_id=v_actor and active and role in ('owner','manager') for share;
 if not found then raise exception 'Forbidden' using errcode='42501';end if;
 select * into v_review from public.hotel_guest_reviews where property_id=p_property and id=p_review for update;
 if not found then raise exception 'Review unavailable' using errcode='42501';end if;
 if p_expected_version is distinct from v_review.version then raise exception 'Review changed. Refresh before saving.' using errcode='40001';end if;
 if p_decision is null or not ((v_review.status='pending' and p_decision in ('published','rejected')) or (v_review.status='published' and p_decision='hidden')) then
  raise exception 'Invalid review transition' using errcode='22023';end if;
 update public.hotel_guest_reviews set status=p_decision,version=version+1,updated_at=now(),
  published_at=case when p_decision='published' then now() else published_at end where id=v_review.id returning * into v_review;
 insert into public.audit_events(property_id,actor_user_id,action,entity_type,entity_id,details)
 values(p_property,v_actor,'review.moderated','guest_review',v_review.id,jsonb_build_object('status',v_review.status,'version',v_review.version));
 return jsonb_build_object('id',v_review.id,'status',v_review.status,'version',v_review.version);
end $moderate$;
revoke all on function public.hotel_moderate_guest_review(uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.hotel_moderate_guest_review(uuid,uuid,integer,text) to authenticated;

create function public.hotel_list_public_reviews(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $public_reviews$
 select coalesce(jsonb_agg(jsonb_build_object('rating',r.rating,'comment',r.comment,'publishedOn',to_char(r.published_at at time zone 'UTC','YYYY-MM-DD')) order by r.published_at desc,r.id desc),'[]'::jsonb)
 from (select id,rating,comment,published_at from public.hotel_guest_reviews
 where property_id=p_property and status='published' order by published_at desc,id desc limit 20) r;
$public_reviews$;
revoke all on function public.hotel_list_public_reviews(uuid) from public,anon,authenticated,service_role;
grant execute on function public.hotel_list_public_reviews(uuid) to service_role;
commit;
