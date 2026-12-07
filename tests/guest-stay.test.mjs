import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import { handleGuestStay } from '../server/guest-stay.js';
import { checkoutReference } from '../server/checkout-attempt.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname,resolve } from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');

const property='22222222-2222-4222-8222-222222222222';
const attempt='33333333-3333-4333-8333-333333333333';
const reservation='44444444-4444-4444-8444-444444444444';
const reference=checkoutReference(property,attempt);
const env={
 HOTEL_PROPERTY_ID:property,HOTEL_PUBLIC_URL:'https://hotel.example',
 SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture_only_0123456789'
};
const checkout={reference,property_id:property,reservation_id:reservation,status:'verified'};
const stay={id:reservation,property_id:property,status:'confirmed',check_in:'2027-03-10',check_out:'2027-03-11'};
async function lookup({body={checkoutAttemptId:attempt},checkoutRows=[checkout],stayRows=[stay],
 changeRows=[],folioRows=[],entryRows=[],guestRows=[],rpcResult=null,rpcResults={},transferResults={},config=env,now=Date.parse('2026-12-05T12:00:00Z'),headers={'content-type':'application/json',origin:env.HOTEL_PUBLIC_URL},method='POST'}={}){
 const calls=[],responseHeaders={};
 let code,result;
 const res={setHeader(k,v){responseHeaders[k]=v},status(n){code=n;return this},json(value){result=value}};
 await handleGuestStay({method,headers,body},res,config,async (url,options)=>{
  calls.push({url:new URL(url),options});
  if(options.method==='POST'){
   const action=new URL(url).pathname.split('/').at(-1);
   if(action==='hotel_issue_guest_stay_transfer')return Response.json(transferResults.issue??null);
   if(action==='hotel_validate_guest_stay_transfer')return Response.json(transferResults.validate??null);
   if(action==='hotel_revoke_guest_stay_transfer')return Response.json(transferResults.revoke??null);
   return Response.json(Object.hasOwn(rpcResults,action)?rpcResults[action]:rpcResult);
  }
  const resource=new URL(url).pathname.split('/').at(-1);
  return Response.json({hotel_checkout_sessions:checkoutRows,reservations:stayRows,
   reservation_change_requests:changeRows,folios:folioRows,folio_entries:entryRows,guests:guestRows}[resource]||[]);
 },now);
 return {code,result,calls,responseHeaders};
}
test('a same-tab checkout attempt reads only the verified property stay summary',async()=>{
 const r=await lookup({stayRows:[{...stay,guest_name:'Excluded fixture identity',total_minor:10}]});
 assert.equal(r.code,200);
 assert.deepEqual(r.result,{status:'confirmed',checkIn:'2027-03-10',checkOut:'2027-03-11',changeStatus:null,handoffStatus:null});
 assert.equal(r.responseHeaders['Cache-Control'],'no-store');
 assert.equal(r.calls[0].url.searchParams.get('reference'),'eq.'+reference);
 assert.equal(r.calls[0].url.searchParams.get('status'),'eq.verified');
 assert.equal(r.calls[1].url.searchParams.get('id'),'eq.'+reservation);
 for(const {url,options} of r.calls){
  assert.equal(url.searchParams.get('property_id'),'eq.'+property);
  assert.equal(url.href.includes(attempt),false);
  assert.equal(options.method,undefined);
 }
});
test('payment references, unverified stays, and differently scoped records grant no stay access',async()=>{
 const invalid=await lookup({body:{reference}});
 assert.equal(invalid.code,422);
 assert.equal(invalid.calls.length,0);
 const missing=await lookup({checkoutRows:[]});
 assert.equal(missing.code,404);
 for(const bad of [{...checkout,status:'pending'},{...checkout,property_id:attempt},{...checkout,reference:reservation}]){
  const r=await lookup({checkoutRows:[bad]});
  assert.equal(r.calls.length,1);
  assert.deepEqual(r.result,missing.result);
 }
 const crossProperty=await lookup({stayRows:[{...stay,property_id:attempt}]});
 assert.equal(crossProperty.code,404);
 assert.deepEqual(crossProperty.result,missing.result);
 const crossOrigin=await lookup({headers:{'content-type':'application/json',origin:'https://other.example'}});
 assert.equal(crossOrigin.code,403);
 assert.equal(crossOrigin.calls.length,0);
});

