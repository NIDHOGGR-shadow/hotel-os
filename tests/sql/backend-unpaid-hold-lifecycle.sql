-- Hosted database acceptance for unpaid room holds. Not a concurrent-session test.
-- No payment provider, user email, or external notification is invoked.
do $qa$
declare
 p uuid:=gen_random_uuid(); other_p uuid:=gen_random_uuid();
 t uuid:=gen_random_uuid(); other_t uuid:=gen_random_uuid();
 start_day date:=current_date+7; first_ref text:='hotel-'||gen_random_uuid()::text;
 second_ref text:='hotel-'||gen_random_uuid()::text; other_ref text:='hotel-'||gen_random_uuid()::text;
 next_ref text:='hotel-'||gen_random_uuid()::text; n integer;
begin
 if has_function_privilege('anon','public.hotel_expire_checkout_holds(uuid,integer)','EXECUTE')
 or has_function_privilege('authenticated','public.hotel_expire_checkout_holds(uuid,integer)','EXECUTE')
 or not has_function_privilege('service_role','public.hotel_expire_checkout_holds(uuid,integer)','EXECUTE') then raise exception 'Unsafe expiry RPC grants';end if;
 begin
  insert into public.properties(id,name) values(p,'WK isolated hold QA'),(other_p,'WK isolated foreign hold QA');
  insert into public.room_types(id,property_id,name,nightly_rate_minor,capacity) values(t,p,'QA room',100000,2),(other_t,other_p,'QA foreign room',100000,2);
  insert into public.rooms(property_id,room_type_id,room_number) values(p,t,'QA-1'),(other_p,other_t,'QA-1');
  execute 'set local role service_role';
  begin
   perform public.hotel_create_quoted_checkout(p,t,start_day,start_day+2,1,'Synthetic guest','qa@example.invalid','',first_ref,99000);
   raise exception 'Stale quoted rate accepted';
  exception when raise_exception then if sqlerrm<>'Room price changed' then raise;end if;end;
  select count(*) into n from public.hotel_create_quoted_checkout(p,t,start_day,start_day+2,1,'Synthetic guest','qa@example.invalid','',first_ref,100000) where reference=first_ref and amount_minor=200000 and currency='NGN';
  if n<>1 then raise exception 'Authoritative checkout amount incorrect';end if;
  perform public.hotel_create_quoted_checkout(other_p,other_t,start_day,start_day+2,1,'Synthetic guest','qa-other@example.invalid','',other_ref,100000);
  begin
   perform public.hotel_create_quoted_checkout(p,t,start_day+1,start_day+3,1,'Synthetic guest','qa@example.invalid','',second_ref,100000);
   raise exception 'Overlapping hold accepted';
  exception when raise_exception then if sqlerrm<>'No available room for these dates' then raise;end if;end;
  select coalesce(sum(available_rooms),0) into n from public.hotel_public_availability(p,start_day,start_day+2,1) where id=t;
  if n<>0 then raise exception 'Held room still advertised available';end if;
  if public.hotel_expire_checkout_holds(p,100)<>0 then raise exception 'Active hold expired early';end if;
  execute 'reset role';
  if (select count(*) from public.guests where property_id=p)<>1 or (select count(*) from public.hotel_checkout_sessions where property_id=p)<>1 then raise exception 'Failed allocation left orphan records';end if;
  update public.hotel_checkout_sessions set expires_at=now()-interval '1 second' where reference in(first_ref,other_ref);
  execute 'set local role service_role';
  if public.hotel_expire_checkout_holds(p,100)<>1 then raise exception 'Expired hold not released';end if;
  if public.hotel_expire_checkout_holds(p,100)<>0 then raise exception 'Expiry replay processed same hold';end if;
  select coalesce(sum(available_rooms),0) into n from public.hotel_public_availability(p,start_day,start_day+2,1) where id=t;
  if n<>1 then raise exception 'Released room not available';end if;
  perform public.hotel_create_quoted_checkout(p,t,start_day,start_day+2,1,'Synthetic replacement','qa-rebook@example.invalid','',second_ref,100000);
  perform public.hotel_create_quoted_checkout(p,t,start_day+2,start_day+3,1,'Synthetic adjacent','qa-adjacent@example.invalid','',next_ref,100000);
  execute 'reset role';
  if not exists(select 1 from public.hotel_checkout_sessions s join public.reservations r on r.id=s.reservation_id and r.property_id=s.property_id where s.reference=first_ref and s.status='expired' and r.status='cancelled') then raise exception 'Expired reservation/session mismatch';end if;
  if not exists(select 1 from public.hotel_checkout_sessions s join public.reservations r on r.id=s.reservation_id and r.property_id=s.property_id where s.reference=other_ref and s.status='pending' and r.status='payment_pending') then raise exception 'Foreign property hold altered';end if;
  if (select count(*) from public.reservations where property_id=p and status='payment_pending')<>2 then raise exception 'Replacement or adjacent hold missing';end if;
  if exists(select 1 from public.payment_transactions where property_id in(p,other_p)) or exists(select 1 from public.notification_jobs where property_id in(p,other_p)) then raise exception 'Unpaid hold triggered payment or notification';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(p,other_p)) or exists(select 1 from public.hotel_checkout_sessions where reference in(first_ref,second_ref,other_ref,next_ref)) then raise exception 'Hold fixture cleanup failed';end if;
end $qa$;
