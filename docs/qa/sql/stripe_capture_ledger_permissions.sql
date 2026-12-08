-- Run only against managed isolated QA, after the pending grant candidate.
-- No provider calls or actual transactions. Synthetic event is removed by the
-- caller's surrounding rollback (do not run outside a disposable transaction).
set local role service_role;
do $qa$
declare e text:='evt_QAAppendOnly'||replace(gen_random_uuid()::text,'-','');
begin
 insert into public.stripe_webhook_events(event_id,event_type) values(e,'checkout.session.completed');
 insert into public.stripe_webhook_events(event_id,event_type) values(e,'checkout.session.completed') on conflict(event_id) do nothing;
 if (select count(*) from public.stripe_webhook_events where event_id=e)<>1 then
  raise exception 'Read or insert-on-conflict failed';end if;
 begin
  update public.stripe_webhook_events set event_type='changed' where event_id=e;
  raise exception 'Stripe event modification allowed';
 exception when insufficient_privilege then null;end;
 begin
  delete from public.stripe_webhook_events where event_id=e;
  raise exception 'Stripe event deletion allowed';
 exception when insufficient_privilege then null;end;
 begin
  execute 'truncate public.stripe_webhook_events';
  raise exception 'Stripe event truncation allowed';
 exception when insufficient_privilege then null;end;
 begin
  update public.stripe_verified_charges set amount_minor=1 where false;
  raise exception 'Stripe capture modification allowed';
 exception when insufficient_privilege then null;end;
 begin
  delete from public.stripe_verified_charges where false;
  raise exception 'Stripe capture deletion allowed';
 exception when insufficient_privilege then null;end;
 begin
  execute 'truncate public.stripe_verified_charges';
  raise exception 'Stripe capture truncation allowed';
 exception when insufficient_privilege then null;end;
end $qa$;
reset role;
select 'STRIPE_LEDGER_APPEND_ONLY_QA_PASSED' as result;
