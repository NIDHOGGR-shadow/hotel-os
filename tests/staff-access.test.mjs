import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const page=readFileSync(resolve(root,'manage.html'),'utf8');
const script=readFileSync(resolve(root,'manage.js'),'utf8');

test('Owner staff access screen has accessible refresh and status controls',()=>{
 assert.match(page,/id="refreshStaffMembers"/);
 assert.match(page,/id="staffMembersStatus"[^>]*role="status"[^>]*aria-live="polite"/);
 assert.match(page,/Ownership changes require a separate process/);
});

test('Owner staff invitation area explains withdrawal and provides live status controls',()=>{
 assert.match(page,/id="refreshStaffInvites"/);
 assert.match(page,/id="staffInvitesStatus"[^>]*role="status"[^>]*aria-live="polite"/);
 assert.match(page,/a withdrawn invitation cannot grant access/i);
 assert.match(script,/operations\('list_staff_invites',\{p_property:config\.propertyId\}\)/);
 assert.match(script,/operations\('revoke_staff_invite'/);
 assert.match(script,/window\.confirm\('Withdraw hotel access for '/);
 assert.match(script,/void loadStaffInvites\(\)/);
});

test('Staff directory and mutations are hidden behind an owner-only view and use database actions',()=>{
 assert.match(script,/if\(currentRole!=='owner'\)return;/);
 assert.match(script,/operations\('list_staff_access',\{p_property:config\.propertyId\}\)/);
 assert.match(script,/operations\('update_staff_access'/);
 assert.match(script,/p_expected_role:person\.role,p_expected_active:person\.active/);
 assert.match(script,/roleSelect\.value=person\.role/);
 assert.match(script,/activeSelect\.value=String\(person\.active\)/);
 assert.match(script,/window\.confirm\('Deactivate '/);
 assert.match(script,/staff access updated\. The account change is recorded in the hotel audit log\./i);
 assert.match(script,/save\.disabled=roleSelect\.value===person\.role&&activeSelect\.value===String\(person\.active\)/);
});
