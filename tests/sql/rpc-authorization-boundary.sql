-- Isolated empty managed QA or fresh CI only. All mutations are rolled back.
do $qa$
declare
 p uuid:=gen_random_uuid(); p2 uuid:=gen_random_uuid();
 outsider uuid:=gen_random_uuid(); other_owner uuid:=gen_random_uuid(); inactive_owner uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid();
 shift_id uuid:=gen_random_uuid(); issue uuid:=gen_random_uuid(); room_type uuid:=gen_random_uuid(); room_id uuid:=gen_random_uuid(); task_id uuid:=gen_random_uuid();
 enquiry uuid:=gen_random_uuid(); resource uuid:=gen_random_uuid(); slot uuid:=gen_random_uuid(); booking uuid:=gen_random_uuid(); menu uuid:=gen_random_uuid(); food_ref text:='food-'||gen_random_uuid()::text;
 actor uuid; f record; arg record; arglist text; actual boolean; visible_count bigint; state text;
 names text[]:=array[]::text[]; commands text[]:=array[]::text[]; returns_boolean boolean[]:=array[]::boolean[];
 findings text[]:=array[]::text[]; cases int:=0; blocked int:=0; i int; completed boolean:=false;
begin
 if exists(select 1 from public.properties) or exists(select 1 from auth.users) or exists(select 1 from public.staff_memberships) or exists(select 1 from storage.objects)
 then raise exception 'QA security gate refused: expected empty acceptance database';end if;
 for f in select p0.oid,p0.proname,p0.proargtypes,p0.proargnames
 from pg_proc p0 join pg_namespace n on n.oid=p0.pronamespace
 where n.nspname='public' and p0.prokind='f' and p0.prosecdef and has_function_privilege('authenticated',p0.oid,'EXECUTE')
 and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p0.oid and d.deptype='e')
 order by p0.proname loop
  if has_function_privilege('anon',f.oid,'EXECUTE') then raise exception 'Anonymous privilege on %',f.proname;end if;
  arglist:='';
  for arg in select v.typeoid,v.ord,format_type(v.typeoid,null) as typename,f.proargnames[v.ord] as argname
   from unnest(f.proargtypes) with ordinality as v(typeoid,ord) order by v.ord loop
   if arg.ord=1 and (arg.typename<>'uuid' or arg.argname<>'p_property') then raise exception 'Unexpected property scope argument on %',f.proname;end if;
   if arg.ord>1 then arglist:=arglist||',';end if;
   arglist:=arglist||case arg.typename
    when 'uuid' then quote_literal(case
     when arg.ord=1 then p when arg.argname='p_issue' then issue
     when arg.argname='p_enquiry' then enquiry when arg.argname='p_booking' then booking
     when arg.argname='p_handoff' then shift_id when arg.argname='p_room' then room_id
     when arg.argname='p_task' then task_id when arg.argname='p_resource' then resource
     when arg.argname='p_slot' then slot when arg.argname='p_menu_item' then menu
     else gen_random_uuid() end)||'::uuid'
    when 'text' then quote_literal(case
     when arg.argname='p_email' then 'qa-rpc-guard@example.invalid'
     when arg.argname='p_role' or arg.argname='p_team' then 'front_desk'
     when arg.argname='p_category' then 'laundry'
     when arg.argname='p_feature' then 'reporting'
     when arg.argname='p_department' then 'transport'
     when arg.argname='p_kind' then 'reschedule'
     when arg.argname='p_reference' then food_ref
     when arg.argname='p_status' and f.proname='hotel_update_food_preparation' then 'preparing'
     when arg.argname='p_status' and f.proname in ('hotel_update_enquiry','hotel_update_food_handoff','hotel_update_maintenance_issue','hotel_transition_service_booking') then 'in_progress'
     when arg.argname='p_status' then 'confirmed'
     else 'QA security boundary verification' end)||'::text'
    when 'text[]' then 'array[''owner'']::text[]'
    when 'integer' then '1::integer'
    when 'bigint' then '10000::bigint'
    when 'numeric' then '1::numeric'
    when 'boolean' then 'true::boolean'
    when 'jsonb' then '''{}''::jsonb'
    when 'date' then case when arg.argname in ('p_check_out','p_replacement_check_out') then '(current_date+3)' else '(current_date+2)' end
    when 'time without time zone' then case when arg.argname='p_end' then '''10:00''::time' else '''09:00''::time' end
    else null end;
   if arglist is null then raise exception 'Unsupported arg type % on %',arg.typename,f.proname;end if;
  end loop;
  names:=array_append(names,f.proname);
  commands:=array_append(commands,format('select * from public.%I(%s)',f.proname,arglist));
  returns_boolean:=array_append(returns_boolean,f.proname in ('has_staff_role','hotel_claim_initial_owner','hotel_claim_staff_invite'));
 end loop;
 if cardinality(names)<>72 then raise exception 'Expected 72 reviewed privileged RPCs, found %',cardinality(names);end if;
 begin
  insert into public.properties(id,name) values(p,'Isolated authorization QA target'),(p2,'Isolated authorization QA foreign');
  insert into auth.users(id,email,email_confirmed_at) select u,'qa-'||u||'@example.invalid',now() from unnest(array[outsider,other_owner,inactive_owner,owner_id]) u;
  insert into public.staff_memberships(property_id,user_id,role,active) values(p2,other_owner,'owner',true),(p,inactive_owner,'owner',false),(p,owner_id,'owner',true);
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(room_type,p,'QA room type',100000);
  insert into public.rooms(id,property_id,room_type_id,room_number) values(room_id,p,room_type,'QA-SECURITY');
  insert into public.housekeeping_tasks(id,property_id,room_id) values(task_id,p,room_id);
  insert into public.room_maintenance_issues(id,property_id,room_id,task_id,reported_by,details,checklist) values(issue,p,room_id,task_id,owner_id,'Synthetic authorization maintenance record','{}'::jsonb);
  insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,preferred_time,party_size,detail,submission_fingerprint)
   values(enquiry,p,gen_random_uuid(),'service','transport','Synthetic QA Guest','qa@example.invalid',current_date+2,'09:15',2,'Synthetic authorization record',repeat('a',64));
  insert into public.hotel_service_resources(id,property_id,department,name,party_limit) values(resource,p,'transport','Synthetic QA vehicle',4);
  insert into public.hotel_service_availability_slots(id,property_id,resource_id,service_date,starts_at,ends_at,max_bookings,reserved_bookings) values(slot,p,resource,current_date+2,'09:00','10:00',1,1);
  insert into public.hotel_service_bookings(id,property_id,enquiry_id,request_key,resource_id,slot_id,confirmed_by) values(booking,p,enquiry,gen_random_uuid(),resource,slot,owner_id);
  insert into public.menu_items(id,property_id,name,price_minor) values(menu,p,'Synthetic QA meal',50000);
  insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label,paid_at)
   values(food_ref,p,menu,'Synthetic QA meal',1,50000,'qa@example.invalid','table','QA-1',now());
  insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at)
   values(food_ref,'qa-'||gen_random_uuid()::text,50000,'NGN','live',now());
  insert into hotel_private.shift_handoffs(property_id,id,team,note,created_by) values(p,shift_id,'front_desk','Synthetic private handoff',owner_id);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',owner_id::text,'role','authenticated')::text,true);
  execute 'set local role authenticated';
  if not public.has_staff_role(p,array['owner']) or (select count(*) from public.hotel_list_shift_handoffs(p) where id=shift_id)<>1 then raise exception 'Authorized positive control failed';end if;
  execute 'reset role';
  foreach actor in array array[outsider,other_owner,inactive_owner] loop
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claims',jsonb_build_object('sub',actor::text,'role','authenticated')::text,true);
   execute 'set local role authenticated';
   for i in 1..cardinality(names) loop
    cases:=cases+1;
    begin
     if returns_boolean[i] then
      execute commands[i] into actual;
      if actual is distinct from false then findings:=array_append(findings,names[i]||': unexpected boolean for actor '||array_position(array[outsider,other_owner,inactive_owner],actor));else blocked:=blocked+1;end if;
     elsif names[i]='hotel_list_shift_handoffs' then
      execute 'select count(*) from ('||commands[i]||') q' into visible_count;
      if visible_count<>0 then findings:=array_append(findings,'Private handoff disclosed');else blocked:=blocked+1;end if;
     else
      execute commands[i];
      findings:=array_append(findings,names[i]||': unexpected accepted call for actor '||array_position(array[outsider,other_owner,inactive_owner],actor));
     end if;
     raise exception using errcode='ZX002',message='Rollback individual probe';
    exception
     when sqlstate 'ZX002' then null;
     when insufficient_privilege then blocked:=blocked+1;
     when others then
      get stacked diagnostics state=returned_sqlstate;
      findings:=array_append(findings,names[i]||': SQLSTATE '||state||' actor '||array_position(array[outsider,other_owner,inactive_owner],actor));
    end;
   end loop;
   execute 'reset role';
  end loop;
  completed:=true;
  raise exception using errcode='ZX001',message='Rollback all security fixtures';
 exception when sqlstate 'ZX001' then null;
 end;
 if not completed or exists(select 1 from public.properties) or exists(select 1 from auth.users) or exists(select 1 from public.staff_memberships) or exists(select 1 from storage.objects) then raise exception 'Security fixture cleanup failed';end if;
 if cardinality(findings)>0 then raise exception 'RPC authorization probes: %/% denied; unresolved: %',blocked,cases,array_to_string(findings,'; ');end if;
 if cases<>216 or blocked<>216 then raise exception 'Unexpected probe counts %/%',blocked,cases;end if;
end $qa$;
select 'QA-RPC-BOUNDARIES-PASS: 72 RPCs x 3 unauthorized actors = 216 denied, all fixtures rolled back' as result;
