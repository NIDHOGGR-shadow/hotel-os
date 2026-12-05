import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('Event enquiries are clearly unconfirmed and managers can route them to active front desk staff',()=>{
 const js=readFileSync(resolve(root,'manage.js'),'utf8');
 assert.match(js,/This is an enquiry only\. Check event dates, space and capacity before confirming arrangements/);
 assert.match(js,/const eventRouting=record\.kind==='event'/);
 assert.match(js,/const action=eventRouting\?'assign_event_enquiry':conciergeRouting\?'assign_service_enquiry':'assign_facility_enquiry'/);
 assert.match(js,/staff\.some\(person=>person\.user_id===record\.assigned_to\)/);
 assert.match(js,/record\.version\+=1/);
 assert.match(js,/Event availability is not confirmed/);
});
test('Concierge requests have a dedicated role, inbox, and separate unconfirmed assignment flow',()=>{
 const js=readFileSync(resolve(root,'manage.js'),'utf8'),page=readFileSync(resolve(root,'manage.html'),'utf8');
 const migration=readFileSync(resolve(root,'supabase/migrations/20261205180000_concierge_dispatch.sql'),'utf8')+
  readFileSync(resolve(root,'supabase/migrations/20261205190000_facility_appointment_dispatch.sql'),'utf8');
 assert.match(js,/concierge:\{resource:'guest_enquiries',title:'Concierge requests'/);
 assert.match(js,/record\.kind==='service'&&\['concierge','transport'\]\.includes\(record\.topic\)/);
 assert.match(js,/Assigned\. Transport or concierge fulfillment is not confirmed/);
 assert.match(page,/<option value="concierge">Concierge<\/option>/);
 assert.match(migration,/kind='service' and topic in \('concierge','transport'\)/);
 assert.match(migration,/staff_memberships_role_check/);
 assert.match(migration,/hotel_assign_service_enquiry/);
 assert.match(migration,/hotel_assign_facility_enquiry/);
 assert.match(js,/facilityRouting=record\.kind==='service'&&record\.topic==='facility_appointment'/);
 assert.match(js,/eventRouting\?frontDeskStaff:conciergeRouting\?conciergeStaff:facilityStaff/);
 assert.match(js,/This is an appointment request only\. Check facility availability before confirming a time/);
 assert.match(page,/<option value="facilities">Facilities<\/option>/);
});
