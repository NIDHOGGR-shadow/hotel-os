import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('Completed turnover stays unavailable until the five-item manager inspection passes',()=>{
 const page=readFileSync(resolve(root,'manage.html'),'utf8'),js=readFileSync(resolve(root,'manage.js'),'utf8');
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205200000_housekeeping_inspection_maintenance.sql'),'utf8');
 assert.match(page,/Completed cleaning awaiting inspection/);
 assert.match(js,/bathroom:'Bathroom cleaned'/);assert.match(js,/linen:'Linen changed'/);
 assert.match(js,/surfaces:'Surfaces clean'/);assert.match(js,/amenities:'Amenities restocked'/);assert.match(js,/safety:'Safety check'/);
 assert.match(js,/operations\('inspect_turnover'/);assert.match(js,/Room remains unavailable/);
 assert.match(migration,/then 'pending' else inspection_status end/);assert.match(migration,/condition=case when p_outcome='passed' then 'ready'/);
 assert.match(migration,/Room needs an approved cleaning inspection before it can be ready/);
});
test('Maintenance escalation is durable, assigned to facilities, and routes rooms back through cleaning',()=>{
 const js=readFileSync(resolve(root,'manage.js'),'utf8');
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205200000_housekeeping_inspection_maintenance.sql'),'utf8');
 assert.match(js,/Escalate maintenance/);assert.match(js,/operations\('assign_maintenance_issue'/);
 assert.match(js,/operations\('update_maintenance_issue'/);assert.match(js,/room returned to housekeeping/);
 assert.match(migration,/create table public\.room_maintenance_issues/);
 assert.match(migration,/assigned_to=auth\.uid\(\).*has_staff_role\(property_id,array\['facilities'\]\)/s);
 assert.match(migration,/set status='pending',inspection_status='reclean'/);
});
