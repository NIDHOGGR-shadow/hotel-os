-- Managed PostgreSQL fixture; synthetic data only. No provider requests.
do $qa$
declare
 p uuid:=gen_random_uuid(); g uuid:=gen_random_uuid(); rt uuid:=gen_random_uuid(); rm uuid;
 booking uuid; ref text; n integer; i integer;
 ids uuid[]:=array[]::uuid[]; refs text[]:=array[]::text[]; leases uuid[]:=array[]::uuid[];
 claimed_job uuid; claimed_lease uuid; exhausted_at timestamptz;
begin
 if has_function_privilege('anon','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')
  or has_function_privilege('authenticated','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')
  or not has_function_privilege('service_role','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')
 then raise exception 'Unexpected queue grants';end if;
 begin
  insert into public.properties(id,name) values(p,'Notification recovery QA');
  insert into public.guests(id,property_id,full_name,email) values(g,p,'Synthetic guest','qa@example.invalid');
  insert into public.room_types(id,property_id,name,nightly_rate_minor) values(rt,p,'QA room',100000);
  for i in 1..4 loop
   rm:=gen_random_uuid(); booking:=gen_random_uuid(); ref:='hotel-'||gen_random_uuid()::text;
   ids:=array_append(ids,gen_random_uuid()); refs:=array_append(refs,ref);leases:=array_append(leases,gen_random_uuid());
   insert into public.rooms(id,property_id,room_type_id,room_number) values(rm,p,rt,'N-'||i);
   insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key)
    values(booking,p,g,rt,rm,current_date+1,current_date+2,'confirmed',100000,100000,gen_random_uuid());
   insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status,paid_at)
    values(ref,p,booking,100000,'NGN','verified',now());
   insert into public.notification_jobs(id,property_id,guest_id,channel,template_key,status,scheduled_at,reservation_id,source_reference,attempt_count,claim_token,claimed_until,last_attempt_at)
    values(ids[i],p,g,'email','reservation_confirmation','queued',now()-interval '5 minutes',booking,ref,
      case when i=1 or i=2 then 5 when i=3 then 4 else 0 end,
      case when i=4 then null else leases[i] end,
      case when i=2 then now()+interval '1 minute' when i=4 then null else now()-interval '1 minute' end,
      case when i=4 then null else now()-interval '3 minutes' end);
  end loop;
  execute 'set local role service_role';
  select count(*) into n from public.hotel_claim_notification_jobs(10,refs[1]);
  if n<>0 then raise exception 'Exhausted job was claimed again';end if;
  select count(*) into n from public.hotel_claim_notification_jobs(10,refs[2]);
  if n<>0 then raise exception 'Active final lease was reclaimed';end if;
  select job_id,lease_token into claimed_job,claimed_lease from public.hotel_claim_notification_jobs(1,refs[3]);
  if claimed_job is distinct from ids[3] or claimed_lease is null or claimed_lease=leases[3] then raise exception 'Fourth expired claim did not recover';end if;
  if public.hotel_finish_notification_job(ids[3],leases[3],true,null)<>'stale' then raise exception 'Old lease acknowledged after recovery';end if;
  if public.hotel_finish_notification_job(ids[3],claimed_lease,false,'provider_failed')<>'failed' then raise exception 'Fifth reported failure did not terminate';end if;
  if public.hotel_finish_notification_job(ids[2],leases[2],true,null)<>'sent' then raise exception 'Active final claim could not finish';end if;
  select job_id,lease_token into claimed_job,claimed_lease from public.hotel_claim_notification_jobs(1,refs[4]);
  if claimed_job is distinct from ids[4] or claimed_lease is null then raise exception 'Healthy job blocked';end if;
  if public.hotel_finish_notification_job(ids[4],claimed_lease,true,null)<>'sent' then raise exception 'Healthy job not accepted';end if;
  execute 'reset role';
  if not exists(select 1 from public.notification_jobs where id=ids[1] and status='failed' and attempt_count=5 and claim_token is null and claimed_until is null and last_error_code='queue_unavailable') then raise exception 'Exhausted job not visible for review';end if;
  if not exists(select 1 from public.notification_jobs where id=ids[2] and status='sent' and attempt_count=5)
   or not exists(select 1 from public.notification_jobs where id=ids[3] and status='failed' and attempt_count=5)
   or not exists(select 1 from public.notification_jobs where id=ids[4] and status='sent' and attempt_count=1)
  then raise exception 'Incorrect final delivery states';end if;
  raise exception using errcode='ZX001',message='Intentional fixture rollback';
 exception when sqlstate 'ZX001' then null;end;
 if exists(select 1 from public.properties where id=p) or exists(select 1 from public.notification_jobs where id=any(ids)) then raise exception 'Fixture cleanup failed';end if;
end $qa$;
