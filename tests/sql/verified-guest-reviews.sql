-- Actual PostgreSQL contract assertions, isolated fixtures rolled back.
do $qa$
declare p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rm uuid:=gen_random_uuid(); booking uuid:=gen_random_uuid(); ref text:='hotel-'||gen_random_uuid()::text; review_id uuid; comment_text text:='A synthetic QA review. No actual guest or transaction.'; x jsonb; n integer;
begin
 if has_table_privilege('anon','public.hotel_guest_reviews','SELECT') or has_table_privilege('authenticated','public.hotel_guest_reviews','INSERT,UPDATE,DELETE') or has_table_privilege('service_role','public.hotel_guest_reviews','INSERT,UPDATE,DELETE') or has_function_privilege('anon','public.hotel_guest_review(uuid,text,text,integer,text,integer)','EXECUTE') or has_function_privilege('authenticated','public.hotel_guest_review(uuid,text,text,integer,text,integer)','EXECUTE') or has_function_privilege('anon','public.hotel_list_public_reviews(uuid)','EXECUTE') or has_function_privilege('service_role','public.hotel_moderate_guest_review(uuid,uuid,integer,text)','EXECUTE') then raise exception 'Unsafe review grants';end if;
 begin
  insert into public.properties(id,name) values(p,'WK review QA'),(p2,'WK other hotel QA');
  insert into auth.users(id,email) values(u,'qa-'||u::text||'@example.invalid'),(staff,'qa-'||staff::text||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(p,u,'owner'),(p,staff,'front_desk'),(p2,staff,'manager');
  insert into public.guests(id,property_id,full_name) values(g,p,'Synthetic guest');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'QA room',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,rt,'QA-01');
  insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key) values(booking,p,g,rt,rm,current_date-2,current_date-1,'confirmed',100000,100000,gen_random_uuid());
  insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status,paid_at) values(ref,p,booking,100000,'NGN','verified',now());
  execute 'set local role service_role';
  begin
   perform public.hotel_guest_review(p,ref,'submit',5,comment_text,1);raise exception 'Incomplete stay accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_guest_review(p2,ref,'submit',5,comment_text,1);raise exception 'Foreign stay accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  update public.reservations set status='checked_out' where id=booking;
  execute 'set local role service_role';
  x:=public.hotel_guest_review(p,ref,'view',null,null,null);if x<>'{"status":"not_submitted"}'::jsonb then raise exception 'New review state invalid';end if;
  begin
   perform public.hotel_guest_review(p,ref,'submit',5,comment_text,null);raise exception 'Missing consent accepted';
  exception when sqlstate '22023' then null;end;
  begin
   perform public.hotel_guest_review(p,ref,'submit',6,comment_text,1);raise exception 'Invalid score accepted';
  exception when sqlstate '22023' then null;end;
  x:=public.hotel_guest_review(p,ref,'submit',4,comment_text,1);if x->>'status'<>'pending' or x->>'version'<>'1' then raise exception 'Submission failed';end if;
  if public.hotel_guest_review(p,ref,'submit',4,comment_text,1)<>x then raise exception 'Exact replay changed review';end if;
  begin
   perform public.hotel_guest_review(p,ref,'submit',5,comment_text,1);raise exception 'Conflicting replay accepted';
  exception when unique_violation then null;end;
  if public.hotel_list_public_reviews(p)<>'[]'::jsonb then raise exception 'Unmoderated review leaked';end if;
  execute 'reset role';
  select id into review_id from public.hotel_guest_reviews where property_id=p and reservation_id=booking;
  if review_id is null then raise exception 'Review not stored';end if;
  perform set_config('request.jwt.claim.sub',staff::text,true);
  execute 'set local role authenticated';
  if exists(select 1 from public.hotel_guest_reviews where property_id=p) then raise exception 'Unprivileged staff read accepted';end if;
  begin
   perform public.hotel_moderate_guest_review(p,review_id,1,'published');raise exception 'Unauthorized moderation accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_moderate_guest_review(p2,review_id,1,'published');raise exception 'Cross-property moderation accepted';
  exception when insufficient_privilege then null;end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  begin
   update public.hotel_guest_reviews set comment='changed' where id=review_id;raise exception 'Direct guest text rewrite accepted';
  exception when insufficient_privilege then null;end;
  begin
   perform public.hotel_moderate_guest_review(p,review_id,2,'published');raise exception 'Stale moderation accepted';
  exception when serialization_failure then null;end;
  x:=public.hotel_moderate_guest_review(p,review_id,1,'published');if x->>'status'<>'published' or x->>'version'<>'2' then raise exception 'Publication failed';end if;
  execute 'reset role';
  execute 'set local role service_role';
  x:=public.hotel_list_public_reviews(p);
  if jsonb_array_length(x)<>1 or x->0->>'comment'<>comment_text or x->0->>'rating'<>'4' or not (x->0 ? 'publishedOn') or (select count(*) from jsonb_object_keys(x->0))<>3 then raise exception 'Public review projection invalid';end if;
  if public.hotel_list_public_reviews(p2)<>'[]'::jsonb then raise exception 'Cross-property publication leaked';end if;
  x:=public.hotel_guest_review(p,ref,'withdraw',null,null,null);if x->>'status'<>'withdrawn' or x->'rating'<>'null'::jsonb or x->>'comment'<>'' or x->>'version'<>'3' then raise exception 'Consent withdrawal failed';end if;
  if public.hotel_guest_review(p,ref,'withdraw',null,null,null)<>x then raise exception 'Withdrawal replay changed review';end if;
  if public.hotel_list_public_reviews(p)<>'[]'::jsonb then raise exception 'Withdrawn review leaked';end if;
  begin
   perform public.hotel_guest_review(p,ref,'submit',4,comment_text,1);raise exception 'Withdrawn review recreated';
  exception when unique_violation then null;end;
  execute 'reset role';
  execute 'set local role authenticated';
  begin
   perform public.hotel_moderate_guest_review(p,review_id,3,'published');raise exception 'Withdrawn consent restored by hotel';
  exception when sqlstate '22023' then null;end;
  execute 'reset role';
  select count(*) into n from public.audit_events where property_id=p and entity_id=review_id and action in ('review.submitted','review.moderated','review.withdrawn');
  if n<>3 then raise exception 'Review audit count invalid';end if;
  if exists(select 1 from public.audit_events where property_id=p and entity_id=review_id and details::text like '%'||comment_text||'%') then raise exception 'Review text copied into audit';end if;
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,p2)) or exists(select 1 from public.hotel_guest_reviews where property_id in(p,p2)) or exists(select 1 from auth.users where id in(u,staff)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
