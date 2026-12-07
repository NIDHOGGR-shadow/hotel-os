import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('front-desk reservation actions use the full width of staff record cards',()=>{
  const css=readFileSync(new URL('../manage.css',import.meta.url),'utf8').replace(/\s+/g,' ');
  assert.match(css,/#staffWorkspaceRecords\s*>\s*\.admin-record\s*\{\s*display:\s*block\s*\}/);
});

test('facilities records resolve maintenance room IDs to staff-visible room numbers',()=>{
  const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
  assert.match(source,/function maintenanceIssueCard\(issue,facilitiesStaff=\[\],reload=loadHousekeepingDispatch,roomNumbers=new Map\(\)\)/);
  assert.match(source,/roomNumbers\.get\(issue\.room_id\)\|\|String\(issue\.room_id\)\.slice\(-6\)/);
  assert.match(source,/housekeeping\|\|role==='facilities'\?operations\('rooms'\)/);
});

test('restaurant workspace distinguishes its empty role feed from the paid-order queue',()=>{
  const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
  assert.match(source,/No restaurant orders are assigned to this role feed\. Check paid food orders below for the active queue\./);
});

test('events and concierge use the detailed request queue without duplicate generic records',()=>{
  const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
  assert.match(source,/const requestsWorkspace=currentRole==='events'\|\|currentRole==='concierge';\s*const visibleRows=requestsWorkspace\?\[\]:rows;/);
  assert.match(source,/shown in Requests for your team below\./);
  assert.match(source,/Assigned concierge requests appear in Requests for your team below\./);
});

test('manager dashboard lead text uses a WCAG AA contrast-safe color',()=>{
  const css=readFileSync(new URL('../manage.css',import.meta.url),'utf8');
  assert.match(css,/#dashboardSection\{--admin-ink:#22252c;--admin-muted:#62676f;color:var\(--admin-ink\)\}/);
});

test('finance reconciliation table has an accessible keyboard-focusable scroll region',()=>{
  const html=readFileSync(new URL('../manage.html',import.meta.url),'utf8');
  assert.match(html,/<div class="table-wrap" role="region" aria-label="Payment reconciliation records" tabindex="0">/);
});

test('owner staff-access tab visibility survives management-tab ID assignment',()=>{
  const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
  assert.match(source,/const staffTab=document\.querySelector\('\[data-tab="staff"\]'\);\s*if\(staffTab\)staffTab\.hidden=role!=='owner';/);
});
