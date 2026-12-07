begin;
-- Historical leads are unchanged. New public requests carry a random recovery
-- key and canonical payload digest. The key is never an authorized CRM lookup.
alter table public.hotel_os_sales_leads
 add column submission_key uuid,
 add column submission_fingerprint text,
 add constraint hotel_os_sales_lead_recovery_pair check (
  (submission_key is null and submission_fingerprint is null) or
  (submission_key is not null and submission_fingerprint is not null and submission_fingerprint ~ '^[0-9a-f]{64}$')
 ),
 add constraint hotel_os_sales_lead_submission_key_unique unique(submission_key);
commit;
