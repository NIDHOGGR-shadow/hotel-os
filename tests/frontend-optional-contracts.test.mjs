import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const booking='11111111-1111-4111-8111-111111111111',id='22222222-2222-4222-8222-222222222222',folio='folio-33333333-3333-4333-8333-333333333333',food='food-44444444-4444-4444-8444-444444444444',signed='WK1.'+'A'.repeat(138);
const tick=async()=>{for(let i=0;i<35;i++)await Promise.resolve();};
const reply=(data,status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
const el=()=>({hidden:false,disabled:false,value:'',textContent:'',handlers:{},children:[],addEventListener(k,f){this.handlers[k]=f},setAttribute(){},removeAttribute(k){delete this[k]},replaceChildren(...x){this.children=x},querySelector(){return this.button||(this.button=el())},pause(){},async play(){},scrollIntoView(){}});
const nodesFor=html=>Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],el()]));
const validQuote={currency:'NGN',amountMinor:1234,reviewRequired:false,activeReference:null,activeStatus:null,checkoutAvailable:true};
const statusRecord={reference:folio,currency:'NGN',amountMinor:1234,paymentProvider:'stripe',status:'initialized',recoveryRequired:true};
function guest({replies=[],storage=new Map(),search='',allowed=true,confirmed=true}={}){
 const nodes=nodesFor(source('stay.html')),calls=[],destinations=[],window={addEventListener(){}};
 const document={getElementById:k=>nodes[k]};
 runInNewContext(source('guest-stay-extras.js'),{window,document,location:{search,pathname:'/stay.html',hash:'',assign:u=>destinations.push(u)},history:{replaceState(){}},URL,URLSearchParams,AbortController,setTimeout,clearTimeout,Intl,
 crypto:{randomUUID:()=>id},confirm:()=>confirmed,sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 fetch:async(url,opts)=>{calls.push({url,body:JSON.parse(opts.body),method:opts.method});const r=replies.shift();if(r instanceof Error)throw r;return typeof r==='function'?r():r;}});
 const api=window.HotelStayExtras;
 return{api,nodes,calls,destinations,storage,open:()=>api.open({attempt:booking,status:'confirmed',current:()=>allowed}),click:async k=>{nodes[k].handlers.click();await tick();}};
}
test('unavailable optional services do not offer payment and use only the original stay credential',async()=>{
 const h=guest({replies:[reply({},503),reply({serviceIdentityStatus:'unavailable'},503)]});h.open();await h.click('stay-online-quote');await h.click('stay-identity-load');
 assert.equal(h.nodes['stay-online-pay'].hidden,true);assert.equal(h.nodes['stay-identity-result'].hidden,true);
 assert.deepEqual(h.calls.map(x=>x.body),[{action:'quote',checkoutAttemptId:booking},{checkoutAttemptId:booking}]);
 h.api.clear(true);assert.equal(h.nodes['stay-online-folio'].hidden,true);assert.equal(h.nodes['stay-identity-token'].value,'');
 const denied=guest({allowed:false});denied.open();await denied.click('stay-online-quote');assert.equal(denied.calls.length,0);
});
test('fresh quote, explicit consent and stored recovery ID precede an allowlisted Stripe checkout',async()=>{
 const h=guest({replies:[reply(validQuote),reply({...statusRecord,authorizationUrl:'https://checkout.stripe.com/c/pay/cs_test_example'})]});h.open();await h.click('stay-online-quote');
 assert.equal(h.nodes['stay-online-pay'].hidden,false);assert.equal(h.calls.length,1);
 await h.click('stay-online-pay');assert.deepEqual(h.calls[1].body,{action:'start',checkoutAttemptId:booking,paymentAttemptId:id,amountMinor:1234});
 assert.equal(JSON.parse([...h.storage.values()][0]).reference,folio);assert.equal(h.destinations[0],'https://checkout.stripe.com/c/pay/cs_test_example');
 const declined=guest({confirmed:false,replies:[reply(validQuote)]});declined.open();await declined.click('stay-online-quote');await declined.click('stay-online-pay');assert.equal(declined.calls.length,1);
});
test('invalid provider URL never navigates; lost start retains same ID and changed quote blocks new payment',async()=>{
 const h=guest({replies:[reply(validQuote),reply({...statusRecord,authorizationUrl:'https://checkout.stripe.com.evil.invalid/c/pay/no'})]});h.open();await h.click('stay-online-quote');await h.click('stay-online-pay');assert.equal(h.destinations.length,0);assert.equal(h.nodes['stay-online-status'].hidden,false);
 const a=guest({replies:[reply(validQuote),new Error('lost response'),reply({...validQuote,amountMinor:2000})]});a.open();await a.click('stay-online-quote');await a.click('stay-online-pay');await a.click('stay-online-quote');assert.equal(a.nodes['stay-online-pay'].hidden,true);assert.equal(JSON.parse([...a.storage.values()][0]).id,id);
});
test('Stripe return is checked against authorized stay; success or cancellation query alone cannot prove payment',async()=>{
 const h=guest({search:'?folio_payment='+folio+'&cancelled=1',replies:[reply({...statusRecord,status:'manual_review'})]});h.open();await tick();
 assert.deepEqual(h.calls[0].body,{action:'status',checkoutAttemptId:booking,reference:folio});assert.match(h.nodes['stay-online-folio-status'].textContent,/requires staff review/);assert.equal(h.nodes['stay-online-pay'].hidden,true);
});
test('late identity response cannot reveal data after stay access ends',async()=>{
 let resolve;const h=guest({replies:[()=>new Promise(r=>resolve=r)]});h.open();const p=h.click('stay-identity-load');await tick();h.api.clear(true);
 resolve(reply({reservationId:booking,serviceIdentityStatus:'ready',identityPurpose:'stay_identifier',serviceIdentityToken:signed,serviceIdentityQr:'data:image/png;base64,AAAA'}));await p;await tick();assert.equal(h.nodes['stay-identity-result'].hidden,true);assert.equal(h.nodes['stay-identity-token'].value,'');
});
function staff(replies){
 const nodes=nodesFor(source('manage.html')),calls=[],window={addEventListener(){}},document={getElementById:k=>nodes[k],addEventListener(){}};
 runInNewContext(source('staff-receipt.js'),{window,document,withToken:async()=> 'test-staff-session',AbortController,Intl,Date,setTimeout,clearTimeout,confirm:()=>true,
 fetch:async(url,opts)=>{calls.push({url,method:opts.method??'GET',body:opts.body?JSON.parse(opts.body):null});return replies.shift();}});
 return {nodes,calls,verify:async v=>{nodes.receiptId.value=v;nodes.receiptId.handlers.input();nodes.verifyReceipt.onsubmit({preventDefault(){}});await tick();},redeem:async()=>{nodes.redeemReceipt.onclick();await tick();}};
}
const foodRecord={reference:food,kind:'food',verified:true,canRedeem:true,amountMinor:1234,redeemedAt:null,workflowVersion:7,item:'QA item',quantity:1,delivery:'table'};
test('signed QR verification posts a read-only action; explicit redeem retains token and version',async()=>{
 const h=staff([reply(foodRecord),reply({...foodRecord,redeemedAt:'2026-12-08T10:00:00Z',canRedeem:false})]);await h.verify(signed);
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'/api/admin-reconciliation?service=receipt');assert.deepEqual(h.calls[0].body,{identityToken:signed,action:'verify'});assert.equal(h.nodes.redeemReceipt.hidden,false);
 await h.redeem();assert.deepEqual(h.calls[1].body,{identityToken:signed,action:'redeem',version:7});assert.ok(!h.nodes.receiptResult.textContent.includes(signed));assert.match(h.nodes.receiptResult.textContent,/Attendance recorded/);
});
test('legacy receipt GET remains unchanged; signed receipt edit invalidates confirmation',async()=>{
 const h=staff([reply(foodRecord),reply(foodRecord)]);await h.verify(food);assert.equal(h.calls[0].method,'GET');assert.ok(h.calls[0].url.endsWith(food));await h.verify(signed);
 h.nodes.receiptId.value=signed.slice(0,-1)+'B';h.nodes.receiptId.handlers.input();await h.redeem();assert.equal(h.calls.length,2);
});
test('signed identity invalid and mismatched resolved redemption fail closed',async()=>{
 const a=staff([]);await a.verify('WK1.invalid');assert.equal(a.calls.length,0);assert.equal(a.nodes.redeemReceipt.hidden,true);
 const b=staff([reply(foodRecord),reply({...foodRecord,reference:'food-55555555-5555-4555-8555-555555555555',redeemedAt:'2026-12-08T10:00:00Z'})]);await b.verify(signed);await b.redeem();assert.match(b.nodes.receiptResult.textContent,/uncertain/);assert.equal(b.nodes.redeemReceipt.hidden,true);
});
test('finance folio reports are role scoped, read-only, and differentiate current provider verification',async()=>{
 const nodes=nodesFor(source('manage.html')),calls=[],window={addEventListener(){}},document={getElementById:k=>nodes[k],createElement:()=>el()};
 const replies=[reply({records:[statusRecord],hasMore:false,basis:'recorded_attempt_state'}),reply({...statusRecord,currentState:'unavailable',ledgerState:'historical_match'})];
 runInNewContext(source('staff-folio-finance.js'),{window,document,AbortController,setTimeout,clearTimeout,Intl,fetch:async(url,opts)=>{calls.push({url,method:opts.method??'GET'});return replies.shift();}});
 const api=window.HotelFolioFinance,ctx={token:async()=> 'test-staff-session',current:()=>true};
 api.open({...ctx,role:'restaurant'});nodes.folioFinanceRefresh.handlers.click();await tick();assert.equal(calls.length,0);
 api.open({...ctx,role:'accountant'});nodes.folioFinanceRefresh.handlers.click();await tick();assert.match(nodes.folioFinanceRecords.children[0].textContent,/Recorded state only/);
 nodes.folioFinanceReference.value=folio;nodes.folioFinanceForm.handlers.submit({preventDefault(){}});await tick();assert.match(nodes.folioFinanceRecords.children[0].textContent,/Current provider verification unavailable/);assert.ok(calls.every(x=>x.method==='GET'));api.clear();assert.equal(nodes.folioFinanceRecords.children.length,0);
});
