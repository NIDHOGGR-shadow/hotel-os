-- Disposable PostgreSQL only: no provider or real guest interactions.
DO $qa$
declare west uuid:=gen_random_uuid(); east uuid:=gen_random_uuid(); u uuid:=gen_random_uuid();
 wt uuid:=gen_random_uuid(); et uuid:=gen_random_uuid(); wg uuid:=gen_random_uuid(); eg uuid:=gen_random_uuid();
 west_day date; east_day date; west_ref text:='hotel-'||gen_random_uuid()::text; east_ref text:='hotel-'||gen_random_uuid()::text; result uuid; n integer;
begin
 if has_function_privilege('anon','hotel_private.property_booking_today(uuid)','EXECUTE') or has_function_privilege('authenticated','hotel_private.property_booking_today(uuid)','EXECUTE') or has_function_privilege('service_role','hotel_private.property_booking_today(uuid)','EXECUTE') then raise exception 'Unexpected private helper grant';end if;
 begin
  insert into public.properties(id,name,timezone) values(west,'WK west QA','Etc/GMT+12'),(east,'WK east QA','Pacific/Kiritimati');
  west_day:=(statement_timestamp() at time zone 'Etc/GMT+12')::date;
  east_day:=(statement_timestamp() at time zone 'Pacific/Kiritimati')::date;
  if east_day<=west_day then raise exception 'Invalid timezone fixture';end if;
  perform set_config('TimeZone','Pacific/Kiritimati',true);
  if hotel_private.property_booking_today(west)<>west_day then raise exception 'West property depends on session timezone';end if;
  perform set_config('TimeZone','Etc/GMT+12',true);
  if hotel_private.property_booking_today(east)<>east_day then raise exception 'East property depends on session timezone';end if;
  insert into auth.users(id,email) values(u,'qa-'||u::text||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(west,u,'owner'),(east,u,'owner');
  insert into public.property_features(property_id,feature) values(west,'reservations'),(east,'reservations');
  insert into public.guests(id,property_id,full_name) values(wg,west,'Synthetic West'),(eg,east,'Synthetic East');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(wt,west,'West room',100000),(et,east,'East room',100000);
  insert into public.rooms(property_id,room_type_id,room_number) values(west,wt,'QA-01'),(east,et,'QA-01');
  execute 'set local role service_role';
  select count(*) into n from public.hotel_public_availability(west,west_day,west_day+1,2) where id=wt and available_rooms=1;
  if n<>1 then raise exception 'West same-day availability rejected';end if;
  begin
   perform public.hotel_public_availability(east,west_day,west_day+1,2);raise exception 'Past hotel-local search accepted';
  exception when sqlstate '22023' then if sqlerrm<>'Invalid hotel-local stay dates' then raise;end if;end;
  begin
   perform public.hotel_create_quoted_checkout(east,et,west_day,west_day+1,2,'Synthetic East','east@example.invalid','',east_ref,100000);
   raise exception 'Past hotel-local checkout accepted';
  exception when sqlstate '22023' then if sqlerrm<>'Invalid hotel-local stay dates' then raise;end if;end;
  select count(*) into n from public.hotel_create_quoted_checkout(west,wt,west_day,west_day+1,2,'Synthetic West','west@example.invalid','',west_ref,100000) where reference=west_ref and amount_minor=100000 and currency='NGN';
  if n<>1 then raise exception 'Valid hotel-local checkout rejected';end if;
  execute 'reset role';
  if exists(select 1 from public.hotel_checkout_sessions where reference=east_ref) then raise exception 'Past checkout wrote a hold';end if;
  if not exists(select 1 from public.hotel_checkout_sessions where property_id=west and reference=west_ref and status='pending') then raise exception 'Valid hold missing';end if;
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  begin
   perform public.create_room_reservation(east,eg,et,west_day,west_day+1,gen_random_uuid());raise exception 'Past staff booking accepted';
  exception when sqlstate 'P0001' then if sqlerrm<>'Invalid stay dates' then raise;end if;end;
  result:=public.create_room_reservation(west,wg,wt,west_day+1,west_day+2,gen_random_uuid());
  execute 'reset role';
  if not exists(select 1 from public.reservations where property_id=west and id=result and status='confirmed' and check_in=west_day+1) then raise exception 'Valid staff booking missing';end if;
  if exists(select 1 from public.reservations where property_id=east) then raise exception 'Invalid east reservation was committed';end if;
  update public.properties set currency='USD' where id=east;
  execute 'set local role service_role';
  begin
   perform public.hotel_public_availability(east,east_day,east_day+1,2);raise exception 'Unsupported currency was quoted';
  exception when sqlstate '22023' then if sqlerrm<>'Unsupported property currency' then raise;end if;end;
  execute 'reset role';
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id in(west,east)) or exists(select 1 from auth.users where id=u) or exists(select 1 from public.hotel_checkout_sessions where reference in(west_ref,east_ref)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
