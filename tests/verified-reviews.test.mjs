import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {validateAction,handleOperations} from '../server/api-core.ts';
import {handlePublicCatalog} from '../server/public-catalog.js';
const p='22222222-2222-4222-8222-222222222222',u='11111111-1111-4111-8111-111111111111',r='33333333-3333-4333-8333-333333333333';
const base='https://hotel-os.supabase.co';
function output(){let status,body;return {status(x){status=x;return this},setHeader(){},json(x){body=x;return this},result(){return{status,body}}};}
test('review moderation is a fixed action with explicit optimistic version and caller JWT',async()=>{
 const params={p_property:p,p_review:r,p_expected_version:1,p_decision:'published'};
 assert.equal(validateAction('moderate_guest_review',params).fn,'hotel_moderate_guest_review');
 for(const bad of [{...params,p_expected_version:0},{...params,p_decision:'pending'},{...params,comment:'rewrite'}])assert.throws(()=>validateAction('moderate_guest_review',bad));
 const out=output(),calls=[];
 await handleOperations({method:'POST',query:{action:'moderate_guest_review'},headers:{authorization:'Bearer fixture'},body:params},out,{SUPABASE_URL:base,SUPABASE_ANON_KEY:'fixture-public-key'},async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/auth/v1/user')?{id:u}:{id:r,status:'published',version:2});});
 assert.equal(out.result().status,200);assert.equal(calls[1].opts.headers.Authorization,'Bearer fixture');assert.match(calls[1].url,/\/rpc\/hotel_moderate_guest_review$/);
});
test('staff review queue is scoped, projected, filtered and bounded',async()=>{
 const out=output(),calls=[];await handleOperations({method:'GET',query:{resource:'hotel_guest_reviews',property_id:p,state:'pending',offset:'100',limit:'100'},headers:{authorization:'Bearer fixture'}},out,{SUPABASE_URL:base,SUPABASE_ANON_KEY:'fixture-public-key'},async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/auth/v1/user')?{id:u}:[]);});
 assert.equal(out.result().status,200);const q=new URL(calls[1].url).searchParams;assert.equal(q.get('property_id'),'eq.'+p);assert.equal(q.get('status'),'eq.pending');assert.equal(q.get('offset'),'100');assert.equal(q.get('limit'),'100');assert.equal(q.get('order'),'created_at.desc,id.desc');assert.doesNotMatch(q.get('select'),/reservation_id|reference|guest_id/);
});
test('catalog consumes only the scoped published review RPC and never forwards extra fields',async()=>{
 const env={SUPABASE_URL:base,SUPABASE_SECRET_KEY:'sb_secret_fixture_only_0123456789',HOTEL_PROPERTY_ID:p};
 for(const [rows,expected] of [[[{rating:4,comment:'A verified guest review.',publishedOn:'2026-12-01',guestId:u}],[{rating:4,comment:'A verified guest review.',publishedOn:'2026-12-01'}]],[[{rating:9,comment:'Invalid score.',publishedOn:'2026-12-01'}],null],[[],[]]]){
  const out=output();let reviewed=false;await handlePublicCatalog({method:'GET'},out,env,async(url,opts)=>{
   if(url.includes('/properties?'))return Response.json([{id:p,currency:'NGN',timezone:'Africa/Lagos'}]);
   if(url.endsWith('/rpc/hotel_list_public_reviews')){reviewed=true;assert.deepEqual(JSON.parse(opts.body),{p_property:p});return Response.json(rows);}return Response.json([]);
  });assert.equal(reviewed,true);assert.equal(out.result().status,200);assert.deepEqual(out.result().body.reviews,expected);
 }
});
test('published review renderer inserts literal guest text and clears on unavailable data',()=>{
 const create=tag=>({tag,children:[],textContent:'',append(...x){this.children.push(...x)},replaceChildren(){this.children=[]}}),root=create('div'),status=create('p');const listeners={};
 runInNewContext(readFileSync(new URL('../public-reviews.js',import.meta.url),'utf8'),{document:{getElementById:id=>id==='public-review-list'?root:status,createElement:create},window:{addEventListener:(name,fn)=>{listeners[name]=fn}}});
 const comment='<img src=x onerror=alert(1)> Test review';listeners['hotel:property-updated']({detail:{reviews:[{rating:5,comment,publishedOn:'2026-12-01'}]}});assert.equal(root.children.length,1);assert.equal(root.children[0].children[1].textContent,comment);listeners['hotel:property-unavailable']();assert.equal(root.children.length,0);assert.match(status.textContent,/unavailable/);
});