test('same-tab guest profile is minimized and transferred access cannot read identity',async()=>{
 const guest='55555555-5555-4555-8555-555555555555';
 const result=await lookup({body:{checkoutAttemptId:attempt,view:'profile'},stayRows:[{...stay,guest_id:guest}],
  guestRows:[{id:guest,property_id:property,full_name:'Fixture Guest',email:'guest@example.test',phone:'+234 800 000 0000',staff_note:'never expose'}],
  rpcResults:{hotel_get_guest_contact_consent:{marketing:false}}});
 assert.deepEqual(result.result,{name:'Fixture Guest',email:'guest@example.test',phone:'+234 800 000 0000',marketing:false,access:'accountless'});
 assert.equal(result.calls[2].url.searchParams.get('select'),'id,property_id,full_name,email,phone');
 assert.match(result.calls[3].url.pathname,/hotel_get_guest_contact_consent$/);
 const transferred=await lookup({body:{transferCode:'stay2.'+'A'.repeat(43)+'.1796472900000',view:'profile'},transferResults:{validate:reference}});
 assert.equal(transferred.code,403);assert.equal(transferred.calls.length,0);
});

test('verified guest can save optional consent and queue bounded privacy actions without changing identity directly',async()=>{
 const consent=await lookup({body:{checkoutAttemptId:attempt,consent:{marketing:true}},rpcResults:{hotel_set_guest_contact_consent:true}});
 assert.deepEqual(consent.result,{saved:true,marketing:true});
 assert.deepEqual(JSON.parse(consent.calls[2].options.body),{p_property:property,p_reference:reference,p_marketing:true});
 const requestId='55555555-5555-4555-8555-555555555555';
 const change={requestId,kind:'contact_change',email:'NEW@example.test',phone:'+234 801 000 0000'};
 const queued=await lookup({body:{checkoutAttemptId:attempt,privacyRequest:change},rpcResults:{hotel_request_guest_privacy_action:requestId}});
 assert.deepEqual(queued.result,{recorded:true,requestId});
 assert.deepEqual(JSON.parse(queued.calls[2].options.body),{p_property:property,p_reference:reference,p_request:requestId,
  p_kind:'contact_change',p_email:'new@example.test',p_phone:'+234 801 000 0000'});
 for(const privacyRequest of [
  {...change,email:'not-an-email'},
  {...change,email:'',phone:''},
  {requestId,kind:'data_erasure',email:'guest@example.test',phone:null},
  {requestId,kind:'close_account',email:null,phone:null}
 ]){
  const invalid=await lookup({body:{checkoutAttemptId:attempt,privacyRequest}});
  assert.equal(invalid.code,422);assert.equal(invalid.calls.length,0);
 }
});

