import test from 'node:test';
import assert from 'node:assert/strict';
import {publicRoomRateLimitKey,consumePublicRoomRateLimit} from '../server/public-rate-limits.js';

const property='00000000-0000-4000-8000-000000000001';
const db={url:'https://test.supabase.co',property,key:'service-secret-for-fixture'};
const req=address=>({headers:{'x-vercel-forwarded-for':address},socket:{remoteAddress:'127.0.0.1'}});
test('public rate limit keys are stable, scoped HMACs and never contain the source address',()=>{
 const first=publicRoomRateLimitKey(db,req('203.0.113.8, 10.0.0.1'),'checkout',{VERCEL:'1'});
 assert.equal(first,publicRoomRateLimitKey(db,req('203.0.113.8'),'checkout',{VERCEL:'1'}));
 assert.match(first,/^[a-f0-9]{64}$/);
 assert.notEqual(first,publicRoomRateLimitKey(db,req('203.0.113.8'),'availability',{VERCEL:'1'}));
 assert.notEqual(first,publicRoomRateLimitKey(db,req('203.0.113.9'),'checkout',{VERCEL:'1'}));
 assert.notEqual(first,publicRoomRateLimitKey({...db,property:'00000000-0000-4000-8000-000000000002'},req('203.0.113.8'),'checkout',{VERCEL:'1'}));
 assert.equal(first.includes('203.0.113.8'),false);
});
test('rate limit RPC receives only a keyed hash and denies only explicit quota responses',async()=>{
 let sent;
 const allowed=await consumePublicRoomRateLimit(db,req('203.0.113.8'),'checkout',{VERCEL:'1'},async(url,options)=>{
  assert.ok(url.endsWith('/rpc/hotel_consume_public_room_rate_limit'));
  sent=JSON.parse(options.body);return Response.json(true);
 });
 assert.deepEqual(allowed,{allowed:true});
 assert.deepEqual(sent,{p_property:property,p_scope:'checkout',p_subject_key:publicRoomRateLimitKey(db,req('203.0.113.8'),'checkout',{VERCEL:'1'})});
 const limited=await consumePublicRoomRateLimit(db,req('203.0.113.8'),'checkout',{VERCEL:'1'},async()=>Response.json({message:'Public request rate exceeded',code:'P0001',details:'55'},{status:400}));
 assert.deepEqual(limited,{limited:true,retryAfter:55});
 const unavailable=await consumePublicRoomRateLimit(db,req('203.0.113.8'),'checkout',{VERCEL:'1'},async()=>Response.json({message:'database unavailable'},{status:503}));
 assert.deepEqual(unavailable,{unavailable:true});
});
