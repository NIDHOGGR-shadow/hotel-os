import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
function element(tag='div'){return {tag,children:[],attributes:{},handlers:{},textContent:'',hidden:false,disabled:false,value:'',append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.handlers[k]=v},focus(){this.focused=true},pause(){},scrollIntoView(){}};}
function reviewHarness(){
 const nodes=Object.fromEntries(['public-review-list','public-review-status','public-review-retry'].map(k=>[k,element()]));
 const listeners={},initial=deferred(),next=deferred();let calls=0;
 runInNewContext(source('public-reviews.js'),{document:{getElementById:k=>nodes[k],querySelector:()=>nodes['public-review-retry'],createElement:element},window:{HotelGuest:{catalog:initial.promise,loadCatalog(){calls++;return next.promise}},addEventListener:(k,v)=>{listeners[k]=v}}});
 return {root:nodes['public-review-list'],status:nodes['public-review-status'],retry:nodes['public-review-retry'],listeners,initial,next,calls:()=>calls};
}
test('reviews announce loading, retry an unavailable catalog once, then render an authoritative empty result',async()=>{
 const h=reviewHarness();assert.match(h.status.textContent,/Loading/);assert.equal(h.root.attributes['aria-busy'],'true');
 h.initial.reject(Error('offline'));await flush();assert.match(h.status.textContent,/unavailable/);assert.equal(h.retry.hidden,false);
 h.retry.handlers.click();h.retry.handlers.click();await flush();assert.equal(h.calls(),1);assert.equal(h.root.attributes['aria-busy'],'true');
 h.next.resolve({reviews:[]});await flush();assert.match(h.status.textContent,/No verified/);assert.equal(h.retry.hidden,true);assert.equal(h.root.attributes['aria-busy'],'false');
});
test('new property state cannot be overwritten by an older catalog promise',async()=>{
 const h=reviewHarness();h.listeners['hotel:property-updated']({detail:{reviews:[]}});
 h.initial.resolve({reviews:[{rating:5,comment:'An old review that must not render.',publishedOn:'2026-12-01'}]});await flush();
 assert.equal(h.root.children.length,0);assert.match(h.status.textContent,/No verified/);
});
test('staff verification times out safely and a late response cannot enable attendance',async()=>{
 const nodes=Object.fromEntries(['financePanel','receiptResult','receiptId','receiptCamera','scanReceipt','redeemReceipt','checkReceipt','receiptPaymentState','receiptAttendanceState','verifyReceipt','signOut'].map(k=>[k,element()]));
 const response=deferred(),timers=new Map();let id=0;let signal;
 runInNewContext(source('staff-receipt.js'),{
 document:{getElementById:k=>nodes[k],addEventListener(){}},window:{addEventListener(){}},
 AbortController,withToken:async()=> 'fixture',fetch:async(url,opts)=>{signal=opts.signal;return response.promise},
 setTimeout:(fn,ms)=>{timers.set(++id,{fn,ms});return id},clearTimeout:n=>timers.delete(n)
 });
 nodes.receiptId.value='hotel-11111111-1111-4111-8111-111111111111';
 nodes.verifyReceipt.onsubmit({preventDefault(){}});await flush();assert.equal(nodes.checkReceipt.disabled,true);
 assert.equal(nodes.receiptPaymentState.textContent,'Checking…');
 const timeout=[...timers.values()].find(t=>t.ms===15000);assert.ok(timeout);timeout.fn();
 assert.equal(signal.aborted,true);assert.equal(nodes.checkReceipt.disabled,false);assert.equal(nodes.redeemReceipt.hidden,true);
 assert.match(nodes.receiptResult.textContent,/timed out/);
 response.resolve({ok:true,json:async()=>({reference:nodes.receiptId.value,kind:'room',verified:true,canRedeem:true,amountMinor:500,redeemedAt:null})});await flush();
 assert.equal(nodes.redeemReceipt.hidden,true);assert.equal(nodes.receiptPaymentState.textContent,'Verification required');
});
