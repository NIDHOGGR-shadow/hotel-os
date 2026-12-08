import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function element(){return {children:[],attributes:{},dataset:{},style:{},handlers:{},textContent:'',value:'',disabled:false,hidden:false,append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(k,v){this.attributes[k]=v},removeAttribute(k){delete this.attributes[k]},addEventListener(k,v){this.handlers[k]=v},querySelectorAll(){return []}}}
test('staff main is focusable before both workspace headers',()=>{
 for(const path of ['manage.html','admin-reconciliation.html']){
  const html=source(path);
  assert.match(html,/<body[^>]*>\s*<a class="staff-skip-link" href="#staff-main-content">Skip to workspace<\/a>/);
  assert.equal((html.match(/id="staff-main-content"/g)||[]).length,1);
  assert.match(html,/<main[^>]*id="staff-main-content"[^>]*tabindex="-1"/);
 }
});
test('food queue deadline clears busy state and ignores stale response',async()=>{
 const ids=['foodOrdersList','foodOrdersStatus','refreshFoodOrders','foodQueueLane','foodQueueSearch','foodQueueStage','foodQueuePrevious','foodQueueNext','foodQueueSummary'];
 const nodes=Object.fromEntries(ids.map(k=>[k,element()]));
 const response=deferred(),timers=new Map();let seq=0,signal;
 const window={};
 runInNewContext(source('staff-food-queue.js'),{
  document:{getElementById:k=>nodes[k],createElement:element},window,URLSearchParams,AbortController,
  fetch:async(url,options)=>{signal=options.signal;return response.promise},
  setTimeout:(fn,ms)=>{timers.set(++seq,{fn,ms});return seq},clearTimeout:id=>timers.delete(id)
 });
 const property='11111111-1111-4111-8111-111111111111',user='22222222-2222-4222-8222-222222222222';
 window.HotelFoodQueue.open({scope:{property,user,role:'restaurant',epoch:1},role:'restaurant',token:async()=> 'fixture',current:()=>true,verify(){}});
 await flush();assert.equal(nodes.foodOrdersList.attributes['aria-busy'],'true');
 const deadline=[...timers.values()].find(t=>t.ms===15000);assert.ok(deadline);deadline.fn();
 assert.equal(signal.aborted,true);assert.equal(nodes.foodOrdersList.attributes['aria-busy'],'false');assert.match(nodes.foodOrdersStatus.textContent,/timed out/);
 response.resolve({ok:true,json:async()=>({propertyId:property,actorId:user,role:'restaurant',lane:'active',orders:[],nextCursor:null})});
 await flush();assert.match(nodes.foodOrdersStatus.textContent,/timed out/);assert.equal(nodes.foodQueueNext.disabled,true);
});
test('moderation rejects duplicate review IDs before showing action buttons',async()=>{
 const ids=['reviewModerationList','reviewModerationStatus','reviewModerationState','reviewModerationRefresh','reviewModerationPrev','reviewModerationNext'];
 const nodes=Object.fromEntries(ids.map(k=>[k,element()]));nodes.reviewModerationState.value='pending';
 const property='11111111-1111-4111-8111-111111111111',row={id:'22222222-2222-4222-8222-222222222222',property_id:property,status:'pending',version:1,rating:5,comment:'Example review fixture'};
 const window={};
 runInNewContext(source('review-admin.js'),{document:{getElementById:k=>nodes[k]},window,session:{},currentRole:'owner',staffScope:()=>({property}),staffCurrent:()=>true,operations:async()=>({data:[row,row]}),node:element});
 await window.HotelReviewAdmin.load();assert.equal(nodes.reviewModerationList.children.length,0);assert.match(nodes.reviewModerationStatus.textContent,/could not be loaded/);assert.equal(nodes.reviewModerationList.attributes['aria-busy'],'false');assert.equal(nodes.reviewModerationRefresh.disabled,false);
});
