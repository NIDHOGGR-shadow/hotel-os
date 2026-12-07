import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

// Full original browser scripts, isolated DOM and controlled read responses.
// No network, real staff credentials, payments, database or production data.
const sourceRoot=process.env.CURRENT4_SOURCE_ROOT||fileURLToPath(new URL('../',import.meta.url));
const source=name=>readFileSync(resolve(sourceRoot,name),'utf8');
class Element {
 constructor(){this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.disabled=false;this.value='';this._text='';this.isConnected=true;}
 set textContent(v){this._text=String(v);this.children=[];}
 get textContent(){return this._text+this.children.map(x=>x.textContent).join('');}
 addEventListener(k,fn){this.listeners[k]=fn;}
 setAttribute(k,v){this.attributes[k]=v;}
 reset(){}
 reportValidity(){return true;}
 focus(){}
 select(){}
 replaceChildren(...xs){for(const x of this.children)x.isConnected=false;this._text='';this.children=xs;}
 append(...xs){this.children.push(...xs);}
 prepend(...xs){this.children=this.children.filter(x=>!xs.includes(x));this.children.unshift(...xs);}
 querySelector(){return new Element();}
}
function dom(){
 const nodes=new Map();const get=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
 const form=get('stay-change');
 form.elements={kind:new Element()};form.elements.kind.value='reschedule';form.reportValidity=()=>true;form.reset=()=>{};
 form.querySelector=()=>get('stay-change-submit');
 return {get,document:{getElementById:get,createElement:()=>new Element()}};
}
const tick=()=>new Promise(r=>setImmediate(r));
const response=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
const date='2027-03-10T12:00:00Z';
const entry=(kind,amountMinor)=>({kind,amountMinor,postedAt:date});
const stay={status:'confirmed',checkIn:'2027-03-10',checkOut:'2027-03-11'};
async function guest(initialStay=stay){
 const d=dom(),calls=[];let next=()=>response({currency:'NGN',entries:[],hasMore:false});
 const quote=(checkIn,checkOut)=>response({currency:'NGN',originalTotalMinor:150000,replacementTotalMinor:450000,differenceMinor:300000,nightlyRateMinor:150000,nights:3,checkIn,checkOut,availability:'subject_to_hotel_approval'});
 const fetch=async(url,options)=>{
  assert.equal(url,'/api/guest-stay');assert.equal(options.method,'POST');assert.equal(options.cache,'no-store');
  const body=JSON.parse(options.body);calls.push(body);
  assert.equal(body.checkoutAttemptId,'synthetic-attempt');
  assert.ok(Object.keys(body).every(k=>['checkoutAttemptId','view','quote','change'].includes(k)),'Only declared guest requests are sent');
  if(body.view==='folio')return next();
  if(body.view==='quote')return quote(body.quote.checkIn,body.quote.checkOut);
  if(body.change)return response({recorded:true});
  return response(initialStay);
 };
 const fixtureFormData=class{get(key){return ({kind:d.get('stay-change').elements.kind.value,reason:'Guest travel needs changed.',checkIn:d.get('stay-new-in').value,checkOut:d.get('stay-new-out').value})[key]??null;}};
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage:{getItem:k=>k==='hotel-os.room-checkout-attempt.v1'?'synthetic-attempt':null},fetch,AbortSignal,Intl,Date,BigInt,FormData:fixtureFormData,crypto:{randomUUID:()=> '55555555-5555-4555-8555-555555555555'}},{filename:'guest-stay.js'});
 await tick();assert.equal(d.get('stay-folio').hidden,false);
 return {...d,calls,set:fn=>{next=fn;},click:()=>d.get('stay-folio-button').listeners.click(),refresh:()=>d.get('stay-refresh').listeners.click(),
  quote:()=>d.get('stay-price-quote-button').listeners.click(),accept:()=>{d.get('stay-price-consent-check').checked=true;d.get('stay-price-consent-check').listeners.change();},
  sendChange:()=>d.get('stay-change').listeners.submit({preventDefault(){}}),status:()=>d.get('stay-folio-status').textContent,entries:()=>d.get('stay-folio-entries').children};
}
const historical=(records,summary={reconciledCount:0,reconciledMinor:0,attentionCount:0})=>({records,summary,currency:'NGN',summaryBasis:'historical_gross_ledger_match',generatedAt:date,coverage:{truncated:false}});
const record=(reference,status,reconciliation,amountMinor=12345,paidAt=null)=>({reference,kind:'room',status,reconciliation,amountMinor,paidAt,createdAt:date,currency:'NGN'});
async function finance(initial){
 const d=dom(),calls=[];let report=()=>response(initial),audit=()=>response({},503);const window={};
 vm.runInNewContext(source('manage-finance.js'),{document:d.document,window,withToken:async()=>'synthetic-read-token',
 config:{propertyId:'00000000-0000-4000-8000-000000000001'},operations:async action=>{assert.equal(action,'list_reconciliation_reviews');return {data:[]};},fetch:async(url,opts)=>{
  assert.ok(url.startsWith('/api/admin-reconciliation?'));assert.equal(opts.method,undefined);assert.equal(opts.cache,'no-store');calls.push(url);
  return url.includes('payment-audit')?audit():report();
 },Intl,Date,BigInt},{filename:'manage-finance.js'});
 window.HotelFinance.open('owner');await tick();
 return {...d,calls,window,setReport:fn=>{report=fn;},setAudit:fn=>{audit=fn;},refresh:()=>d.get('refresh').listeners.click(),rows:()=>d.get('reportRows').children,filter:()=>d.get('exceptionsTab').listeners.click(),metric:id=>d.get(id).textContent};
}
const rowState=row=>row.children[4].children[0].textContent;
const auditNote=row=>row.children[4].children.at(-1).textContent;
const auditClick=row=>row.children[4].children.at(-2).listeners.click();

