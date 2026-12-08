import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {resolveServiceIdentity,receiptIdentityFields} from '../server/worthkind-identity.js';
const tenant='11111111-1111-4111-8111-111111111111';
const record='22222222-2222-4222-8222-222222222222';
const env={VERCEL_ENV:'preview',HOTEL_PROPERTY_ID:tenant,HOTEL_WORTHKIND_IDENTITY_ENABLED:'true',WK_IDENTITY_API_KEY:'wk_'+Buffer.alloc(32,7).toString('base64url')};
const identity={version:1,product:'hotel-os',environment:'test',tenantId:tenant,recordId:record,type:'food',keyId:9};
function signedToken(){
 const h=Buffer.alloc(39);h[0]=1;h.writeUInt16BE(1,1);h.writeUInt16BE(3,3);h.writeUInt16BE(9,5);
 Buffer.from(tenant.replaceAll('-',''),'hex').copy(h,7);Buffer.from(record.replaceAll('-',''),'hex').copy(h,23);
 const {privateKey}=generateKeyPairSync('ed25519');
 return 'WK1.'+Buffer.concat([h,sign(null,Buffer.concat([Buffer.from('worthkind.service-identity.v1\0','ascii'),h]),privateKey)]).toString('base64url');
}
const token=signedToken();
// Synthetic HTTP contract fixtures: these are not live service acceptance.
const response=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const unreachable=()=>{throw Error('Unexpected outbound request')};
test('disabled identity leaves legacy receipt fields unchanged',async()=>{
 assert.deepEqual(await receiptIdentityFields({env:{},tenantId:tenant,type:'food',recordId:record},unreachable),{});
});
test('missing client credentials fail closed',async()=>{
 const bad={...env,WK_IDENTITY_API_KEY:'invalid'};
 assert.deepEqual(await receiptIdentityFields({env:bad,tenantId:tenant,type:'food',recordId:record},unreachable),{serviceIdentityStatus:'unavailable'});
 await assert.rejects(resolveServiceIdentity({env:bad,tenantId:tenant,token},unreachable),{status:503});
});
test('resolve delegates cryptographic verification to pinned service with scoped tenant',async()=>{
 let calls=0;
 const out=await resolveServiceIdentity({env,tenantId:tenant,token},async(url,opts)=>{
  calls++;assert.equal(url,'https://hknumofcnaywhepntnbb.supabase.co/functions/v1/service-identity/v1/identities/resolve');
  assert.equal(opts.method,'POST');assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer '+env.WK_IDENTITY_API_KEY);
  assert.deepEqual(JSON.parse(opts.body),{tenantId:tenant,token});
  return response({identity});
 });
 assert.deepEqual(out,identity);assert.equal(calls,1);
});
test('malformed token and tenant mismatch do not contact identity service',async()=>{
 let calls=0;const request=async()=>{calls++;return response({identity})};
 await assert.rejects(resolveServiceIdentity({env,tenantId:tenant,token:'WK1.bad'},request),{status:422});
 await assert.rejects(resolveServiceIdentity({env,tenantId:record,token},request),{status:503});
 assert.equal(calls,0);
});
test('wrong identity scope and response/header mismatch fail closed',async()=>{
 for(const fields of [{environment:'live'},{product:'other'},{tenantId:record},{type:'stay'},{recordId:tenant},{keyId:10},{version:2}]){
  await assert.rejects(resolveServiceIdentity({env,tenantId:tenant,token},async()=>response({identity:{...identity,...fields}})),{status:503});
 }
});
test('provider refusal of a forged or revoked identity is never treated as verified',async()=>{
 await assert.rejects(resolveServiceIdentity({env,tenantId:tenant,token},async()=>new Response('{}',{status:403})),{status:403});
});
test('malformed QR or wrong scope does not become signed receipt success',async()=>{
 assert.deepEqual(await receiptIdentityFields({env,tenantId:tenant,type:'food',recordId:record},async(url,opts)=>{
  assert.equal(url,'https://hknumofcnaywhepntnbb.supabase.co/functions/v1/service-identity/v1/identities/issue');
  assert.deepEqual(JSON.parse(opts.body),{tenantId:tenant,type:'food',recordId:record,includeQr:true});
  return response({identity,token,qrDataUrl:'data:image/png;base64,AAAA'});
 }),{serviceIdentityStatus:'unavailable'});
});