test('guest change submits only to the pending approval RPC with exact price consent and status excludes staff notes',async()=>{
 const change={requestId:'55555555-5555-4555-8555-555555555555',kind:'reschedule',reason:'Fixture travel change.',checkIn:'2027-03-15',checkOut:'2027-03-18',consentedTotalMinor:450000};
 const result=await lookup({body:{checkoutAttemptId:attempt,change},rpcResult:change.requestId});
 assert.deepEqual(result.result,{recorded:true});
 assert.equal(result.calls.length,2);
 const {url,options}=result.calls[1];
 assert.match(url.pathname,/hotel_request_guest_reservation_change$/);
 assert.deepEqual(JSON.parse(options.body),{
  p_property:property,p_reference:reference,p_request_key:change.requestId,p_kind:change.kind,
  p_reason:change.reason,p_replacement_check_in:change.checkIn,p_replacement_check_out:change.checkOut,
  p_consented_replacement_total_minor:change.consentedTotalMinor
 });
 const invalid=await lookup({body:{checkoutAttemptId:attempt,change:{...change,kind:'refund'}}});
 assert.equal(invalid.code,422);
 assert.equal(invalid.calls.length,0);
 const status=await lookup({changeRows:[{kind:'reschedule',status:'pending',decision_note:'Private staff note'}]});
 assert.deepEqual(status.result.changeStatus,{kind:'reschedule',status:'pending'});
 assert.equal(status.calls[2].url.searchParams.get('requested_by'),'is.null');
 assert.equal(status.calls[2].url.searchParams.get('order'),'created_at.desc,id.desc');
});
test('guest reschedule requires an explicit positive total; cancellation carries no price consent',async()=>{
 const change={requestId:'55555555-5555-4555-8555-555555555555',kind:'reschedule',reason:'Fixture travel change.',checkIn:'2027-03-15',checkOut:'2027-03-18'};
 for(const consentedTotalMinor of [undefined,null,0,1.5,'450000']){
  const invalid=await lookup({body:{checkoutAttemptId:attempt,change:{...change,consentedTotalMinor}}});
  assert.equal(invalid.code,422);assert.equal(invalid.calls.length,0);
 }
 const cancel={requestId:change.requestId,kind:'cancel',reason:change.reason,checkIn:null,checkOut:null,consentedTotalMinor:null};
 const result=await lookup({body:{checkoutAttemptId:attempt,change:cancel},rpcResult:cancel.requestId});
 assert.equal(result.code,200);
 assert.equal(JSON.parse(result.calls[1].options.body).p_consented_replacement_total_minor,null);
});
test('guest quote uses verified checkout, fixed dates and a sanitized server quote',async()=>{
 const quote={currency:'NGN',originalTotalMinor:150000,replacementTotalMinor:450000,differenceMinor:300000,nightlyRateMinor:150000,nights:3};
 const result=await lookup({body:{checkoutAttemptId:attempt,view:'quote',quote:{checkIn:'2027-03-15',checkOut:'2027-03-18'}},rpcResult:quote});
 assert.equal(result.code,200);
 assert.deepEqual(result.result,{...quote,checkIn:'2027-03-15',checkOut:'2027-03-18',availability:'subject_to_hotel_approval'});
 assert.match(result.calls[2].url.pathname,/hotel_quote_guest_reschedule$/);
 assert.deepEqual(JSON.parse(result.calls[2].options.body),{p_property:property,p_reference:reference,p_replacement_check_in:'2027-03-15',p_replacement_check_out:'2027-03-18'});
 const invalid=await lookup({body:{checkoutAttemptId:attempt,view:'quote',quote:{checkIn:'2027-03-18',checkOut:'2027-03-15'}}});
 assert.equal(invalid.code,422);assert.equal(invalid.calls.length,0);
 const transferred=await lookup({body:{transferCode:'stay2.'+'A'.repeat(43)+'.1796472900000',view:'quote',quote:{checkIn:'2027-03-15',checkOut:'2027-03-18'}},transferResults:{validate:reference}});
 assert.equal(transferred.code,403);
});
test('My Stay keeps approval status and original-stay reassurance visible outside the hidden request form',()=>{
 const ui=readFileSync(resolve(root,'guest-stay.js'),'utf8');
 assert.match(ui,/changeStatus=document\.getElementById\('stay-change-status'\)/);
 assert.match(ui,/form\.hidden=!attempt\|\|stay\.status!=='confirmed'\|\|\['pending','executing','review_required'\]\.includes\(change\?\.status\)/);
 assert.match(ui,/if\(\['pending','executing'\]\.includes\(change\.status\)\)\s+changeStatus\.textContent\+=' The original stay remains unchanged until the hotel approves the request\.'/);
 assert.match(ui,/else if\(change\.status==='review_required'\)\s+changeStatus\.textContent\+=' Your original stay is still active\. Contact the hotel to complete this request; no cancellation or date change has been applied\.'/);
});

