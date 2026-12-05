import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('Disposable CI PostgreSQL required');
const run=async sql=>{const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',sql],{timeout:30000,maxBuffer:1024*1024});return stdout.trim();};
const q=value=>"'"+String(value).replaceAll("'","''")+"'";
const service=sql=>run('set role service_role; '+sql);
const user=(actor,sql)=>run("set role authenticated; select set_config('request.jwt.claim.sub',"+q(actor)+",false); "+sql).then(s=>s.split('\n').slice(1).join('\n'));
const fail=(promise,pattern)=>assert.rejects(promise,error=>pattern.test(String(error.stderr||error)));

test('guest privacy lifecycle is verified-reference, property, replay and role scoped',async()=>{
 const property=randomUUID(),otherProperty=randomUUID(),owner=randomUUID(),manager=randomUUID(),desk=randomUUID(),outsider=randomUUID();
 const guest=randomUUID(),type=randomUUID(),room=randomUUID(),reservation=randomUUID(),reference='hotel-'+randomUUID(),request=randomUUID();
 await run("insert into public.properties(id,name) values ("+q(property)+",'Privacy CI hotel'),("+q(otherProperty)+",'Other hotel');"+
  "insert into auth.users(id) values "+[owner,manager,desk,outsider].map(id=>'('+q(id)+')').join(',')+';'+
  "insert into public.staff_memberships(property_id,user_id,role) values ("+q(property)+','+q(owner)+",'owner'),("+q(property)+','+q(manager)+",'manager'),("+q(property)+','+q(desk)+",'front_desk');"+
  "insert into public.guests(id,property_id,full_name,email,phone) values ("+q(guest)+','+q(property)+",'Privacy Fixture','old@example.test','+2348000000000');"+
  "insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ("+q(type)+','+q(property)+",'Privacy room',2,50000);"+
  "insert into public.rooms(id,property_id,room_type_id,room_number) values ("+q(room)+','+q(property)+','+q(type)+",'P1');"+
  "insert into public.reservations(id,property_id,guest_id,room_type_id,room_id,check_in,check_out,status,nightly_rate_minor,total_minor,request_key) values ("+
  [reservation,property,guest,type,room].map(q).join(',')+",current_date+10,current_date+11,'confirmed',50000,50000,"+q(randomUUID())+');'+
  "insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status) values ("+[reference,property,reservation].map(q).join(',')+",50000,'NGN','verified')");
 assert.equal(await service('select public.hotel_set_guest_contact_consent('+q(property)+','+q(reference)+',true)'),'t');
 assert.equal(await service("select public.hotel_get_guest_contact_consent("+q(property)+','+q(reference)+")->>'marketing'"),'true');
 await fail(service('select public.hotel_set_guest_contact_consent('+q(otherProperty)+','+q(reference)+',true)'),/42501/);
 const submit='public.hotel_request_guest_privacy_action('+[property,reference,request,'contact_change','new@example.test','+2348010000000'].map(q).join(',')+')';
 assert.equal(await service('select '+submit),request);
 assert.equal(await service('select '+submit),request,'same request and payload is retry-safe');
 await fail(service('select public.hotel_request_guest_privacy_action('+[property,reference,request,'data_access'].map(q).join(',')+',null,null)'),/23505/);
 await fail(service('select public.hotel_request_guest_privacy_action('+[property,reference,randomUUID(),'contact_change','other@example.test','+2348020000000'].map(q).join(',')+')'),/23505/);
 assert.equal(await user(desk,"select requested_email is null and requested_phone is null from public.hotel_list_guest_privacy_requests("+q(property)+')'),'t');
 assert.equal(await user(manager,"select requested_email||':'||requested_phone from public.hotel_list_guest_privacy_requests("+q(property)+')'),'new@example.test:+2348010000000');
 await fail(user(outsider,'select count(*) from public.hotel_list_guest_privacy_requests('+q(property)+')'),/42501/);
 await fail(user(desk,"select public.hotel_decide_guest_privacy_request("+q(property)+','+q(request)+",'completed')"),/42501/);
 assert.equal(await user(manager,"select public.hotel_decide_guest_privacy_request("+q(property)+','+q(request)+",'in_progress')"),'in_progress');
 assert.equal(await user(owner,"select public.hotel_decide_guest_privacy_request("+q(property)+','+q(request)+",'completed')"),'completed');
 assert.equal(await run('select email||\':\'||phone from public.guests where id='+q(guest)),'new@example.test:+2348010000000','only an owner/manager completion applies the reviewed contact change');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(property)+" and action in ('guest.contact_consent_changed','guest.privacy_requested','guest.privacy_decided')"),'4');
 for(const role of ['anon','authenticated','service_role']){
  assert.equal(await run("select has_table_privilege("+q(role)+",'hotel_private.guest_privacy_requests','SELECT')"),'f');
 }
});
