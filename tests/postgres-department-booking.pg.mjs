import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('Disposable CI PostgreSQL required');
const run=async sql=>{
 const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql],{timeout:30000,maxBuffer:1024*1024});
 return stdout.trim();
};
const user=(actor,sql)=>run("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false); "+sql).then(s=>s.split('\n').slice(1).join('\n'));
const fail=(promise,pattern)=>assert.rejects(promise,e=>pattern.test(String(e.stderr||e)));
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
const note='Guest requests a preferred event arrangement';
let prop,otherProp,owner,manager,eventOne,eventTwo,facilityOne,facilityTwo,inactiveEvent,foreignEvent,frontDesk;
async function setup(){
 prop=randomUUID();otherProp=randomUUID();owner=randomUUID();manager=randomUUID();eventOne=randomUUID();eventTwo=randomUUID();
 facilityOne=randomUUID();facilityTwo=randomUUID();inactiveEvent=randomUUID();foreignEvent=randomUUID();frontDesk=randomUUID();
 await run("insert into public.properties(id,name) values ("+q(prop)+",'Department CI hotel'),("+q(otherProp)+",'Other CI hotel'); "+
  "insert into auth.users(id) values "+[owner,manager,eventOne,eventTwo,facilityOne,facilityTwo,inactiveEvent,foreignEvent,frontDesk].map(id=>"("+q(id)+")").join(',')+"; "+
  "insert into public.staff_memberships(property_id,user_id,role,active) values "+
  [ [prop,owner,'owner',true],[prop,manager,'manager',true],[prop,eventOne,'events',true],[prop,eventTwo,'events',true],
    [prop,facilityOne,'facilities',true],[prop,facilityTwo,'facilities',true],[prop,inactiveEvent,'events',false],
    [otherProp,foreignEvent,'events',true],[prop,frontDesk,'front_desk',true] ]
   .map(([p,u,r,a])=>"("+[p,u,r,a].map(q).join(',')+")").join(',')+";");
}
async function enquiry(kind,topic,party=10,time='12:00',assigned=null){
 const id=randomUUID(),date='2027-04-15';
 await run("insert into public.guest_enquiries(property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,preferred_time,party_size,detail,submission_fingerprint,assigned_to) values ("+
  [prop,randomUUID(),kind,topic,'Fixture guest','guest-'+id.slice(0,8)+'@example.test',date,time,party,note,'f'.repeat(64),assigned].map(x=>x===null?'null':q(x)).join(',')+");");
 const row=await run("select id||':'||version from public.guest_enquiries where property_id="+q(prop)+" and guest_email="+q('guest-'+id.slice(0,8)+'@example.test'));
 return row.split(':');
}
const resource=async(department,name,partyLimit,actor=owner)=>user(actor,"select public.hotel_create_service_resource("+[prop,department,name,partyLimit].map(x=>x===null?'null':q(x)).join(',')+");");
const slot=async(resourceId,date,start,end,capacity=1,actor=manager)=>user(actor,"select public.hotel_create_service_slot("+[prop,resourceId,date,start,end,capacity].map(x=>x===null?'null':q(x)).join(',')+");");
const assignEvent=async(enq,assignee,version=1)=>user(manager,"select public.hotel_assign_event_enquiry("+[prop,enq,assignee,version].map(q).join(',')+");");
const assignFacility=async(enq,assignee,version=1)=>user(manager,"select public.hotel_assign_facility_enquiry("+[prop,enq,assignee,version].map(q).join(',')+");");
const confirm=async(actor,enq,resourceId,slotId,key,version)=>user(actor,"select public.hotel_confirm_service_booking("+[prop,enq,resourceId,slotId,key,version].map(q).join(',')+");");
test('Event role invitation, assignment, read isolation and explicit venue confirmation are property scoped',async()=>{
 await setup();
 const eventId=randomUUID();
 await run("insert into public.guest_enquiries(property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,party_size,detail,submission_fingerprint) values ("+
  [prop,randomUUID(),'event','conference','Event guest','event@example.test','2027-04-15',80,note,'a'.repeat(64)].map(q).join(',')+");");
 const event=await run("select id||':'||version from public.guest_enquiries where property_id="+q(prop)+" and guest_email='event@example.test'");
 const [id,version]=event.split(':');
 await fail(assignEvent(id,inactiveEvent,Number(version)),/Events staff member unavailable/);
 await fail(assignEvent(id,foreignEvent,Number(version)),/Events staff member unavailable/);
 await fail(user(eventOne,"select public.hotel_assign_event_enquiry("+[prop,id,eventOne,Number(version)].map(q).join(',')+")"),/42501/);
 await fail(assignEvent(id,eventOne,Number(version)+1),/40001/);
 assert.equal(await assignEvent(id,eventOne,Number(version)),id);
 assert.equal(await assignEvent(id,eventOne,Number(version)),id,'same assignment retry is idempotent');
 assert.equal(await user(frontDesk,"select count(*) from public.guest_enquiries where property_id="+q(prop)+" and kind="+q('event')),'0','front desk cannot read event-department work');
 assert.equal(await user(eventTwo,"select count(*) from public.guest_enquiries where property_id="+q(prop)+" and kind="+q('event')),'0','events staff sees only assigned work');
 assert.equal(await user(eventOne,"select count(*) from public.guest_enquiries where property_id="+q(prop)+" and id="+q(id)),'1');
 const venue=await resource('events','Conference room',60),venueId=venue;
 await fail(confirm(eventOne,id,venueId,randomUUID(),randomUUID(),Number(version)+1),/no longer available|availability does not match/);
 const venueSlot=await slot(venueId,'2027-04-15','12:00','18:00',1);
 await fail(confirm(frontDesk,id,venueId,venueSlot,randomUUID(),Number(version)+1),/42501/);
 await fail(confirm(eventOne,id,venueId,venueSlot,randomUUID(),Number(version)+1),/does not match this request/);
 await run("update public.guest_enquiries set party_size=50,version=version+1 where property_id="+q(prop)+" and id="+q(id));
 const key=randomUUID();
 const result=JSON.parse(await confirm(eventOne,id,venueId,venueSlot,key,Number(version)+2));
 assert.equal(result.status,'confirmed');
 assert.equal(await run("select status||':'||reserved_bookings from public.hotel_service_bookings b join public.hotel_service_availability_slots s on s.property_id=b.property_id and s.id=b.slot_id where b.property_id="+q(prop)+" and b.enquiry_id="+q(id)),'confirmed:1');
 const retry=JSON.parse(await confirm(eventOne,id,venueId,venueSlot,key,1));
 assert.equal(retry.bookingId,result.bookingId,'same request key returns the original booking after the response is retried');
});
test('Concurrent event confirmations serialize one venue slot and leave the losing enquiry recoverable',async()=>{
 await setup();
 const venue=await resource('events','Banquet hall',120),venueSlot=await slot(venue,'2027-04-15','12:00','18:00',1);
 const a=await enquiry('event','banquet',90,null),b=await enquiry('event','banquet',90,null);
 await assignEvent(a[0],eventOne,Number(a[1]));await assignEvent(b[0],eventTwo,Number(b[1]));
 const attempts=await Promise.allSettled([
  confirm(eventOne,a[0],venue,venueSlot,randomUUID(),Number(a[1])+1),
  confirm(eventTwo,b[0],venue,venueSlot,randomUUID(),Number(b[1])+1)
 ]);
 assert.equal(attempts.filter(item=>item.status==='fulfilled').length,1);
 assert.equal(attempts.filter(item=>item.status==='rejected').length,1);
 assert.equal(await run("select reserved_bookings from public.hotel_service_availability_slots where property_id="+q(prop)+" and id="+q(venueSlot)),'1');
 assert.equal(await run("select count(*) from public.hotel_service_bookings where property_id="+q(prop)+" and slot_id="+q(venueSlot)),'1');
 assert.equal(await run("select count(*) from public.guest_enquiries e where e.property_id="+q(prop)+" and e.id in ("+q(a[0])+","+q(b[0])+") and e.status='open'"),'1','losing request remains open for staff recovery');
});
test('Facility appointments enforce role, concurrency capacity, exceptions, stale protection and completion handoff',async()=>{
 await setup();
 const room=await resource('facilities','Spa treatment room',null),roomSlot=await slot(room,'2027-04-15','12:00','14:00',2);
 const one=await enquiry('service','facility_appointment',1,'12:30'),two=await enquiry('service','facility_appointment',2,'12:30'),three=await enquiry('service','facility_appointment',1,'12:30');
 await assignFacility(one[0],facilityOne,Number(one[1]));await assignFacility(two[0],facilityTwo,Number(two[1]));await assignFacility(three[0],facilityOne,Number(three[1]));
 await fail(confirm(frontDesk,one[0],room,roomSlot,randomUUID(),Number(one[1])+1),/42501/);
 const results=await Promise.all([
  confirm(facilityOne,one[0],room,roomSlot,randomUUID(),Number(one[1])+1),
  confirm(facilityTwo,two[0],room,roomSlot,randomUUID(),Number(two[1])+1)
 ]);
 assert.equal(results.length,2);
 await fail(confirm(facilityOne,three[0],room,roomSlot,randomUUID(),Number(three[1])+1),/no longer available/);
 const bookingId=await run("select id from public.hotel_service_bookings where property_id="+q(prop)+" and enquiry_id="+q(one[0]));
 assert.equal(await user(facilityOne,"select count(*) from public.hotel_service_bookings where property_id="+q(prop)+" and id="+q(bookingId)),'1');
 assert.equal(await user(facilityTwo,"select count(*) from public.hotel_service_bookings where property_id="+q(prop)+" and id="+q(bookingId)),'0');
 await fail(user(facilityOne,"select public.hotel_transition_service_booking("+[prop,bookingId,'exception','No',1].map(q).join(',')+")"),/Invalid arrangement update/);
 assert.equal(await user(facilityOne,"select public.hotel_transition_service_booking("+[prop,bookingId,'exception','Guest requested later time',1].map(q).join(',')+")"),'exception');
 await fail(user(facilityOne,"select public.hotel_transition_service_booking("+[prop,bookingId,'completed','',1].map(q).join(',')+")"),/40001/);
 assert.equal(await user(facilityOne,"select public.hotel_transition_service_booking("+[prop,bookingId,'in_progress','',2].map(q).join(',')+")"),'in_progress');
 assert.equal(await user(facilityOne,"select public.hotel_transition_service_booking("+[prop,bookingId,'completed','',3].map(q).join(',')+")"),'completed');
 assert.equal(await run("select status from public.guest_enquiries where property_id="+q(prop)+" and id="+q(one[0])),'resolved');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(prop)+" and action='service_arrangement.updated' and entity_id="+q(bookingId)),'3');
});
