-- Agent 03: remove inherited/default write and destructive privileges from
-- immutable Stripe provider evidence. Existing server operations only insert
-- and read. Settlement RPC is an explicitly granted definer owned by postgres.
begin;
revoke all on table public.stripe_verified_charges, public.stripe_webhook_events from public,anon,authenticated,service_role;
grant select,insert on table public.stripe_verified_charges, public.stripe_webhook_events to service_role;

-- Fail closed if a role still receives destructive access through inheritance.
do $verify$
declare t regclass; r text;
begin
 foreach t in array array['public.stripe_verified_charges'::regclass,'public.stripe_webhook_events'::regclass] loop
  if not (select relrowsecurity from pg_class where oid=t) then
   raise exception 'RLS missing on %',t;
  end if;
  if not has_table_privilege('service_role',t,'SELECT') or not has_table_privilege('service_role',t,'INSERT') then
   raise exception 'Required Stripe provider ledger access missing: %',t;
  end if;
  if has_any_column_privilege('service_role',t,'UPDATE') or
     has_table_privilege('service_role',t,'DELETE') or has_table_privilege('service_role',t,'TRUNCATE') or
     has_table_privilege('service_role',t,'TRIGGER') or has_table_privilege('service_role',t,'REFERENCES') then
   raise exception 'Non-append-only Stripe ledger grant: %',t;
  end if;
  foreach r in array array['anon','authenticated'] loop
   if has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') or
      has_table_privilege(r,t,'DELETE,TRUNCATE,TRIGGER') then
    raise exception 'Unexpected Stripe ledger client privileges: % %',r,t;
   end if;
  end loop;
 end loop;
end
$verify$;
commit;