test('F4-01: absent folio/empty posted history never implies zero balance',async()=>{
 const g=await guest();await g.click();assert.equal(g.entries().length,0);assert.match(g.status(),/Balance unavailable/);assert.match(g.status(),/not a complete statement/);assert.equal(g.get('stay-folio-button').disabled,false);
});
test('My Stay explains recovery after declined or expired requests and keeps the original active',async()=>{
 for(const state of ['declined','expired']){
  const g=await guest({...stay,changeStatus:{kind:'reschedule',status:state}});
  const status=g.get('stay-change-status');
  assert.equal(status.hidden,false);
  assert.match(status.textContent,/original stay remains active and unchanged/i);
  assert.match(status.textContent,/send a new request below if the booking terms allow/i);
  assert.equal(g.get('stay-change').hidden,false);
 }
});
test('My Stay explains missing and reversed replacement dates before asking for a price estimate',async()=>{
 const g=await guest();
 await g.quote();assert.match(g.get('stay-price-quote-status').textContent,/choose both check-in and check-out dates/i);
 g.get('stay-new-in').value='2027-03-18';g.get('stay-new-out').value='2027-03-15';
 await g.quote();assert.match(g.get('stay-price-quote-status').textContent,/check-out must be later than check-in/i);
 assert.equal(g.calls.filter(call=>call.view==='quote').length,0);
});
test('My Stay requires a current-date quote and explicit consent before a hotel review request',async()=>{
 const g=await guest(),submit=g.get('stay-change-submit'),checkIn=g.get('stay-new-in'),checkOut=g.get('stay-new-out');
 assert.equal(submit.disabled,true);
 checkIn.value='2027-03-15';checkOut.value='2027-03-18';
 g.get('stay-new-in').listeners.input();
 await g.quote();assert.equal(g.get('stay-price-consent').hidden,false);assert.equal(submit.disabled,true);
 assert.match(g.get('stay-price-quote-summary').textContent,/estimated replacement room total/i);
 assert.match(g.get('stay-price-quote-summary').textContent,/increase of/);
 g.accept();assert.equal(submit.disabled,false);
 await g.sendChange();
 assert.equal(g.calls.find(call=>call.change)?.change.consentedTotalMinor,450000);
 assert.match(g.get('stay-change-message').textContent,/original stay remains in place/i);
});
test('My Stay revokes transferred access before removing the local code and reloading',async()=>{
 const d=dom(),calls=[],removed=[],code='stay2.'+'A'.repeat(43)+'.1796472900000';let reloads=0;
 const sessionStorage={getItem:key=>key==='hotel-os.read-only-stay-transfer.v1'?code:null,removeItem:key=>removed.push(key)};
 const fetch=async(_url,options)=>{
  const body=JSON.parse(options.body);calls.push(body);
  return response(body.revokeTransfer?{revoked:true}:stay);
 };
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage,fetch,AbortSignal,Intl,Date,BigInt,
  location:{reload(){reloads++;}}},{filename:'guest-stay.js'});
 await tick();
 assert.equal(d.get('stay-transfer-close').hidden,false);
 d.get('stay-transfer-close').listeners.click();
 await tick();
 assert.deepEqual(calls[1],{transferCode:code,revokeTransfer:true});
 assert.deepEqual(removed,['hotel-os.read-only-stay-transfer.v1']);
 assert.equal(reloads,1);
});
test('the original checkout tab can create and revoke the read-only code it shares',async()=>{
 const d=dom(),calls=[],code='stay2.'+'B'.repeat(43)+'.1796472900000';let reloads=0;
 const sessionStorage={getItem:key=>key==='hotel-os.room-checkout-attempt.v1'?'synthetic-attempt':null,removeItem(){throw Error('Origin tab must retain checkout state');}};
 const fetch=async(_url,options)=>{
  const body=JSON.parse(options.body);calls.push(body);
  if(body.view==='transfer')return response({code,expiresAt:1796472900000});
  if(body.revokeTransfer)return response({revoked:true});
  return response(stay);
 };
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage,fetch,AbortSignal,Intl,Date,BigInt,
  location:{reload(){reloads++;}}},{filename:'guest-stay.js'});
 await tick();
 await d.get('stay-transfer-button').listeners.click();
 assert.equal(d.get('stay-transfer-close').hidden,false);
 assert.equal(d.get('stay-transfer-value').value,code);
 await d.get('stay-refresh').listeners.click();
 assert.equal(d.get('stay-transfer-close').hidden,false);
 assert.equal(d.get('stay-transfer-value').value,code,'refresh preserves the active code needed to revoke it');
 d.get('stay-transfer-close').listeners.click();
 await tick();
 assert.deepEqual(calls[1],{checkoutAttemptId:'synthetic-attempt',view:'transfer'});
 assert.deepEqual(calls[2],{checkoutAttemptId:'synthetic-attempt'});
 assert.deepEqual(calls[3],{transferCode:code,revokeTransfer:true});
 assert.equal(d.get('stay-transfer-close').hidden,true);
 assert.equal(d.get('stay-transfer-output').hidden,true);
 assert.equal(d.get('stay-transfer-button').disabled,false);
 assert.equal(reloads,0);
 assert.match(d.get('stay-status').textContent,/Access code revoked/);
});
test('F4-02: all valid nonnegative magnitudes render by kind, including refund, reversal and adjustment',async()=>{
 const g=await guest();const kinds=['room_charge','restaurant_charge','adjustment','payment','refund','reversal'];
 g.set(()=>response({currency:'NGN',entries:kinds.map(k=>entry(k,123456)),hasMore:false}));await g.click();assert.equal(g.entries().length,6);
 for(const [i,label] of ['Room charge','Restaurant charge','Adjustment','Payment','Refund','Reversal'].entries()){assert.ok(g.entries()[i].textContent.startsWith(label+' · '));assert.match(g.entries()[i].textContent,/1,234\.56/);}
 assert.match(g.status(),/Balance unavailable/);
});
test('F4-03: exact minor-unit rendering at safe integer boundary, no floating cent drift',async()=>{
 const g=await guest();g.set(()=>response({currency:'NGN',entries:[entry('refund',9007199254740991),entry('adjustment',0)],hasMore:false}));await g.click();assert.match(g.entries()[0].textContent,/90,071,992,547,409\.91/);assert.match(g.entries()[1].textContent,/0\.00/);
});
test('F4-04: partial 50-entry history stays explicitly incomplete',async()=>{
 const g=await guest();g.set(()=>response({currency:'NGN',entries:Array.from({length:50},()=>entry('payment',100)),hasMore:true}));await g.click();assert.equal(g.entries().length,50);assert.match(g.status(),/older entries omitted/);assert.match(g.status(),/Balance unavailable/);
});
test('F4-05: contract-invalid folio is not partially rendered, retry recovers',async()=>{
 const g=await guest();for(const body of [{currency:'USD',entries:[],hasMore:false},{currency:'NGN',entries:[entry('refund',-1)],hasMore:false},{currency:'NGN',entries:[entry('unknown',100)],hasMore:false},{currency:'NGN',entries:[entry('payment',1.5)],hasMore:false},{currency:'NGN',entries:[{...entry('payment',1),postedAt:null}],hasMore:false},{currency:'NGN',entries:[],hasMore:true},{currency:'NGN',entries:Array.from({length:51},()=>entry('payment',1)),hasMore:false}]){
  g.set(()=>response(body));await g.click();assert.equal(g.entries().length,0);assert.match(g.status(),/Could not load/);assert.match(g.status(),/Balance unavailable/);assert.equal(g.get('stay-folio-button').disabled,false);
 }
 g.set(()=>response({currency:'NGN',entries:[entry('refund',1)],hasMore:false}));await g.click();assert.equal(g.entries().length,1);assert.match(g.entries()[0].textContent,/0\.01/);
});
test('F4-06: failed refresh clears previous posted entries; retry can recover',async()=>{
 const g=await guest();g.set(()=>response({currency:'NGN',entries:[entry('payment',100)],hasMore:false}));await g.click();assert.equal(g.entries().length,1);g.set(()=>response({},503));await g.click();assert.equal(g.entries().length,0);assert.match(g.status(),/Balance unavailable/);assert.equal(g.get('stay-folio-button').disabled,false);g.set(()=>response({currency:'NGN',entries:[entry('refund',100)],hasMore:false}));await g.click();assert.equal(g.entries().length,1);
});
test('F4-07: late folio result after stay refresh does not resurrect old entries',async()=>{
 const g=await guest();let release;g.set(()=>new Promise(r=>{release=r;}));const old=g.click();await g.refresh();release(response({currency:'NGN',entries:[entry('payment',100)],hasMore:false}));await old;assert.equal(g.entries().length,0);assert.equal(g.status(),'');assert.equal(g.get('stay-folio-button').disabled,false);
});
test('F4-08: historical match, pending, manual review and unknown states are distinct; attention filter agrees',async()=>{
 const f=await finance(historical([record('hotel-confirmed','verified','reconciled',12345,date),record('hotel-pending','initialized','awaiting_payment'),record('hotel-review','manual_review','awaiting_payment'),record('hotel-unknown','pending','constructor'),record('hotel-sandbox','verified','sandbox_only',12345,date),record('hotel-missing','verified','missing_charge_record')],{reconciledCount:1,reconciledMinor:12345,attentionCount:1}));
 const rows=f.rows();assert.deepEqual(rows.map(rowState),['Historical ledger match','Awaiting payment','Payment needs staff review','Unknown state; needs review','Sandbox · no real income','Payment ledger missing']);assert.match(rows[0].children[3].textContent,/not current proof/);assert.equal(f.metric('attention'),'3');assert.match(f.metric('total'),/123\.45/);f.filter();assert.deepEqual(f.rows().map(row=>row.children[0].textContent),['hotel-review','hotel-unknown','hotel-missing']);assert.equal(f.metric('attention'),'3');assert.match(f.metric('reportMessage'),/Totals cover all loaded records/);
});
test('F4-09: server historical gross total is exact; missing total is not zero; unknown basis unavailable',async()=>{
 const f=await finance(historical([record('hotel-large','verified','reconciled',9007199254740991,date)],{reconciledCount:1,reconciledMinor:9007199254740991,attentionCount:0}));assert.match(f.metric('total'),/90,071,992,547,409\.91/);assert.match(f.rows()[0].children[1].textContent,/90,071,992,547,409\.91/);
 f.setReport(()=>response(historical([],{reconciledCount:0,reconciledMinor:null,attentionCount:0})));await f.refresh();assert.equal(f.metric('total'),'Unavailable');assert.equal(f.metric('reconciled'),'0');
 f.setReport(()=>response({...historical([]),summaryBasis:'future_basis'}));await f.refresh();assert.equal(f.metric('total'),'Unavailable');assert.equal(f.metric('reconciled'),'Unavailable');
 f.setReport(()=>response(historical([])));await f.refresh();assert.match(f.metric('total'),/0\.00/);
});
test('F4-10: refresh failure and overlapping refresh cannot leave stale finance metrics',async()=>{
 const f=await finance(historical([record('hotel-one','verified','reconciled')],{reconciledCount:1,reconciledMinor:12345,attentionCount:0}));let release;f.setReport(()=>new Promise(r=>{release=r;}));const old=f.refresh();await tick();assert.equal(f.metric('total'),'Unavailable');assert.equal(f.rows().length,0);f.setReport(()=>response({},503));await f.refresh();release(response(historical([record('hotel-stale','verified','reconciled')],{reconciledCount:1,reconciledMinor:12345,attentionCount:0})));await old;assert.equal(f.metric('total'),'Unavailable');assert.equal(f.rows().length,0);
});
test('F4-11: current audit state and refund evidence distinguish pending, confirmed, review and unavailable balances',async()=>{
 const f=await finance(historical([record('hotel-audit','verified','reconciled',12345,date)],{reconciledCount:1,reconciledMinor:12345,attentionCount:0}));const row=f.rows()[0];
 const audit=async data=>{f.setAudit(()=>response({reference:'hotel-audit',currency:'NGN',...data}));await auditClick(row);return auditNote(row);};
 assert.match(await audit({state:'pending',adjustmentsComplete:false,remainingAfterRefundsMinor:null}),/Payment pending.*After refunds, before fees: Unavailable/);
 assert.match(await audit({state:'verified_current',adjustmentsComplete:true,refunds:{processedMinor:0,pendingMinor:0},disputes:{count:0},remainingAfterRefundsMinor:12345}),/Currently verified.*123\.45/);
 assert.match(await audit({state:'review',adjustmentsComplete:false,remainingAfterRefundsMinor:0}),/Payment needs staff review.*After refunds, before fees: Unavailable/);
 assert.match(await audit({state:'refunded',adjustmentsComplete:true,refunds:{processedMinor:2345,pendingMinor:0},disputes:{count:0},remainingAfterRefundsMinor:10000}),/Refund recorded.*23\.45.*After refunds, before fees: .*100\.00/);
 assert.match(await audit({state:'refund_pending',adjustmentsComplete:true,refunds:{processedMinor:0,pendingMinor:1000},disputes:{count:0},remainingAfterRefundsMinor:null}),/Refund in progress.*10\.00.*After refunds, before fees: Unavailable/);
 assert.match(await audit({state:'constructor',adjustmentsComplete:false}),/Unknown audit state; needs review/);
 assert.match(await audit({state:'verified_current',adjustmentsComplete:false}),/Current evidence incomplete; needs review/);
 assert.match(f.metric('total'),/123\.45/);assert.ok(f.calls.every(x=>x.startsWith('/api/admin-reconciliation?')));
});
test('F4-12: finance access display remains role-scoped and no reads after clear',async()=>{
 const f=await finance(historical([]));const before=f.calls.length;f.window.HotelFinance.open('front_desk');await tick();assert.equal(f.get('financeReportTools').hidden,true);await f.refresh();assert.equal(f.calls.length,before);f.window.HotelFinance.clear();assert.equal(f.get('financePanel').hidden,true);assert.equal(f.metric('total'),'—');
});

