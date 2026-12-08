import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {actions,validateAction,ApiError} from '../server/api-core.ts';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
test('staff privacy actions are strictly shaped',()=>{
 assert.equal(actions.list_guest_privacy_requests.fn,'hotel_list_guest_privacy_requests');
 assert.deepEqual(validateAction('list_guest_privacy_requests',{p_property:'22222222-2222-4222-8222-222222222222'}).params,
  {p_property:'22222222-2222-4222-8222-222222222222'});
 assert.equal(validateAction('decide_guest_privacy_request',{p_property:'22222222-2222-4222-8222-222222222222',
  p_request:'33333333-3333-4333-8333-333333333333',p_status:'completed'}).params.p_status,'completed');
 assert.throws(()=>validateAction('decide_guest_privacy_request',{p_property:'22222222-2222-4222-8222-222222222222',
  p_request:'33333333-3333-4333-8333-333333333333',p_status:'deleted'}),ApiError);
});

test('guest privacy UI keeps identity off transferred access and exposes accessible statuses',()=>{
 const html=readFileSync(resolve(root,'stay.html'),'utf8'),ui=readFileSync(resolve(root,'guest-stay.js'),'utf8');
 assert.match(html,/This is accountless access/);
 assert.match(html,/id="stay-profile-status" role="status" aria-live="polite"/);
 assert.match(html,/id="stay-consent-status" role="status" aria-live="polite"/);
 assert.match(html,/id="stay-contact-status" role="status" aria-live="polite"/);
 assert.match(html,/id="stay-data-status" role="status" aria-live="polite"/);
 assert.match(ui,/send\(\{view:'profile'\}\)/);
 assert.match(ui,/sessionStorage\.removeItem\('hotel-os\.room-checkout-attempt\.v1'\)/);
 assert.match(ui,/accessTtl=30\*60\*1000/);
});

test('guest privacy retries reuse request IDs for unchanged actions',()=>{
 const ui=readFileSync(resolve(root,'guest-stay.js'),'utf8');
 assert.match(ui,/const pendingContactPrivacyRequests=new Map\(\)/);
 assert.match(ui,/pendingContactPrivacyRequests\.get\(fingerprint\)/);
 assert.match(ui,/pendingContactPrivacyRequests\.set\(fingerprint,requestId\)/);
 assert.match(ui,/pendingContactPrivacyRequests\.delete\(fingerprint\)/);
 assert.match(ui,/const pendingDataPrivacyRequests=new Map\(\)/);
 assert.match(ui,/pendingDataPrivacyRequests\.get\(kind\)/);
 assert.match(ui,/pendingDataPrivacyRequests\.delete\(kind\)/);
});

test('staff UI separates front-desk triage from owner or manager decisions',()=>{
 const ui=readFileSync(resolve(root,'manage.js'),'utf8');
 assert.match(ui,/privacyReviewRoles=new Set\(\['owner','manager','front_desk'\]\)/);
 assert.match(ui,/\['owner','manager'\]\.includes\(role\)/);
 assert.match(ui,/Contact changes are not applied automatically/);
});