test('A folio statement requires verified same-tab access and excludes private data',async()=>{
 const body={checkoutAttemptId:attempt,view:'statement'};
 const statement={currency:'NGN',checkIn:stay.check_in,checkOut:stay.check_out,through:'2027-03-11T10:00:00Z',hasMore:false,
  entries:[{kind:'payment',amountMinor:150000,postedAt:'2027-03-10T10:00:00Z',sourceId:reservation}],internalNote:'Hidden'};
 const options={body,stayRows:[{...stay,currency:'NGN'}]};
 const result=await lookup({...options,rpcResults:{hotel_guest_folio_statement:statement}});
 assert.equal(result.code,200);
 assert.deepEqual(result.result,{currency:'NGN',checkIn:stay.check_in,checkOut:stay.check_out,through:statement.through,
  entries:[{kind:'payment',amountMinor:150000,postedAt:'2027-03-10T10:00:00Z'}]});
 assert.deepEqual(JSON.parse(result.calls[2].options.body),{p_property:property,p_reference:reference});
 const tooMany=await lookup({...options,rpcResults:{hotel_guest_folio_statement:{...statement,hasMore:true,entries:[]}}});
 assert.equal(tooMany.code,422);
 const transferred=await lookup({body:{view:'statement',transferCode:'stay2.'+'A'.repeat(43)+'.1796472900000'}});
 assert.equal(transferred.code,403);assert.equal(transferred.calls.length,0);
});
test('guest folio is bounded, property-scoped, and returns only posted entry fields',async()=>{
 const folio='55555555-5555-4555-8555-555555555555';
 const body={checkoutAttemptId:attempt,view:'folio'};
 const options={body,stayRows:[{...stay,currency:'NGN'}],folioRows:[{id:folio,property_id:property,reservation_id:reservation}]};
 const payment={kind:'payment',amount_minor:150000,created_at:'2027-03-10T12:00:00Z',description:'Internal fixture note'};
 const result=await lookup({...options,entryRows:Array(51).fill(payment)});
 assert.equal(result.code,200);
 assert.equal(result.result.hasMore,true);
 assert.equal(result.result.entries.length,50);
 assert.deepEqual(result.result.entries[0],{kind:'payment',amountMinor:150000,postedAt:payment.created_at});
 assert.equal(result.calls[2].url.searchParams.get('reservation_id'),'eq.'+reservation);
 assert.equal(result.calls[3].url.searchParams.get('folio_id'),'eq.'+folio);
 for(const {url,options:requestOptions} of result.calls){
  assert.equal(url.searchParams.get('property_id'),'eq.'+property);
  assert.equal(requestOptions.method,undefined);
 }
 const empty=await lookup({...options,folioRows:[]});
 assert.deepEqual(empty.result,{currency:'NGN',entries:[],hasMore:false});
 const wrong=await lookup({...options,folioRows:[{id:folio,property_id:attempt,reservation_id:reservation}]});
 assert.equal(wrong.code,503);
 assert.equal(wrong.calls.length,3);
 const unverified=await lookup({...options,checkoutRows:[]});
 assert.equal(unverified.code,404);
 assert.equal(unverified.calls.length,1);
});

test('verified guest handoff queues only an arrival or departure request',async()=>{
 const handoff={requestId:'55555555-5555-4555-8555-555555555555',category:'arrival_handoff'};
 const result=await lookup({body:{checkoutAttemptId:attempt,handoff},rpcResult:handoff.requestId});
 assert.deepEqual(result.result,{recorded:true});
 assert.equal(result.calls.length,2);
 const {url,options}=result.calls[1];
 assert.match(url.pathname,/hotel_request_stay_handoff$/);
 assert.deepEqual(JSON.parse(options.body),{p_property:property,p_reference:reference,p_request:handoff.requestId,p_category:handoff.category});
 const invalid=await lookup({body:{checkoutAttemptId:attempt,handoff:{...handoff,category:'cancel'}}});
 assert.equal(invalid.code,422);
 assert.equal(invalid.calls.length,0);
 const unverified=await lookup({body:{checkoutAttemptId:attempt,handoff},checkoutRows:[]});
 assert.equal(unverified.code,404);
 assert.equal(unverified.calls.length,1);
});

test('transfer code binds to one verified stay, expires, and cannot submit mutations or renew itself',async()=>{
 const now=Date.parse('2026-12-05T12:00:00Z');
 const issued=await lookup({now,body:{checkoutAttemptId:attempt,view:'transfer'},transferResults:{issue:true}});
 assert.equal(issued.code,200);
 assert.equal(issued.result.expiresAt,now+900000);
 assert.match(issued.result.code,/^stay2\.[A-Za-z0-9_-]{43}\.\d{13}$/);
 assert.equal(issued.result.code.includes(reference),false);
 assert.equal(issued.calls.length,3);
 const issueCall=issued.calls[2],issueBody=JSON.parse(issueCall.options.body),token=issued.result.code.split('.')[1];
 assert.match(issueCall.url.pathname,/hotel_issue_guest_stay_transfer$/);
 assert.equal(issueBody.p_property,property);
 assert.equal(issueBody.p_reference,reference);
 assert.equal(issueBody.p_token_hash,createHash('sha256').update(token).digest('hex'));
 assert.equal(issueBody.p_expires_at,new Date(now+900000).toISOString());
 const transferCode=issued.result.code;

 const view=await lookup({now:now+1,body:{transferCode},transferResults:{validate:reference}});
 assert.equal(view.code,200);
 assert.equal(view.result.status,'confirmed');
 assert.match(view.calls[0].url.pathname,/hotel_validate_guest_stay_transfer$/);
 assert.equal(view.calls[1].url.searchParams.get('reference'),'eq.'+reference);
 assert.ok(view.calls.every(({url})=>!url.href.includes(transferCode)));

 for(const fields of [{view:'transfer'},{change:{}},{handoff:{}}]){
  const denied=await lookup({now,body:{transferCode,...fields}});
  assert.equal(denied.code,403);
  assert.equal(denied.calls.length,0);
 }

 const expired=await lookup({now:issued.result.expiresAt,body:{transferCode}});
 const tokenParts=transferCode.split('.');tokenParts[1]=(tokenParts[1].startsWith('A')?'B':'A')+tokenParts[1].slice(1);
 const tampered=await lookup({now,body:{transferCode:tokenParts.join('.')}});
 const foreign=await lookup({now,body:{transferCode},transferResults:{validate:null},config:{...env,HOTEL_PROPERTY_ID:reservation}});
 for(const denied of [expired,tampered,foreign]){
  assert.equal(denied.code,404);
 }
 assert.equal(expired.calls.length,0);
 assert.equal(tampered.calls.length,1);
 assert.equal(foreign.calls.length,1);
 const unverified=await lookup({now,body:{checkoutAttemptId:attempt,view:'transfer'},checkoutRows:[]});
 assert.equal(unverified.code,404);
 assert.equal(unverified.result.code,undefined);
});

