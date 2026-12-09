import test from 'node:test';
import assert from 'node:assert/strict';
import {runAcceptanceSql} from './support/hosted-postgres.mjs';
import {randomUUID} from 'node:crypto';

const run=runAcceptanceSql;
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
test('Notification claims allow one worker, safely retry, and stop after the provider deduplication window',async()=>{
 await setup();
 const id=await resource('events','Conference room',120),slotId=await slot(id,'2090-04-15','12:00','14:00');
 const [enq]=await enquiry('event','conference',10,null,eventOne);
 await run("update public.guest_enquiries set preferred_date='2090-04-15' where property_id="+q(prop)+" and id="+q(enq));
 const key=randomUUID();
 const confirmed=await confirm(eventOne,enq,id,slotId,key,1);
 assert.equal(await confirm(eventOne,enq,id,slotId,key,1),confirmed);
 const job=await run("select id from public.notification_jobs where property_id="+q(prop));
 assert.match(job,/^[a-f0-9-]{36}$/);
 const claim=()=>run("set role service_role; select public.hotel_claim_notification("+[prop,job].map(q).join(',')+")").then(value=>value&&JSON.parse(value));
 const finish=(token,accepted)=>run("set role service_role; select public.hotel_finish_notification("+[prop,job,token,accepted].map(q).join(',')+")");
 await fail(user(owner,'select public.hotel_claim_notification('+[prop,job].map(q).join(',')+')'),/42501/);
 // Native or legacy CI uses independent psql connections; observe actual
 // overlapping transactions rather than counting Promise.all as proof.
 const raceClaim=()=>run("set role service_role; with started as materialized (select pg_backend_pid() pid,clock_timestamp() started), claimed as materialized (select started.*,public.hotel_claim_notification("+[prop,job].map(q).join(',')+") claim from started), held as materialized (select claimed.*,pg_sleep(0.25) from claimed) select jsonb_build_object('pid',pid,'started',started,'finished',clock_timestamp(),'claim',claim) from held;").then(JSON.parse);
 const races=await Promise.all(Array.from({length:16},raceClaim));
 assert.equal(new Set(races.map(x=>x.pid)).size,16);
 assert.ok(races.some((a,i)=>races.slice(i+1).some(b=>Math.max(Date.parse(a.started),Date.parse(b.started))<Math.min(Date.parse(a.finished),Date.parse(b.finished)))),'Database sessions must overlap');
 const results=races.map(x=>x.claim);
 const first=results.find(Boolean);
 assert.equal(results.filter(Boolean).length,1);
 assert.equal(first.id,job);
 assert.equal(first.payload.resourceName,'Conference room');
 assert.equal(await finish(first.token,false),'t');
 assert.equal(await claim(),'');
 await run("update public.notification_jobs set scheduled_at=now() where id="+q(job));
 const retried=await claim();
 assert.notEqual(retried.token,first.token);
 assert.deepEqual(retried.payload,first.payload);
 assert.equal(await finish(first.token,true),'f');
 assert.equal(await finish(retried.token,false),'t');
 await run("update public.notification_jobs set scheduled_at=now() where id="+q(job)+"; update hotel_private.notification_deliveries set first_attempt_at=now()-interval '24 hours' where job_id="+q(job));
 assert.deepEqual(await claim(),{state:'review'});
 assert.equal(await claim(),'');
});
test('Shift handoffs are confined to active same-property staff and capture a single acknowledgment',async()=>{
 await setup();
 const handoff=randomUUID(),note='Confirm the transport supplier with the guest before arrival.';
 const post=(actor,team,text=note)=>user(actor,'select public.hotel_create_shift_handoff('+[prop,handoff,team,text].map(q).join(',')+')');
 const list=(actor)=>user(actor,'select id from public.hotel_list_shift_handoffs('+q(prop)+')');
 const acknowledge=(actor)=>user(actor,'select public.hotel_acknowledge_shift_handoff('+[prop,handoff].map(q).join(',')+')');
 await fail(post(eventOne,'front_desk'),/42501/);
 await fail(post(foreignEvent,'front_desk'),/42501/);
 assert.equal(await post(frontDesk,'front_desk'),handoff);
 assert.equal(await post(frontDesk,'front_desk'),handoff);
 await fail(post(frontDesk,'front_desk','A different note with the same identifier.'),/23505/);
 assert.equal(await list(frontDesk),handoff);
 assert.equal(await list(eventOne),'');
 assert.equal(await list(foreignEvent),'');
 await fail(acknowledge(frontDesk),/42501/);
 await fail(acknowledge(eventOne),/42501/);
 await run("update public.staff_memberships set active=false where user_id="+q(manager));
 assert.equal(await list(manager),'');
 await fail(acknowledge(manager),/42501/);
 const outcomes=await Promise.all([acknowledge(owner),acknowledge(owner)]);
 assert.ok(outcomes[0]);assert.equal(outcomes[0],outcomes[1]);
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(prop)+" and entity_type='shift_handoff'"),'2');
});
test('Assigned concierge staff can reserve a vehicle or concierge slot within property capacity',async()=>{
 await setup();
 const courier=randomUUID();
 await run("insert into auth.users(id) values ("+q(courier)+"); insert into public.staff_memberships(property_id,user_id,role) values ("+[prop,courier,'concierge'].map(q).join(',')+")");
 const date='2090-04-15';
 const vehicle=await resource('transport','Hotel shuttle',4),concierge=await resource('concierge','Tour desk',null);
 await fail(slot(vehicle,date,'12:00','14:00',2),/one trip per slot/);
 const trip=await slot(vehicle,date,'12:00','14:00'),appointment=await slot(concierge,date,'12:00','14:00',2);
 const transport=await enquiry('service','transport',4,'12:30',courier);
 const second=await enquiry('service','transport',2,'12:30',courier);
 const general=await enquiry('service','concierge',1,'12:15',courier);
 const oversized=await enquiry('service','transport',5,'12:30',courier);
 const requests=[transport,second,general,oversized];
 await run("update public.guest_enquiries set preferred_date="+q(date)+" where property_id="+q(prop)+" and id in ("+requests.map(x=>q(x[0])).join(',')+")");
 await fail(confirm(frontDesk,transport[0],vehicle,trip,randomUUID(),1),/42501/);
 await fail(confirm(foreignEvent,transport[0],vehicle,trip,randomUUID(),1),/42501/);
 await fail(confirm(courier,oversized[0],vehicle,trip,randomUUID(),1),/does not match this request/);
 await fail(confirm(courier,general[0],vehicle,trip,randomUUID(),1),/Resource unavailable for this department/);
 const key=randomUUID();
 const racing=await Promise.allSettled([confirm(courier,transport[0],vehicle,trip,key,1),confirm(courier,second[0],vehicle,trip,randomUUID(),1)]);
 assert.equal(racing.filter(result=>result.status==='fulfilled').length,1);
 assert.match(racing.find(result=>result.status==='rejected').reason.stderr,/Selected availability is no longer available/);
 assert.equal(JSON.parse(await confirm(courier,general[0],concierge,appointment,randomUUID(),1)).status,'confirmed');
 const booking=JSON.parse(racing.find(result=>result.status==='fulfilled').value);
 const transition=(status,version)=>user(courier,"select public.hotel_transition_service_booking("+[prop,booking.bookingId,status,'',version].map(q).join(',')+")");
 assert.equal(await transition('in_progress',1),'in_progress');
 assert.equal(await transition('completed',2),'completed');
 assert.equal(await user(courier,"select count(*) from public.hotel_service_bookings where property_id="+q(prop)), '2');
});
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
