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
test('Every allowed mutation is implemented as an explicit role-protected RPC',()=>{
 for(const {fn} of Object.values(actions)){
  assert.ok((allMigrations.includes('create function public.'+fn+'(')||allMigrations.includes('create or replace function public.'+fn+'(')),'Missing function '+fn);
  assert.ok(allMigrations.includes('grant execute on function public.'+fn+'('),'Missing grant '+fn);
 }
 assert.equal(Object.keys(actions).length,29);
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
test('Stock movement idempotency binds retries to one property, actor, item and payload',()=>{
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205143000_stock_adjustment_idempotency.sql'),'utf8').toLowerCase();
 assert.match(migration,/pg_advisory_xact_lock/);
 assert.match(migration,/hotel:stock-movement:/);
 assert.match(migration,/stock_item_id is distinct from p_item/);
 assert.match(migration,/quantity_delta is distinct from p_delta/);
 assert.match(migration,/created_by is distinct from v_actor/);
 assert.match(migration,/grant execute on function public\.record_stock_adjustment/);
});
