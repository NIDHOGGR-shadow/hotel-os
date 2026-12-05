import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('Event enquiries are clearly unconfirmed and managers can route them to active front desk staff',()=>{
 const js=readFileSync(resolve(root,'manage.js'),'utf8');
 assert.match(js,/This is an enquiry only\. Check event dates, space and capacity before confirming arrangements/);
 assert.match(js,/record\.kind==='event'&&\['owner','manager'\]\.includes\(currentRole\)/);
 assert.match(js,/operations\('assign_event_enquiry'/);
 assert.match(js,/frontDeskStaff\.some\(person=>person\.user_id===record\.assigned_to\)/);
 assert.match(js,/record\.version\+=1/);
 assert.match(js,/Event availability is not confirmed/);
});
