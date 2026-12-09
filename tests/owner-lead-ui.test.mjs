import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
const pendingKey='hotel_os_b2b_pending_enquiry_v1';
const source=readFileSync(new URL('../hotel-os-sales.js',import.meta.url),'utf8');
const ready={ready:true,siteKey:'test-site-key'};
const response=(status,value)=>({status,ok:status>=200&&status<300,json:async()=>value});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function harness(reads,posts=[],storage=new Map()){
 const events={},calls=[],callbacks=[];let resetCount=0;
 const nodes=new Map();
 function node(id){if(!nodes.has(id))nodes.set(id,{id,value:'QA',checked:true,disabled:false,hidden:false,textContent:'',addEventListener(k,fn){events[id+':'+k]=fn},reportValidity(){return true},reset(){resetCount++}});return nodes.get(id)}
 node('email').value='qa@example.invalid';node('phone').value='';node('website').value='';node('consentToAttribution').checked=false;
 const window={turnstile:{render(_target,options){callbacks.push(options);return callbacks.length},remove(){},reset(){}}};
 const document={getElementById:node,querySelectorAll:()=>[]};
 const fetch=async(url,options)=>{calls.push({url,options});const queue=options.method==='POST'?posts:reads;const next=queue.shift();if(next instanceof Error)throw next;return typeof next==='function'?next():next;};
 vm.runInNewContext(source,{document,window,fetch,AbortSignal,URLSearchParams,location:{search:''},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)},crypto:{randomUUID},console});
 return {node,calls,callbacks,storage,checkReceipt:()=>events['checkLeadReceipt:click'](),submits:()=>calls.filter(c=>c.options.method==='POST'),resetCount:()=>resetCount,click:()=>events['retryLead:click'](),submit:()=>events['ownerLeadForm:submit']({preventDefault(){}}),verify:()=>callbacks.at(-1).callback('synthetic-verification-token')};
}
test('Unconfigured owner enquiries fail closed and offer only a read-only readiness retry',async()=>{const h=harness([response(200,{ready:false}),response(200,ready)]);await settle();assert.equal(h.node('submitLead').disabled,true);assert.equal(h.node('retryLead').hidden,false);await h.submit();assert.equal(h.submits().length,0);h.click();await settle();assert.equal(h.node('submitLead').disabled,true);assert.equal(h.node('retryLead').hidden,true);h.verify();assert.equal(h.node('submitLead').disabled,false);assert.equal(h.submits().length,0)});
test('Readiness failure is recoverable, expired verification disables submit and stale callbacks are ignored',async()=>{const h=harness([new Error('network'),response(200,ready),response(200,ready)]);await settle();assert.equal(h.node('retryLead').hidden,false);h.click();await settle();h.verify();const old=h.callbacks[0];old['expired-callback']();assert.equal(h.node('submitLead').disabled,true);old['error-callback']();h.click();await settle();old.callback('stale-token');assert.equal(h.node('submitLead').disabled,true);h.verify();assert.equal(h.node('submitLead').disabled,false);assert.equal(h.submits().length,0)});
test('Concurrent owner enquiry submits issue only one POST and require fresh verification after confirmed receipt',async()=>{let resolve;const pending=new Promise(r=>{resolve=r});const h=harness([response(200,ready)],[()=>pending]);await settle();h.verify();const first=h.submit();await h.submit();assert.equal(h.submits().length,1);resolve(response(201,{received:true,reference:'verified-reference'}));await first;assert.equal(h.resetCount(),1);assert.match(h.node('formStatus').textContent,/Request received/);assert.equal(h.node('submitLead').disabled,true)});
test('Unknown storage delivery preserves input and forbids another POST in the same page session',async()=>{for(const result of [new Error('timeout'),response(503,{error:'unavailable'}),response(201,{received:true})]){const h=harness([response(200,ready)],[result]);await settle();h.verify();await h.submit();assert.equal(h.resetCount(),0);assert.equal(h.node('submitLead').disabled,true);assert.match(h.node('formStatus').textContent,/could not confirm/);h.verify();await h.submit();assert.equal(h.submits().length,1)}});
test('Definitive validation rejection preserves input and permits verified correction',async()=>{const h=harness([response(200,ready)],[response(422,{error:'Verification expired'}),response(201,{received:true,reference:'confirmed'})]);await settle();h.verify();await h.submit();assert.equal(h.resetCount(),0);assert.equal(h.node('submitLead').disabled,true);assert.match(h.node('formStatus').textContent,/Verification expired/);h.verify();await h.submit();assert.equal(h.submits().length,2);assert.equal(h.resetCount(),1)});

test('Lost enquiry response survives reload using only the opaque key and recovers the original receipt',async()=>{
 const storage=new Map(),a=harness([response(200,ready)],[new Error('lost response')],storage);await settle();a.verify();await a.submit();
 const key=JSON.parse(a.submits()[0].options.body).submissionKey;
 assert.equal(storage.get(pendingKey),key);assert.equal(storage.size,1);
 const b=harness([response(200,ready)],[response(200,{received:true,reference:'original-receipt'})],storage);await settle();b.verify();
 assert.equal(b.node('submitLead').disabled,true);assert.equal(b.node('checkLeadReceipt').disabled,false);await b.checkReceipt();
 const sent=JSON.parse(b.submits()[0].options.body);assert.deepEqual(Object.keys(sent).sort(),['action','submissionKey','turnstileToken']);assert.equal(sent.action,'status');assert.equal(sent.submissionKey,key);
 assert.equal(storage.has(pendingKey),false);assert.match(b.node('formStatus').textContent,/original-receipt/);
});
test('No receipt yet retains the original key for a freshly verified retry',async()=>{
 const key=randomUUID(),storage=new Map([[pendingKey,key]]),h=harness([response(200,ready)],[response(200,{received:false}),response(201,{received:true,reference:'original'})],storage);
 await settle();h.verify();await h.checkReceipt();assert.equal(storage.get(pendingKey),key);assert.equal(h.node('submitLead').disabled,true);h.verify();await h.submit();assert.equal(JSON.parse(h.submits()[1].options.body).submissionKey,key);assert.equal(storage.has(pendingKey),false);
});
