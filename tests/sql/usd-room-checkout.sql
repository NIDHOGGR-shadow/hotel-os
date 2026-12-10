-- Disposable database fixture only. All writes roll back.
begin;
do $$
declare
 property uuid:=gen_random_uuid();
 category uuid:=gen_random_uuid();
 ref text:='hotel-'||gen_random_uuid();
 paid_at timestamptz:=statement_timestamp();
 initial_date date;
 quote record;
begin
 if has_function_privilege('authenticated','public.hotel_create_usd_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint)','execute') then
  raise exception 'USD booking allocator exposed to authenticated clients';
 end if;
 insert into public.properties(id,name,currency,timezone) values(property,'USD room checkout QA','NGN','Africa/Lagos');
 initial_date:=hotel_private.property_booking_today(property)+2;
 insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor,nightly_rate_usd_minor)
  values(category,property,'QA room',2,40000000,50000);
 insert into public.rooms(property_id,room_type_id,room_number) values(property,category,'QA-1');
 if not exists(select 1 from public.hotel_public_usd_availability(property,initial_date,initial_date+2,2)
  where id=category and nightly_rate_minor=50000 and available_rooms=1) then
  raise exception 'USD availability used an incorrect nightly rate';
 end if;
 begin
  perform public.hotel_create_usd_quoted_checkout(property,category,initial_date,initial_date+2,2,
   'USD QA Guest','guest@example.invalid','',ref,40000000);
  raise exception using errcode='ZX001',message='Stale NGN quote accepted';
 exception when sqlstate 'P0001' then
  if sqlerrm<>'Room price changed' then raise;end if;
 end;
 select * into strict quote from public.hotel_create_usd_quoted_checkout(property,category,initial_date,initial_date+2,2,
  'USD QA Guest','guest@example.invalid','',ref,50000);
 if quote.currency<>'USD' or quote.amount_minor<>100000 then raise exception 'Incorrect dollar quote';end if;
 if public.hotel_complete_checkout(ref,100000,'USD')<>'manual_review' then
  raise exception 'USD room confirmed without independent provider evidence';
 end if;
 insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at)
  values(ref,'9100000000000000100',100000,'USD','test',paid_at);
 if public.hotel_complete_checkout(ref,100000,'USD')<>'confirmed'
    or public.hotel_complete_checkout(ref,100000,'USD')<>'confirmed'
    or (select count(*) from public.payment_transactions where provider_reference=ref and currency='USD' and amount_minor=100000)<>1 then
  raise exception 'USD settlement or retry failed';
 end if;
end $$;
rollback;