test('F4-13: audit error and local review cannot imply current settlement or a zero balance',async()=>{
 const f=await finance(historical([record('hotel-review','manual_review','awaiting_payment')]));const row=f.rows()[0];
 f.setAudit(()=>response({reference:'hotel-review',currency:'NGN',state:'pending',adjustmentsComplete:false}));await auditClick(row);assert.match(auditNote(row),/Payment pending.*Local checkout requires review.*Unavailable/);
 f.setAudit(()=>response({reference:'hotel-review',currency:'USD',state:'verified_current',adjustmentsComplete:true,remainingAfterRefundsMinor:0}));await auditClick(row);assert.match(auditNote(row),/Current audit unavailable.*Unavailable.*Do not assume settlement/);
 f.setAudit(()=>response({},503));await auditClick(row);assert.match(auditNote(row),/Current audit unavailable.*Unavailable/);
});
test('F4-14: an audit completing after finance refresh cannot overwrite the replacement report',async()=>{
 const f=await finance(historical([record('hotel-old','verified','reconciled')]));const oldRow=f.rows()[0];let release;f.setAudit(()=>new Promise(r=>{release=r;}));const old=auditClick(oldRow);await tick();f.setReport(()=>response(historical([record('hotel-new','pending','awaiting_payment')])));await f.refresh();release(response({reference:'hotel-old',currency:'NGN',state:'verified_current',adjustmentsComplete:true,remainingAfterRefundsMinor:100}));await old;assert.equal(f.rows()[0].children[0].textContent,'hotel-new');assert.equal(auditNote(f.rows()[0]),'');assert.doesNotMatch(auditNote(oldRow),/Currently verified/);
});

