import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import {actions,resources} from '../server/api-core.ts';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const schema=readFileSync(resolve(root,'supabase/migrations/20261111010000_schema.sql'),'utf8');
const procedures=readFileSync(resolve(root,'supabase/migrations/20261111011000_operations.sql'),'utf8');
const allMigrations=readdirSync(resolve(root,'supabase/migrations')).filter(n=>n.endsWith('.sql')).map(n=>readFileSync(resolve(root,'supabase/migrations',n),'utf8')).join('\n').toLowerCase();
const rateLimitMigration=readFileSync(resolve(root,'supabase/migrations/20261207183748_public_room_rate_limits.sql'),'utf8').toLowerCase();
test('Every allowed mutation is implemented as an explicit role-protected RPC',()=>{
 for(const {fn} of Object.values(actions)){
  assert.ok((allMigrations.includes('create function public.'+fn+'(')||allMigrations.includes('create or replace function public.'+fn+'(')),'Missing function '+fn);
  assert.ok(allMigrations.includes('grant execute on function public.'+fn+'('),'Missing grant '+fn);
 }
 assert.equal(Object.keys(actions).length,56);
});
test('property creation cannot grant an owner through public signup',()=>{
 assert.match(allMigrations,/drop function public\.create_hotel_property\(text,text\)/);
 assert.match(allMigrations,/create function public\.hotel_provision_property\(/);
 assert.match(allMigrations,/grant execute on function public\.hotel_provision_property\(text,text,text,uuid\) to service_role/);
 assert.match(allMigrations,/hotel_private\.owner_invites\(property_id,email\)/);
 assert.match(allMigrations,/hotel_claim_initial_owner/);
});
test('anonymous room reads and checkout initialization use a private atomic rate-limit RPC',()=>{
 assert.match(rateLimitMigration,/create table hotel_private\.public_room_rate_limits/);
 assert.match(rateLimitMigration,/alter table hotel_private\.public_room_rate_limits enable row level security/);
 assert.match(rateLimitMigration,/create function public\.hotel_consume_public_room_rate_limit\(/);
 assert.match(rateLimitMigration,/p_property uuid,p_scope text,p_subject_key text/);
 assert.match(rateLimitMigration,/values\(p_property,p_scope,p_subject_key,v_bucket,1\)/);
 assert.match(rateLimitMigration,/where quota\.bucket_start<excluded\.bucket_start or quota\.hits<v_limit/);
 assert.match(rateLimitMigration,/grant execute on function public\.hotel_consume_public_room_rate_limit\(uuid,text,text\) to service_role/);
});
test('Pending staff invitations can only be listed or withdrawn by their property owner',()=>{
 assert.match(allMigrations,/add column revoked_at timestamptz/);
 assert.match(allMigrations,/create function public\.hotel_list_staff_invites\(p_property uuid\)/);
 assert.match(allMigrations,/create function public\.hotel_revoke_staff_invite\(p_property uuid,p_invite uuid\)/);
 assert.match(allMigrations,/i\.claimed_by is null and i\.revoked_at is null/);
 assert.match(allMigrations,/staff\.invitation_revoked/);
 assert.match(allMigrations,/grant execute on function public\.hotel_list_staff_invites\(uuid\) to authenticated/);
 assert.match(allMigrations,/grant execute on function public\.hotel_revoke_staff_invite\(uuid,uuid\) to authenticated/);
});
test('Staff access directory and updates are owner-only, optimistic, property-scoped, and audited',()=>{
 assert.match(allMigrations,/create function public\.hotel_list_staff_access\(p_property uuid\)/);
 assert.match(allMigrations,/join auth\.users u on u\.id=m\.user_id/);
 assert.match(allMigrations,/public\.has_staff_role\(p_property,array\['owner'\]\)/);
 assert.match(allMigrations,/create function public\.hotel_update_staff_access\(/);
 assert.match(allMigrations,/for update/);
 assert.match(allMigrations,/v_target\.role is distinct from p_expected_role or v_target\.active is distinct from p_expected_active/);
 assert.match(allMigrations,/owner access cannot be changed here/);
 assert.match(allMigrations,/staff\.access_updated/);
 assert.match(allMigrations,/grant execute on function public\.hotel_list_staff_access\(uuid\) to authenticated/);
 assert.match(allMigrations,/grant execute on function public\.hotel_update_staff_access\(uuid,uuid,text,boolean,text,boolean\) to authenticated/);
});
test('Food delivery exceptions are separate from payment and only receipt redemption marks delivery complete',()=>{
 const migration=allMigrations;
 assert.match(migration,/create function public\.hotel_update_food_handoff\(/);
 assert.match(migration,/public\.has_staff_role\(p_property,array\['owner','manager','restaurant'\]\)/);
 assert.match(migration,/food\.handoff_updated/);
 assert.match(migration,/create trigger record_food_handoff_redemption after insert on public\.hotel_receipt_redemptions/);
 assert.match(migration,/set handoff_status='delivered',handoff_version=handoff_version\+1/);
 assert.match(migration,/payment\.refund\.dispatch_claimed/);
});
test('Online food preparation posts recipe stock once and flags unverifiable legacy orders',()=>{
 const migration=allMigrations;
 assert.match(migration,/add column inventory_status text not null default 'pending'/);
 assert.match(migration,/set inventory_tracked=m\.tracks_ingredients,[\s\S]*'legacy_review'/);
 assert.match(migration,/create unique index online_food_purchase_stock_line_once/);
 assert.match(migration,/create or replace function public\.hotel_update_food_preparation\(/);
 assert.match(migration,/create function public\.hotel_review_food_inventory\(/);
 assert.match(migration,/public\.has_staff_role\(p_property,array\['owner','manager'\]\)/);
 assert.match(migration,/food order inventory requires manager review/);
 assert.match(migration,/capture_food_inventory_snapshot before insert on public\.hotel_food_purchases/);
 assert.match(migration,/lock_recipe_menu_item before insert or update or delete on public\.recipe_ingredients/);
 assert.match(migration,/select \* into v_charge from public\.paystack_verified_charges/);
 assert.match(migration,/v_charge\.amount_minor<>v_order\.amount_minor/);
 assert.match(migration,/quantity_per_serving[^;]*v_order\.quantity/);
 assert.match(migration,/source_type,source_id,request_key,created_by\)/);
 assert.match(migration,/v_inventory_status:='deducted'/);
 assert.match(migration,/grant execute on function public\.hotel_update_food_preparation\(uuid,text,text\) to authenticated/);
});
test('Reservation email outbox is idempotent, leased, staff-safe, and service-role only',()=>{
 const migration=readFileSync(resolve(root,'supabase/migrations/20261207180000_reservation_email_outbox.sql'),'utf8').toLowerCase();
 const api=readFileSync(resolve(root,'server/api-core.ts'),'utf8');
 assert.match(migration,/after update of status on public\.hotel_checkout_sessions/);
 assert.match(migration,/where r\.property_id=new\.property_id[\s\S]*and r\.status='confirmed' and g\.email is not null/);
 assert.match(migration,/reservation_confirmation_notification_once/);
 assert.match(migration,/for update skip locked/);
 assert.match(migration,/claimed_until=now\(\)\+interval '2 minutes'/);
 assert.match(migration,/attempt_count between 0 and 5/);
 assert.match(migration,/hotel_finish_notification_job/);
 assert.match(migration,/grant execute on function public\.hotel_claim_notification_jobs\(integer,text\) to service_role/);
 assert.match(migration,/grant select\(id,property_id,guest_id,channel,template_key,status,scheduled_at,sent_at\)\s+on public\.notification_jobs to authenticated/);
 assert.match(api,/notification_jobs:'id,property_id,guest_id,channel,template_key,status,scheduled_at,sent_at'/);
});
test('Concierge role invitation and service enquiry access are property scoped',()=>{
 const migration=allMigrations;
 assert.match(migration,/role in \('owner','manager','front_desk','concierge','facilities','restaurant'/);
 assert.match(migration,/role in \('manager','front_desk','concierge','facilities','restaurant'/);
 assert.match(migration,/concierge_view_guest_service_enquiries/);
 assert.match(migration,/topic in \('concierge','transport'\).*has_staff_role\(property_id,array\['concierge'\]\)/s);
 assert.match(migration,/grant execute on function public\.hotel_assign_service_enquiry\(uuid,uuid,uuid,integer\) to authenticated/);
});
test('Every domain table enables property-scoped RLS',()=>{
 const names=[...schema.matchAll(/create table public\.([a-z_]+)\s*\(/g)].map(m=>m[1]);
 assert.equal(names.length,24);
 for(const name of names){
  assert.ok(schema.includes('alter table public.'+name+' enable row level security;'),'Missing RLS '+name);
  assert.ok(schema.includes(' on public.'+name+' for select to authenticated'),'Missing read policy '+name);
  assert.ok(resources.has(name),'Unexpected table '+name);
 }
});
test('Structural constraints protect bookings and cross-property relationships',()=>{
 assert.match(schema,/constraint no_overlapping_room_stays exclude using gist/);
 assert.match(schema,/daterange\(check_in,check_out,'\[\)'\) with &&/);
 assert.match(schema,/foreign key\(property_id,room_id\) references public\.rooms\(property_id,id\)/);
 assert.match(schema,/create unique index one_stock_sale_per_order_item/);
 assert.match(schema,/security_invoker=true/);
 assert.match(procedures,/pg_advisory_xact_lock/);
 assert.match(procedures,/guest_id,room_type_id,room_id/);
});
test('The browser cannot write records or claim payment success',()=>{
 assert.doesNotMatch(schema,/grant (?:insert|update|delete|all) on public\./i);
 assert.doesNotMatch(procedures,/grant execute on function public\.[^;]+ to anon;/i);
 assert.ok(!Object.values(actions).some(a=>/mark_paid|verify_payment|execute_sql/.test(a.fn)));
});
test('Inventory cycle counts require manager variance approval against the current ledger',()=>{
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205220000_inventory_cycle_count_review.sql'),'utf8').toLowerCase();
 assert.match(migration,/create table public\.stock_counts/);
 assert.match(migration,/one_pending_stock_count_per_item/);
 assert.match(migration,/has_staff_role\(p_property,array\['owner','manager','inventory'\]\)/);
 assert.match(migration,/has_staff_role\(p_property,array\['owner','manager'\]\)/);
 assert.match(migration,/hotel_submit_stock_count/);
 assert.match(migration,/hotel_decide_stock_count/);
 assert.match(migration,/v_balance<>v_count\.expected_quantity/);
 assert.match(migration,/v_status:='stale'/);
 assert.match(migration,/stock\.count_submitted/);
 assert.match(migration,/stock\.count_decided/);
});

test('Stock movement idempotency binds retries to one property, actor, item and payload',()=>{
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205143000_stock_adjustment_idempotency.sql'),'utf8').toLowerCase();
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/hotel:stock-movement:/);
 assert.match(migration,/stock_item_id is distinct from p_item/);
 assert.match(migration,/quantity_delta is distinct from p_delta/);
 assert.match(migration,/created_by is distinct from v_actor/);
 assert.match(migration,/grant execute on function public\.record_stock_adjustment/);
});
test('Purchase receipts update ordered quantity and stock in one audited idempotent transaction',()=>{
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205150000_inventory_purchasing_workflow.sql'),'utf8').toLowerCase();
 for(const fn of ['create_hotel_supplier','create_hotel_purchase_order','submit_hotel_purchase_order','approve_hotel_purchase_order','receive_hotel_purchase_order','cancel_draft_hotel_purchase_order']){
  assert.match(migration,new RegExp('create or replace function public\\.'+fn+'\\('));
  assert.match(migration,new RegExp('grant execute on function public\\.'+fn+'\\('));
 }
 assert.match(migration,/purchase_order_receipts/);assert.match(migration,/request_payload is distinct from v_payload/);
 assert.match(migration,/pg_advisory_xact_lock/);assert.match(migration,/for update/);
 assert.match(migration,/received_quantity=received_quantity\+v_quantity/);
 assert.match(migration,/stock_movements\(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key,created_by\)/);
 assert.match(migration,/inventory\.purchase_order_received/);assert.match(migration,/v_status not in \('submitted','part_received'\)/);
 assert.match(migration,/inventory\.purchase_order_approval_requested/);assert.match(migration,/inventory\.purchase_order_approved/);
 assert.match(migration,/v_status<>'pending_approval'/);
});
