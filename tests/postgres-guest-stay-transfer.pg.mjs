import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID,randomBytes,createHash} from 'node:crypto';

const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('Disposable CI PostgreSQL required');
const run=async sql=>{
 const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-c',sql],{timeout:30000,maxBuffer:1024*1024});
 return stdout.trim();
};
const service=sql=>run('set role service_role; '+sql);
const q=value=>"'"+String(value).replaceAll("'","''")+"'";

test('Guest stay transfer grants store token digests, enforce property/expiry, and revoke read access',async()=>{
 const property=randomUUID(),guest=randomUUID(),type=randomUUID(),room=randomUUID(),reservation=randomUUID();
 const reference='hotel-'+randomUUID(),token=randomBytes(32).toString('base64url');
 const tokenHash=createHash('sha256').update(token).digest('hex'),nextTokenHash=createHash('sha256').update(randomBytes(32)).digest('hex');
 const latestHash=createHash('sha256').update(randomBytes(32)).digest('hex'),earlyHash=createHash('sha256').update(randomBytes(32)).digest('hex');
 await run("insert into public.properties(id,name) values ("+q(property)+",'Transfer CI hotel');"+
  "insert into public.guests(id,property_id,full_name) values ("+q(guest)+","+q(property)+",'Fixture guest');"+
  "insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ("+q(type)+","+q(property)+",'Transfer room',2,50000);"+
  "insert into public.rooms(id,property_id,room_type_id,room_number) values ("+q(room)+","+q(property)+","+q(type)+",'T1');"+
  "insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key) values ("+
  [reservation,property,guest,type,room].map(q).join(',')+",current_date+100,current_date+101,'confirmed',50000,50000,"+q(randomUUID())+");"+
  "insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status) values ("+
  [reference,property,reservation].map(q).join(',')+",50000,'NGN','verified')");

 const issue="public.hotel_issue_guest_stay_transfer("+[property,reference,tokenHash].map(q).join(',')+",now()+interval '15 minutes')";
 const validate="public.hotel_validate_guest_stay_transfer("+[property,tokenHash].map(q).join(',')+")";
 const revoke="public.hotel_revoke_guest_stay_transfer("+[property,tokenHash].map(q).join(',')+")";
 assert.equal(await service('select '+issue),'t');
 assert.equal(await service('select '+validate),reference);
 assert.equal(await run("select count(*) from hotel_private.guest_stay_transfer_grants where property_id="+q(property)+" and token_hash="+q(tokenHash)+" and reference="+q(reference)+" and token_hash<>"+q(token)),'1');
 assert.equal(await service('select public.hotel_validate_guest_stay_transfer('+q(randomUUID())+','+q(tokenHash)+')'),'');
 const concurrentHashes=[createHash('sha256').update(randomBytes(32)).digest('hex'),createHash('sha256').update(randomBytes(32)).digest('hex')];
 const concurrentIssues=await Promise.all(concurrentHashes.map(hash=>service('select public.hotel_issue_guest_stay_transfer('+[property,reference,hash].map(q).join(',')+",now()+interval '15 minutes')")));
 assert.deepEqual(concurrentIssues,['t','t']);
 const concurrentValidations=await Promise.all(concurrentHashes.map(hash=>service('select public.hotel_validate_guest_stay_transfer('+[property,hash].map(q).join(',')+')')));
 assert.equal(concurrentValidations.filter(result=>result===reference).length,1,'concurrent issuance leaves only one active grant');
 assert.equal(concurrentValidations.filter(result=>result==='').length,1);
 assert.equal(await service('select public.hotel_issue_guest_stay_transfer('+[property,reference,nextTokenHash].map(q).join(',')+",now()+interval '15 minutes')"),'t');
 assert.equal(await service('select '+validate),'','issuing a replacement invalidates the prior code');
 const nextValidate='public.hotel_validate_guest_stay_transfer('+[property,nextTokenHash].map(q).join(',')+')';
 const nextRevoke='public.hotel_revoke_guest_stay_transfer('+[property,nextTokenHash].map(q).join(',')+')';
 assert.equal(await service('select '+nextValidate),reference);
 assert.equal(await service('select '+nextRevoke),'t');
 assert.equal(await service('select '+nextValidate),'');
 assert.equal(await service('select '+nextRevoke),'t','revocation can be safely retried after an uncertain response');
 assert.equal(await service('select public.hotel_issue_guest_stay_transfer('+[property,reference,earlyHash].map(q).join(',')+",now()+interval '1 minute')"),'f');

 const expiredHash=createHash('sha256').update(randomBytes(32)).digest('hex');
 assert.equal(await service('select public.hotel_issue_guest_stay_transfer('+[property,reference,expiredHash].map(q).join(',')+",now()+interval '15 minutes')"),'t');
 await run("update hotel_private.guest_stay_transfer_grants set expires_at=now()-interval '1 second' where property_id="+q(property)+" and token_hash="+q(expiredHash));
 assert.equal(await service('select public.hotel_issue_guest_stay_transfer('+[property,reference,latestHash].map(q).join(',')+",now()+interval '15 minutes')"),'t');
 assert.equal(await service('select public.hotel_validate_guest_stay_transfer('+[property,expiredHash].map(q).join(',')+')'),'');
 assert.equal(await run("select count(*) from hotel_private.guest_stay_transfer_grants where property_id="+q(property)+" and token_hash="+q(expiredHash)),'0','new issuance cleans expired grants for its property');
 assert.equal(await run("select has_table_privilege('authenticated','hotel_private.guest_stay_transfer_grants','SELECT')"),'f');
 assert.equal(await run("select has_table_privilege('service_role','hotel_private.guest_stay_transfer_grants','SELECT')"),'f');
 for(const role of ['anon','authenticated']){
  assert.equal(await run("select has_function_privilege("+q(role)+",'public.hotel_validate_guest_stay_transfer(uuid,text)','EXECUTE')"),'f');
  assert.equal(await run("select has_function_privilege("+q(role)+",'public.hotel_revoke_guest_stay_transfer(uuid,text)','EXECUTE')"),'f');
 }
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_validate_guest_stay_transfer(uuid,text)','EXECUTE')"),'t');
});
