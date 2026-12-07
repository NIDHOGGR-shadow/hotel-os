import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validateAction} from '../server/api-core.ts';
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const property='00000000-0000-4000-8000-000000000001',reference='food-00000000-0000-4000-8000-000000000002';
const migration=read('supabase/migrations/20261206170000_finance_reporting_controls.sql');
test('Finance history is an explicit property/reference RPC with finance-only execute permissions',()=>{
 assert.equal(validateAction('reconciliation_review_history',{p_property:property,p_reference:reference}).fn,'hotel_reconciliation_review_history');
 assert.throws(()=>validateAction('reconciliation_review_history',{p_property:property}));
 assert.throws(()=>validateAction('reconciliation_review_history',{p_property:property,p_reference:reference,actor_id:property}));
 assert.match(migration,/has_staff_role\(p_property,array\['owner','manager','accountant'\]\)/);
 assert.match(migration,/where property_id=p_property and action='finance.reconciliation_reviewed' and details->>'reference'=p_reference/);
 assert.match(migration,/limit 51/);assert.match(migration,/limit 50/);
 assert.match(migration,/revoke all on function public.hotel_reconciliation_review_history\(uuid,text\) from public,anon,authenticated,service_role/);
});
test('Daily reports preserve closed snapshots and independently label matched web food payments',()=>{
 assert.match(migration,/web_food_records/);assert.match(migration,/c\.amount_minor=f\.amount_minor and c\.currency=v_currency and c\.environment='live'/);
 assert.match(migration,/f\.paid_at=c\.paid_at/);assert.match(migration,/'report',v_close.snapshot/);assert.match(migration,/'currentReportChanged',hotel_private.daily_report_fingerprint\(v_report\)<>v_close.fingerprint/);
 assert.doesNotMatch(migration,/update hotel_private\.daily_closes|insert into public\.payment_transactions|update public\.payment_transactions/i);
 assert.match(read('daily-records.js'),/Web dining summary unavailable for this snapshot\. Do not assume zero/);
});
test('Owner directory explicitly casts the Auth email column and drops stale owner responses',()=>{
 assert.match(migration,/coalesce\(u.email,''\)::text,m.role/);
 const manage=read('manage.js');assert.match(manage,/generation===staffDirectoryGeneration/);assert.match(manage,/generation===staffInviteGeneration/);
 assert.match(manage,/maybeEl\('managementTab-staff'\)\|\|maybeEl\('staffAccessTab'\)/);
 assert.match(manage,/staffDirectoryGeneration\+\+;staffInviteGeneration\+\+/);
 assert.match(manage,/\['staffMembersList','staffInvitesList','staffMembersStatus','staffInvitesStatus'\]/);
});
