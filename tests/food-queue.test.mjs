import test from 'node:test';
import assert from 'node:assert/strict';
import {handleFoodOrderList} from '../server/receipt-verification.js';
import {validateAction} from '../server/api-core.ts';
const p='00000000-0000-4000-8000-000000000001',u='00000000-0000-4000-8000-000000000002',foreign='00000000-0000-4000-8000-000000000003';
const ref=i=>'food-00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const at='2026-12-06T09:00:00.123456+00:00';
const order=(i,patch={})=>({property_id:p,reference:ref(i),item_name:'Fixture meal',quantity:2,amount_minor:30000,delivery_kind:'room',delivery_label:'QA-101',paid_at:at,preparation_status:'received',inventory_status:'pending',handoff_status:'waiting',handoff_version:1,assigned_to:null,preparation_issue_note:null,handoff_issue_note:null,guest_email:'exclude@example.invalid',...patch});
const env={SUPABASE_URL:'https://isolated.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture-only-not-real',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-only-not-real',HOTEL_PROPERTY_ID:p};
async function call(query={},rows=[],used=[],role='restaurant'){
 let status,body;const calls=[];const res={setHeader(){},status(n){status=n;return this},json(x){body=x}};
 await handleFoodOrderList({method:'GET',query,headers:{authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'}},res,env,async(url,opts)=>{
  const q=new URL(url);calls.push({q,method:opts.method||'GET'});
  if(q.pathname.endsWith('/auth/v1/user'))return Response.json({id:u});
  if(q.pathname.endsWith('/staff_memberships'))return Response.json([{role}]);
  if(q.pathname.endsWith('/hotel_food_purchases'))return Response.json(rows);
  if(q.pathname.endsWith('/hotel_receipt_redemptions'))return Response.json(used);
  throw Error('Unexpected request');
 });return {status,body,calls};
}
test('T2 queue paginates oldest active orders, keeping equal-timestamp reference tie-breaker and property scope',async()=>{
 const rows=Array.from({length:51},(_,i)=>order(i+1));const a=await call({lane:'active'},rows);
 assert.equal(a.status,200);assert.equal(a.body.orders.length,50);assert.equal(a.body.propertyId,p);assert.equal(a.body.actorId,u);assert.equal(a.body.orders[0].guest_email,undefined);assert.deepEqual(JSON.parse(Buffer.from(a.body.nextCursor,'base64url')),[at,ref(50)]);
 const query=a.calls.find(c=>c.q.pathname.endsWith('/hotel_food_purchases')).q.searchParams;assert.equal(query.get('limit'),'51');assert.equal(query.get('order'),'paid_at.asc,reference.asc');assert.equal(query.get('property_id'),'eq.'+p);assert.equal(query.get('handoff_status'),'neq.delivered');
 const b=await call({lane:'active',cursor:a.body.nextCursor},[order(51)]);assert.equal(b.status,200);assert.deepEqual(b.body.orders.map(x=>x.reference),[ref(51)]);assert.equal(b.body.nextCursor,null);assert.equal(b.calls.find(c=>c.q.pathname.endsWith('/hotel_food_purchases')).q.searchParams.get('or'),`(paid_at.gt.${at},and(paid_at.eq.${at},reference.gt.${ref(50)}))`);assert.ok([...a.calls,...b.calls].every(c=>c.method==='GET'));
});
test('T2 queue history is newest first and attendance is projected from actual redemption',async()=>{const row=order(1,{preparation_status:'ready',handoff_status:'delivered',assigned_to:u});const out=await call({lane:'history'},[row],[{property_id:p,reference:ref(1),redeemed_at:at}],'accountant');assert.equal(out.status,200);assert.equal(out.body.orders[0].redeemedAt,at);assert.equal(out.body.orders[0].handoff_issue_note,undefined);assert.equal(out.body.orders[0].preparation_issue_note,undefined);assert.equal(out.calls.find(c=>c.q.pathname.endsWith('/hotel_food_purchases')).q.searchParams.get('order'),'paid_at.desc,reference.desc');});
for(const [label,rows,used] of [['duplicate order',[order(1),order(1)],[]],['foreign order',[order(1,{property_id:foreign})],[]],['malformed version',[order(1,{handoff_version:0})],[]],['foreign redemption',[order(1)],[{property_id:foreign,reference:ref(1),redeemed_at:at}]],['unknown redemption',[order(1)],[{property_id:p,reference:ref(3),redeemed_at:at}]],['duplicate redemption',[order(1)],[{property_id:p,reference:ref(1),redeemed_at:at},{property_id:p,reference:ref(1),redeemed_at:at}]]])test('T2 rejects '+label+' without displaying a false empty queue',async()=>{const x=await call({lane:'active'},rows,used);assert.equal(x.status,503);assert.equal(x.body.orders,undefined);});
test('T2 invalid page cursor or lane cannot inject a backend filter',async()=>{for(const query of [{lane:'unknown'},{lane:['active']},{cursor:'bad'},{cursor:Buffer.from(JSON.stringify([at,ref(1)+',x)'])).toString('base64url')}]){const x=await call(query);assert.equal(x.status,422);assert.equal(x.calls.length,0)}});
test('T2 food operations require exact version, legitimate assignment and explicit issue reason',()=>{
 const base={p_property:p,p_reference:ref(1),p_version:2};assert.equal(validateAction('assign_food_order',{...base,p_assignee:u}).fn,'hotel_assign_food_order');assert.equal(validateAction('assign_food_order',{...base,p_assignee:null}).params.p_assignee,null);assert.throws(()=>validateAction('assign_food_order',{p_property:p,p_reference:ref(1),p_assignee:u}));assert.throws(()=>validateAction('update_food_preparation',{...base,p_status:'exception',p_note:'short'}));assert.equal(validateAction('update_food_preparation',{...base,p_status:'exception',p_note:'Ingredient unavailable'}).params.p_status,'exception');assert.throws(()=>validateAction('update_food_preparation',{...base,p_status:'delivered',p_note:''}));
});

test('Inventory review is explicit and queue state is authoritative without exposing recipes',async()=>{const base={p_property:p,p_reference:ref(1),p_version:2};assert.equal(validateAction('review_food_inventory',{...base,p_confirmed:true}).fn,'hotel_review_food_inventory');assert.throws(()=>validateAction('review_food_inventory',{...base,p_confirmed:false}),/Explicit inventory review/);assert.throws(()=>validateAction('review_food_inventory',{...base}));const out=await call({lane:'active'},[order(1,{inventory_status:'legacy_review',ingredient_snapshot:[{secret:'excluded'}]})],[],'manager');assert.equal(out.status,200);assert.equal(out.body.orders[0].inventory_status,'legacy_review');assert.equal(out.body.orders[0].ingredient_snapshot,undefined);assert.equal((await call({lane:'active'},[order(1,{inventory_status:'unknown'})])).status,503)});