test('closing transferred access revokes the token server-side and permits retries after uncertain acknowledgements',async()=>{
 const token='A'.repeat(43),transferCode='stay2.'+token+'.'+(Date.parse('2026-12-05T12:00:00Z')+900000);
 const tokenHash=createHash('sha256').update(token).digest('hex');
 const revoked=await lookup({body:{transferCode,revokeTransfer:true},transferResults:{revoke:true}});
 assert.equal(revoked.code,200);
 assert.deepEqual(revoked.result,{revoked:true});
 assert.match(revoked.calls[0].url.pathname,/hotel_revoke_guest_stay_transfer$/);
 assert.deepEqual(JSON.parse(revoked.calls[0].options.body),{p_property:property,p_token_hash:tokenHash});
 const failed=await lookup({body:{transferCode,revokeTransfer:true},transferResults:{revoke:false}});
 assert.equal(failed.code,404);
 const malformed=await lookup({body:{transferCode,revokeTransfer:true,view:'folio'}});
 assert.equal(malformed.code,422);
 assert.equal(malformed.calls.length,0);
});

test('public review requires explicit consent and original verified completed stay',async()=>{
 const review={action:'submit',rating:4,comment:'A verified guest review.',consentVersion:1};
 const complete={...stay,status:'checked_out'};
 for(const bad of [{...review,consentVersion:0},{...review,rating:6},{...review,comment:'short'},{...review,unknown:true}]){
  const r=await lookup({body:{checkoutAttemptId:attempt,review:bad},stayRows:[complete]});assert.equal(r.code,422);assert.equal(r.calls.length,0);
 }
 const uncompleted=await lookup({body:{checkoutAttemptId:attempt,review},stayRows:[stay]});assert.equal(uncompleted.code,403);assert.equal(uncompleted.calls.length,2);
 const record={status:'pending',rating:4,comment:review.comment,version:1};
 const r=await lookup({body:{checkoutAttemptId:attempt,review},stayRows:[complete],rpcResults:{hotel_guest_review:{...record,privateReference:reference}}});
 assert.equal(r.code,200);assert.deepEqual(r.result,record);const call=r.calls.at(-1);assert.match(call.url.pathname,/\/rpc\/hotel_guest_review$/);assert.deepEqual(JSON.parse(call.options.body),{p_property:property,p_reference:reference,p_action:'submit',p_rating:4,p_comment:review.comment,p_consent_version:1});
});
test('review view and withdrawal cannot use a transferred credential or be combined with unrelated mutations',async()=>{
 const now=Date.parse('2026-12-05T12:00:00Z'),code='stay2.'+'a'.repeat(43)+'.'+(now+60000);
 for(const fields of [{view:'review'},{review:{action:'withdraw'}}]){
  const r=await lookup({body:{transferCode:code,...fields},now});assert.equal(r.code,403);assert.equal(r.calls.length,0);
 }
 const mixed=await lookup({body:{checkoutAttemptId:attempt,view:'review',consent:{marketing:true}}});assert.equal(mixed.code,422);assert.equal(mixed.calls.length,0);
 const r=await lookup({body:{checkoutAttemptId:attempt,review:{action:'withdraw'}},stayRows:[{...stay,status:'checked_out'}],rpcResults:{hotel_guest_review:{status:'withdrawn',rating:null,comment:'',version:3}}});assert.equal(r.code,200);assert.equal(r.result.status,'withdrawn');assert.equal(JSON.parse(r.calls.at(-1).options.body).p_action,'withdraw');
});
