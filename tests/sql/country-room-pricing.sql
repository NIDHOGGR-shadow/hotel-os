-- Disposable PostgreSQL only. Prices, reservations and payments roll back.
do $$
declare
 property uuid:=gen_random_uuid();
 foreign_property uuid:=gen_random_uuid();
 room_type uuid:=gen_random_uuid();
 foreign_room_type uuid:=gen_random_uuid();
 owner uuid:=gen_random_uuid();
 start_day date;
 checkout_ref text:='hotel-'||gen_random_uuid();
 listing jsonb;
 quote record;
begin
 if has_function_privilege('authenticated','public.hotel_create_market_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint,text,text)','execute')
    or has_function_privilege('anon','public.hotel_set_room_market_rate(uuid,uuid,text,text,bigint)','execute') then
  raise exception 'Country pricing has unsafe grants';
 end if;
 begin
  insert into public.properties(id,name,currency,timezone)
   values(property,'Country price QA','NGN','Africa/Lagos'),(foreign_property,'Foreign property QA','NGN','Africa/Lagos');
  insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor)
   values(room_type,property,'Queen',2,40000000),(foreign_room_type,foreign_property,'Queen',2,80000000);
  insert into public.rooms(property_id,room_type_id,room_number) values(property,room_type,'QA-1');
  insert into auth.users(id,email) values(owner,'owner-'||owner::text||'@example.invalid');
  insert into public.staff_memberships(property_id,user_id,role) values(property,owner,'owner');
  perform set_config('request.jwt.claim.sub',owner::text,true);
  start_day:=hotel_private.property_booking_today(property)+2;

  perform public.hotel_set_room_market_rate(property,room_type,'INTL','USD',28711);
  perform public.hotel_set_room_market_rate(property,room_type,'US','USD',50000);
  perform public.hotel_set_room_market_rate(property,room_type,'GB','USD',30000);
  begin
   perform public.hotel_set_room_market_rate(foreign_property,foreign_room_type,'GB','USD',1);
   raise exception 'Owner priced a foreign property';
  exception when insufficient_privilege then null;end;
  if (select nightly_rate_minor from public.room_types where id=room_type)<>40000000 then
   raise exception 'Editing USD changed the independent NGN price';
  end if;

  listing:=public.hotel_public_room_market(property,null,'US');
  if listing->>'market'<>'US' or listing->>'currency'<>'USD' or listing->'rates'->>room_type::text<>'50000' then
   raise exception 'Detected US price was incorrect';
  end if;
  listing:=public.hotel_public_room_market(property,'NG','US');
  if listing->>'currency'<>'NGN' or listing->'rates'->>room_type::text<>'40000000' then
   raise exception 'Explicit Nigeria choice did not override detection';
  end if;
  listing:=public.hotel_public_room_market(property,null,'DE');
  if listing->>'market'<>'INTL' or listing->'rates'->>room_type::text<>'28711' then
   raise exception 'International default did not use the published dollar price';
  end if;
  listing:=public.hotel_public_room_market_availability(property,start_day,start_day+2,2,'GB','US');
  if listing->>'market'<>'GB' or listing->>'currency'<>'USD' or listing->'rooms'->0->>'nightly_rate_minor'<>'30000' then
   raise exception 'Availability lost the selected market rate';
  end if;
  if (public.hotel_list_room_market_rates(property,room_type)->>'internationalRateMinor')::bigint<>28711 then
   raise exception 'Stored dollar rate could not be read by the owner';
  end if;
  begin
   perform public.hotel_create_market_quoted_checkout(property,room_type,start_day,start_day+2,2,
    'Market QA Guest','guest@example.invalid','',checkout_ref,50000,'GB','USD');
   raise exception 'Checkout accepted the price for another country';
  exception when sqlstate 'P0001' then
   if sqlerrm<>'Room price changed' then raise;end if;
  end;
  begin
   perform public.hotel_create_market_quoted_checkout(property,room_type,start_day,start_day+2,2,
    'Market QA Guest','guest@example.invalid','',checkout_ref,30000,'GB','NGN');
   raise exception 'Checkout accepted the wrong currency';
  exception when sqlstate 'P0001' then
   if sqlerrm<>'Room price changed' then raise;end if;
  end;

  select * into strict quote from public.hotel_create_market_quoted_checkout(property,room_type,start_day,start_day+2,2,
   'Market QA Guest','guest@example.invalid','',checkout_ref,30000,'GB','USD');
  if quote.amount_minor<>60000 or quote.currency<>'USD' then raise exception 'Two nights were priced incorrectly';end if;
  if not exists(select 1 from public.reservations r join public.hotel_checkout_sessions s on s.reservation_id=r.id
   where s.reference=checkout_ref and r.room_price_market='GB' and r.nightly_rate_minor=30000 and r.total_minor=60000) then
   raise exception 'Booking did not retain the accepted country and price';
  end if;
  perform public.hotel_set_room_market_rate(property,room_type,'GB','USD',35000);
  if (select amount_minor from public.hotel_checkout_sessions s where s.reference=checkout_ref)<>60000 then
   raise exception 'Editing a rate changed an in-flight checkout';
  end if;
  perform public.hotel_set_room_market_rate(property,room_type,'GB','USD',0);
  listing:=public.hotel_public_room_market(property,null,'GB');
  if listing->>'market'<>'INTL' or listing->'rates'->>room_type::text<>'28711' then
   raise exception 'Removing the override did not restore the international default';
  end if;
  raise exception using errcode='ZX003',message='Rollback country pricing fixture';
 exception when sqlstate 'ZX003' then null;
 end;
 if exists(select 1 from public.properties p where p.id=property) then raise exception 'Country pricing fixture leaked';end if;
end $$;