// These run the actual browser source against controlled asynchronous responses.
async function privateStayHarness(handler){
 const d=dom(),calls=[],removed=[],storage=new Map([['hotel-os.room-checkout-attempt.v1','synthetic-attempt']]);let id=0;
 for(const name of ['stay-consent','stay-contact-change'])d.get(name).querySelector=()=>d.get(name+'-submit');
 const sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>{removed.push(k);storage.delete(k)}};
 const fetch=async(url,options)=>{assert.equal(url,'/api/guest-stay');const body=JSON.parse(options.body);calls.push(body);return handler(body);};
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage,fetch,AbortSignal,Intl,Date,BigInt,crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++id).padStart(12,'0')}`}},{filename:'guest-stay.js'});
 await tick();return {...d,calls,storage,removed,click:id=>d.get(id).listeners.click(),submit:id=>d.get(id).listeners.submit({preventDefault(){}})};
}
const profileFixture={access:'accountless',name:'Synthetic guest',email:'fixture@example.invalid',phone:'0000000000',marketing:false};
const delayResponse=()=>{let resolve;return {promise:new Promise(r=>{resolve=r}),resolve};};
test('Ending local My Stay access scrubs private fields, even when a profile response arrives late',async()=>{
 const deferred=delayResponse();let profiles=0;
 const h=await privateStayHarness(body=>body.view==='profile'?(++profiles===1?response(profileFixture):deferred.promise):response(stay));
 await h.click('stay-profile-button');assert.equal(h.get('stay-profile-email').textContent,profileFixture.email);
 const pending=h.click('stay-profile-button');h.click('stay-end-access');
 deferred.resolve(response(profileFixture));await pending;
 for(const field of ['stay-profile-name','stay-profile-email','stay-profile-phone','stay-check-in','stay-check-out','stay-transfer-value']){
  assert.equal(h.get(field).textContent,'',field+' must be cleared');
 }
 assert.equal(h.get('stay-profile').hidden,true);assert.equal(h.get('stay-profile-details').hidden,true);assert.equal(h.get('stay-transfer-output').hidden,true);assert.equal(h.get('stay-transfer-open').hidden,false);
 assert.match(h.get('stay-status').textContent,/Access ended/);assert.ok(!h.storage.has('hotel-os.room-checkout-attempt.v1'));
});
test('Ending local My Stay access invalidates a pending refresh and cannot redisplay reservation details',async()=>{
 let loads=0;const delayed=delayResponse();
 const h=await privateStayHarness(()=>++loads===1?response(stay):delayed.promise);
 const pending=h.click('stay-refresh');h.click('stay-end-access');delayed.resolve(response(stay));await pending;
 assert.equal(h.get('stay-dates').hidden,true);assert.equal(h.get('stay-check-in').textContent,'');assert.equal(h.get('stay-transfer-create').hidden,true);assert.match(h.get('stay-status').textContent,/Access ended/);
});
test('Privacy contact and data-access retries retain their logical request IDs after an uncertain response',async()=>{
 const attempts=new Map();
 const h=await privateStayHarness(body=>{
  if(body.view==='profile')return response(profileFixture);
  if(body.privacyRequest){const {kind,requestId}=body.privacyRequest;const n=(attempts.get(kind)||0)+1;attempts.set(kind,n);return n===1?response({error:'Uncertain response'},503):response({recorded:true,requestId});}
  return response(stay);
 });
 await h.click('stay-profile-button');h.get('stay-profile-new-email').value='changed@example.invalid';
 await h.submit('stay-contact-change');await h.submit('stay-contact-change');
 await h.click('stay-data-access');await h.click('stay-data-access');
 for(const kind of ['contact_change','data_access']){const records=h.calls.filter(b=>b.privacyRequest?.kind===kind);assert.equal(records.length,2);assert.equal(records[0].privacyRequest.requestId,records[1].privacyRequest.requestId);}
 assert.match(h.get('stay-contact-status').textContent,/request recorded/);assert.match(h.get('stay-data-status').textContent,/request recorded/);
});

test('Transferred My Stay shows status only, hides folio and profile, and can end locally without revoking the shared code',async()=>{
 const d=dom(),calls=[],code='stay2.'+'A'.repeat(43)+'.1796472900000';
 const storage=new Map([['hotel-os.read-only-stay-transfer.v1',code]]);
 const sessionStorage={getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 const fetch=async(_url,options)=>{const body=JSON.parse(options.body);calls.push(body);return response({...stay,handoffStatus:{category:'arrival_handoff',status:'open'}});};
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage,fetch,AbortSignal,Intl,Date,BigInt},{filename:'guest-stay.js'});
 await tick();
 assert.equal(d.get('stay-dates').hidden,false);
 assert.equal(d.get('stay-folio').hidden,true);
 assert.equal(d.get('stay-profile').hidden,true);
 assert.equal(d.get('stay-change').hidden,true);
 assert.equal(d.get('stay-handoff').hidden,false);
 assert.equal(d.get('stay-handoff-button').hidden,true);
 assert.equal(d.get('stay-end-access').hidden,false);
 assert.match(d.get('stay-access-mode').textContent,/Read-only access/);
 await d.get('stay-folio-button').listeners.click();
 await d.get('stay-statement-button').listeners.click();
 await d.get('stay-profile-button').listeners.click();
 await d.get('stay-handoff-button').listeners.click();
 assert.deepEqual(calls,[{transferCode:code}]);
 d.get('stay-end-access').listeners.click();
 assert.equal(d.get('stay-dates').hidden,true);
 assert.equal(d.get('stay-access-mode').hidden,true);
 assert.equal(d.get('stay-transfer-open').hidden,false);
 assert.ok(!storage.has('hotel-os.read-only-stay-transfer.v1'));
 assert.equal(calls.length,1,'Local exit must not revoke a shared access code on the server');
});

test('An idle original checkout tab cannot renew expired local access with its first interaction',async()=>{
 const d=dom(),calls=[],events={},attemptKey='hotel-os.room-checkout-attempt.v1';
 let now=Date.parse('2027-03-10T12:00:00Z');
 class ControlledDate extends Date{static now(){return now;}}
 const storage=new Map([[attemptKey,'synthetic-attempt']]);
 const sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
 d.document.addEventListener=(event,listener)=>{events[event]=listener;};
 d.get('stay-end-access').click=()=>d.get('stay-end-access').listeners.click();
 vm.runInNewContext(source('guest-stay.js'),{document:d.document,sessionStorage,fetch:async(_url,options)=>{calls.push(JSON.parse(options.body));return response(stay);},AbortSignal,Intl,Date:ControlledDate,BigInt},{filename:'guest-stay.js'});
 await tick();assert.equal(d.get('stay-dates').hidden,false);
 now+=30*60*1000;
 events.pointerdown();
 assert.equal(d.get('stay-dates').hidden,true);
 assert.equal(d.get('stay-end-access').hidden,true);
 assert.ok(!storage.has(attemptKey));
 assert.match(d.get('stay-status').textContent,/Access ended/);
 assert.equal(calls.length,1);
});

test('A prior open arrival request does not mislabel or block an eligible departure request',async()=>{
 const h=await privateStayHarness(()=>response({...stay,status:'checked_in',handoffStatus:{category:'arrival_handoff',status:'open'}}));
 assert.equal(h.get('stay-handoff').hidden,false);
 assert.equal(h.get('stay-handoff-button').hidden,false);
 assert.equal(h.get('stay-handoff-button').textContent,'Request check-out');
 assert.match(h.get('stay-handoff-status').textContent,/earlier arrival request is still open/);
});

test('A malformed date response never reveals stay action controls',async()=>{
 const h=await privateStayHarness(()=>response({...stay,checkIn:'2027-02-31'}));
 assert.equal(h.get('stay-dates').hidden,true);
 assert.equal(h.get('stay-folio').hidden,true);
 assert.equal(h.get('stay-profile').hidden,true);
 assert.equal(h.get('stay-change').hidden,true);
 assert.match(h.get('stay-status').textContent,/Could not check your stay/);
});
