-- Real PostgreSQL constraints and atomic insertion semantics. Roll back fixtures.
do $qa$
declare k uuid:=gen_random_uuid(); lid uuid:=gen_random_uuid(); n integer;
begin
 if has_table_privilege('anon','public.hotel_os_sales_leads','SELECT,INSERT') or has_table_privilege('authenticated','public.hotel_os_sales_leads','SELECT,INSERT') then raise exception 'Unsafe sales lead access';end if;
 begin
  execute 'set local role service_role';
  insert into public.hotel_os_sales_leads(id,hotel_name,contact_name,email,consent_at,submission_key,submission_fingerprint) values(lid,'Synthetic QA hotel','QA contact','qa@example.invalid',now(),k,repeat('a',64));
  insert into public.hotel_os_sales_leads(hotel_name,contact_name,email,consent_at,submission_key,submission_fingerprint) values('Conflicting QA hotel','QA contact','qa@example.invalid',now(),k,repeat('b',64)) on conflict(submission_key) do nothing;
  get diagnostics n=row_count;if n<>0 then raise exception 'Duplicate lead inserted';end if;
  if not exists(select 1 from public.hotel_os_sales_leads where submission_key=k and id=lid and submission_fingerprint=repeat('a',64) and hotel_name='Synthetic QA hotel') then raise exception 'Original lead changed';end if;
  begin
   insert into public.hotel_os_sales_leads(hotel_name,contact_name,email,consent_at,submission_key) values('Synthetic QA hotel','QA contact','qa@example.invalid',now(),gen_random_uuid());raise exception 'Missing digest accepted';
  exception when check_violation then null;end;
  execute 'reset role';
  raise exception using errcode='ZX001',message='Intentional rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.hotel_os_sales_leads where submission_key=k) then raise exception 'Synthetic lead cleanup failed';end if;
end $qa$;
