import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const manage=readFileSync(resolve(root,'manage.js'),'utf8');
const html=readFileSync(resolve(root,'manage.html'),'utf8');

test('Audit review is manager-only and renders metadata without private event details',()=>{
 assert.match(html,/id="auditReview" hidden/);
 assert.match(html,/id="auditReviewList"/);
 assert.match(manage,/const allowed=\['owner','manager'\]\.includes\(currentRole\)/);
 assert.match(manage,/section\.hidden=!allowed/);
 assert.match(manage,/operations\('audit_events'\)/);
 assert.match(manage,/event\.action/);
 assert.match(manage,/event\.entity_type/);
 assert.doesNotMatch(manage,/event\.details/);
});
