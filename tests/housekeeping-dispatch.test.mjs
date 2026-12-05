import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('Housekeeping dispatch is visible only to managers and owners, and clearly separates assignment from room readiness',()=>{
 const html=readFileSync(resolve(root,'manage.html'),'utf8'),js=readFileSync(resolve(root,'manage.js'),'utf8');
 assert.match(html,/id="housekeepingDispatch" hidden/);
 assert.match(html,/Assign pending checkout cleaning/);
 assert.match(html,/Assignment does not mark a room clean or change its readiness/);
 assert.match(js,/section\.hidden=!\['owner','manager'\]\.includes\(currentRole\)/);
 assert.match(js,/operations\('assign_turnover'/);
 assert.match(js,/row\.active&&row\.role==='housekeeping'/);
 assert.match(js,/Room condition is unchanged/);
 assert.match(html,/id="refreshHousekeepingDispatch"/);
});
