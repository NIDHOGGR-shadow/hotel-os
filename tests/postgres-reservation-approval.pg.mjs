import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('Disposable CI PostgreSQL required');
const run=async sql=>{
 const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql],{timeout:30000,maxBuffer:1024*1024});return stdout.trim();
};
const user=(actor,sql)=>run("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false); "+sql).then(s=>s.split('\n').slice(1).join('\n'));
const fail=(promise,pattern)=>assert.rejects(promise,e=>pattern.test(String(e.stderr||e)));
const note='Guest requested a change in writing',decision='Reviewed original reservation terms';
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
async function seed({policy=true,rooms=1,daysUntilArrival=10}={}){
 const p=randomUUID(),owner=randomUUID(),manager=randomUUID(),desk=randomUUID(),other=randomUUID(),g=randomUUID(),t=randomUUID(),r=randomUUID();
 await run("insert into public.properties(id,name) values ("+q(p)+",'Approval CI hotel'); insert into auth.users(id) values "+[owner,manager,desk,other].map(x=>"("+q(x)+")").join(",")+"; insert into public.staff_memberships(property_id,user_id,role) values ("+q(p)+","+q(owner)+",'owner'),("+q(p)+","+q(manager)+",'manager'),("+q(p)+","+q(desk)+",'front_desk'); insert into public.property_features(property_id,feature) values ("+q(p)+",'reservations'); insert into public.guests(id,property_id,full_name) values ("+q(g)+","+q(p)+",'Fixture guest'); insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ("+q(t)+","+q(p)+",'Fixture rooms',2,75000); insert into public.rooms(id,property_id,room_type_id,room_number) values ("+q(r)+","+q(p)+","+q(t)+",'101'); "+Array.from({length:rooms-1},(_,i)=>"insert into public.rooms(property_id,room_type_id,room_number) values ("+q(p)+","+q(t)+","+q(102+i)+");").join(' '));
 const x={p,owner,manager,desk,other,g,t,r};
 if(policy)assert.equal(await publish(x),'1');
 const res=await user(desk,"select public.create_room_reservation("+[p,g,t].map(q).join(',')+",current_date+"+daysUntilArrival+",current_date+"+(daysUntilArrival+2)+","+q(randomUUID())+");");
 return {...x,res};
}
const publish=(x,version=0,actor=x.owner,cutoff=0,refund=8000)=>user(actor,"select public.hotel_publish_reservation_policy("+q(x.p)+","+version+",'14:00',"+cutoff+",0,120,"+refund+");");
const request=(x,{id=randomUUID(),actor=x.desk,kind='cancel',reason=note,start="null",end="null"}={})=>user(actor,"select public.hotel_request_reservation_change("+[x.p,x.res,id,kind,reason].map(q).join(',')+","+start+","+end+");");
const decide=(x,id,approve=true,actor=x.manager,n=decision)=>user(actor,"select public.hotel_decide_reservation_change("+q(x.p)+","+q(id)+","+approve+","+q(n)+");");
const row=(x,fields)=>run("select "+fields+" from public.reservations where property_id="+q(x.p)+" and id="+q(x.res));
const req=(x,id,fields)=>run("select "+fields+" from public.reservation_change_requests where property_id="+q(x.p)+" and id="+q(id));
test('A reviewed day close is property-scoped, immutable, and safe to retry concurrently',async()=>{
 const x=await seed();
 await run("insert into public.property_features(property_id,feature) values ("+q(x.p)+",'reporting')");
 const day="(now() at time zone 'Africa/Lagos')::date";
 const read=(date,actor=x.owner)=>user(actor,"select public.hotel_daily_close_state("+q(x.p)+","+date+")").then(JSON.parse);
 const close=(date,fingerprint,review='Checked the posted ledger totals.',actor=x.manager)=>user(actor,
  "select public.hotel_record_daily_close("+q(x.p)+","+date+","+q(fingerprint)+","+q(review)+")").then(JSON.parse);
 const pending=await read(day+'-1');
 await fail(read(day+'-1',x.other),/42501/);
 await fail(close(day+'-1',pending.fingerprint,undefined,x.desk),/42501/);
 const today=await read(day);
 await fail(close(day,today.fingerprint),/Close the day after it ends/);
 await run("update public.rooms set condition='dirty' where id="+q(x.r));
 await fail(close(day+'-1',pending.fingerprint),/40001/);
 const revised=await read(day+'-1');
 const [first,retry]=await Promise.all([close(day+'-1',revised.fingerprint),close(day+'-1',revised.fingerprint)]);
 assert.ok(first.closedAt);assert.deepEqual(first,retry);
 await fail(close(day+'-1',revised.fingerprint,'Different review result.'),/40001/);
 assert.deepEqual(await read(day+'-1'),{...first,currentReportChanged:false});
 await run("update public.rooms set condition='ready' where id="+q(x.r));
 // The closed snapshot stays immutable; the current report drift is explicit.
 assert.deepEqual(await read(day+'-1'),{...first,currentReportChanged:true});
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='finance.day_closed'"),'1');
 await fail(user(x.owner,'select * from hotel_private.daily_closes'),/42501/);
});
test('R01 property owner publishes explicit immutable version; unauthorized roles and stale versions rejected',async()=>{
 const x=await seed();
 await fail(publish(x,1,x.manager),/42501/);await fail(publish(x,1,x.other),/42501/);await fail(publish(x,0),/40001/);
 await fail(publish(x,1,x.owner,-1),/22023/);await fail(publish(x,1,x.owner,0,10001),/22023/);
 assert.equal(await publish(x,1,x.owner,0,1000),'2');
 assert.equal(await run("select count(*) from public.reservation_change_policies where property_id="+q(x.p)),'2');
 assert.equal(await run("select policy_version from hotel_private.reservation_policy_snapshots where reservation_id="+q(x.res)),'1');
 await fail(user(x.owner,"update public.reservation_change_policies set cancellation_refund_bps=10000 where property_id="+q(x.p)),/42501/);
});
test('Housekeeping dispatch is property and role scoped, validates active assignees, and leaves room condition unchanged',async()=>{
 const x=await seed(),housekeeper=randomUUID(),secondHousekeeper=randomUUID(),inactive=randomUUID(),foreignHousekeeper=randomUUID(),otherProperty=randomUUID(),task=randomUUID();
 await run("insert into auth.users(id) values "+[housekeeper,secondHousekeeper,inactive,foreignHousekeeper,otherProperty].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(housekeeper)+",'housekeeping',true),("+q(x.p)+","+q(secondHousekeeper)+",'housekeeping',true),("+q(x.p)+","+q(inactive)+",'housekeeping',false),("+q(otherProperty)+","+q(foreignHousekeeper)+",'housekeeping',true); insert into public.property_features(property_id,feature) values ("+q(x.p)+",'housekeeping'); insert into public.housekeeping_tasks(id,property_id,room_id,reservation_id) values ("+q(task)+","+q(x.p)+","+q(x.r)+","+q(x.res)+")");
 const assign=(actor,person,version=1)=>user(actor,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+(person===null?'null':q(person))+","+version+")");
 const state=()=>run("select assignee_id::text,version from public.housekeeping_tasks where property_id="+q(x.p)+" and id="+q(task));
 const audits=()=>run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='housekeeping.turnover_assigned' and entity_id="+q(task));
 await fail(assign(x.desk,housekeeper),/42501/);
 await fail(assign(x.manager,inactive),/Housekeeping staff member unavailable/);
 await fail(assign(x.manager,foreignHousekeeper),/Housekeeping staff member unavailable/);
 await fail(assign(x.manager,housekeeper,0),/Invalid task version/);
 await fail(user(x.manager,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+q(housekeeper)+")"),/42501/);
 assert.equal(await run("select has_function_privilege('anon','public.hotel_assign_turnover(uuid,uuid,uuid,integer)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_assign_turnover(uuid,uuid,uuid)','EXECUTE')"),'f');
 const race=await Promise.allSettled([assign(x.owner,housekeeper),assign(x.manager,secondHousekeeper)]);
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1);assert.equal(race.filter(r=>r.status==='rejected').length,1);
 assert.match(String(race.find(r=>r.status==='rejected').reason.stderr||race.find(r=>r.status==='rejected').reason),/40001/);
 const winner=race[0].status==='fulfilled'?housekeeper:secondHousekeeper,loser=winner===housekeeper?secondHousekeeper:housekeeper;
 assert.equal(await state(),winner+'|2');assert.equal(await audits(),'1');
 await fail(assign(x.manager,loser,1),/40001/);await fail(assign(x.manager,winner,1),/40001/);await fail(assign(x.manager,null,1),/40001/);
 assert.equal(await assign(x.manager,winner,2),task);assert.equal(await state(),winner+'|2');assert.equal(await audits(),'1');
 assert.equal(await assign(x.manager,loser,2),task);assert.equal(await state(),loser+'|3');assert.equal(await audits(),'2');
 assert.equal(await assign(x.manager,null,3),task);assert.equal(await state(),'|4');assert.equal(await audits(),'3');
 assert.equal(await assign(x.manager,housekeeper,4),task);assert.equal(await state(),housekeeper+'|5');assert.equal(await audits(),'4');
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(x.r)), 'ready');
 await run("update public.housekeeping_tasks set status='in_progress' where property_id="+q(x.p)+" and id="+q(task));
 await fail(assign(x.manager,null,5),/Turnover unavailable for assignment/);
 assert.equal(await run("select has_table_privilege('authenticated','public.housekeeping_tasks','UPDATE')"),'f');
});
test('Event enquiries route only to active same-property events staff and never confirm by assignment',async()=>{
 const x=await seed(),eventsStaff=randomUUID(),secondEventsStaff=randomUUID(),inactive=randomUUID(),foreignEvents=randomUUID(),otherProperty=randomUUID(),event=randomUUID(),general=randomUUID(),requestKey=randomUUID();
 await run("insert into auth.users(id) values "+[eventsStaff,secondEventsStaff,inactive,foreignEvents,otherProperty].map(id=>"("+q(id)+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values "+
  "("+q(x.p)+","+q(eventsStaff)+",'events',true),("+q(x.p)+","+q(secondEventsStaff)+",'events',true),("+q(x.p)+","+q(inactive)+",'events',false),("+q(otherProperty)+","+q(foreignEvents)+",'events',true); "+
  "insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,party_size,detail,submission_fingerprint) values ("+
  [event,x.p,requestKey,'event','meeting','Fixture Guest','fixture@example.invalid','current_date+30',30,'Meeting space availability request','fixture-event'].map((v,i)=>i===7?v:q(v)).join(',')+"),("+
  [general,x.p,randomUUID(),'general','contact','Fixture Guest','general@example.invalid','null','null','General question for the hotel','fixture-general'].map((v,i)=>[7,8].includes(i)?v:q(v)).join(',')+")");
 const assign=(actor,person,version=1,id=event)=>user(actor,"select public.hotel_assign_event_enquiry("+[x.p,id,person,version].map(q).join(',')+")");
 await fail(assign(x.desk,eventsStaff),/42501/);
 await fail(assign(x.manager,inactive),/Events staff member unavailable/);
 await fail(assign(x.manager,foreignEvents),/Events staff member unavailable/);
 assert.equal(await assign(x.manager,eventsStaff),event);
 assert.equal(await assign(x.manager,eventsStaff,1),event,'retry of the same assignment is idempotent');
 await fail(assign(x.manager,secondEventsStaff,1),/40001/);
 await fail(assign(x.manager,eventsStaff,1,general),/Event enquiry unavailable/);
 assert.equal(await run("select assigned_to::text||':'||version from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(event)),eventsStaff+':2');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='event_enquiry.assigned' and entity_id="+q(event)),'1');
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await user(x.desk,"select count(*) from public.guest_enquiries where property_id="+q(x.p)+" and kind="+q('event')),'0');
 await run("update public.guest_enquiries set status='resolved' where property_id="+q(x.p)+" and id="+q(event));
 await fail(assign(x.manager,eventsStaff,2),/Event enquiry unavailable/);
 assert.equal(await user(x.other,"select count(*) from public.guest_enquiries where property_id="+q(x.p)), '0');
});
test('Concierge can receive and update only transport and concierge enquiries within its property',async()=>{
 const x=await seed(),concierge=randomUUID(),inactive=randomUUID(),foreignConcierge=randomUUID(),otherProperty=randomUUID(),transport=randomUUID(),conciergeRequest=randomUUID(),housekeeping=randomUUID();
 await run("insert into auth.users(id) values "+[concierge,inactive,foreignConcierge,otherProperty].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other concierge hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(concierge)+",'concierge',true),("+q(x.p)+","+q(inactive)+",'concierge',false),("+q(otherProperty)+","+q(foreignConcierge)+",'concierge',true); insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,detail,submission_fingerprint) values ("+q(transport)+","+q(x.p)+","+q(randomUUID())+",'service','transport','Fixture Guest','fixture@example.invalid','Airport transfer request','transport-fixture'),("+q(conciergeRequest)+","+q(x.p)+","+q(randomUUID())+",'service','concierge','Fixture Guest','fixture@example.invalid','Local dining recommendation','concierge-fixture'),("+q(housekeeping)+","+q(x.p)+","+q(randomUUID())+",'service','housekeeping','Fixture Guest','fixture@example.invalid','Please send extra towels','housekeeping-fixture')");
 const assign=(actor,person,version=1,id=transport)=>user(actor,"select public.hotel_assign_service_enquiry("+[x.p,id,person,version].map(q).join(',')+")");
 await fail(assign(x.desk,concierge),/42501/);
 await fail(assign(x.manager,inactive),/Concierge staff member unavailable/);
 await fail(assign(x.manager,foreignConcierge),/Concierge staff member unavailable/);
 await fail(assign(x.manager,concierge,1,housekeeping),/Service enquiry unavailable/);
 assert.equal(await assign(x.manager,concierge),transport);
 assert.equal(await assign(x.manager,concierge,2),transport);
 await fail(assign(x.manager,concierge,1),/40001/);
 assert.equal(await user(concierge,"select count(*) from public.guest_enquiries where property_id="+q(x.p)), '1');
 await fail(user(concierge,"select public.hotel_update_enquiry("+[x.p,conciergeRequest,'in_progress','',1].map(q).join(',')+")"),/42501/);
 await fail(user(concierge,"select public.hotel_update_enquiry("+[x.p,housekeeping,'in_progress','',1].map(q).join(',')+")"),/42501/);
 assert.equal(await user(concierge,"select public.hotel_update_enquiry("+[x.p,transport,'in_progress','Driver availability check started',2].map(q).join(',')+")"),transport);
 assert.equal(await assign(x.manager,concierge,3),transport);
 assert.equal(await user(concierge,"select public.hotel_update_enquiry("+[x.p,transport,'resolved','Availability follow-up completed',3].map(q).join(',')+")"),transport);
 await fail(assign(x.manager,concierge,4),/Service enquiry unavailable/);
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='service_enquiry.assigned' and entity_id="+q(transport)),'1');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await user(x.owner,"select public.hotel_invite_staff("+q(x.p)+",'concierge-fixture@example.invalid','concierge') is not null"),'t');
});
test('Facilities can receive and update only facility appointment requests without reserving a slot',async()=>{
 const x=await seed(),facilities=randomUUID(),inactive=randomUUID(),foreignFacilities=randomUUID(),restaurant=randomUUID(),otherProperty=randomUUID(),appointment=randomUUID(),transport=randomUUID();
 await run("insert into auth.users(id) values "+[facilities,inactive,foreignFacilities,restaurant,otherProperty].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other facilities hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(facilities)+",'facilities',true),("+q(x.p)+","+q(inactive)+",'facilities',false),("+q(otherProperty)+","+q(foreignFacilities)+",'facilities',true),("+q(x.p)+","+q(restaurant)+",'restaurant',true); insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,preferred_time,party_size,detail,submission_fingerprint) values ("+q(appointment)+","+q(x.p)+","+q(randomUUID())+",'service','facility_appointment','Fixture Guest','fixture@example.invalid',current_date+30,'15:00',4,'Poolside meeting room request','facility-fixture'),("+q(transport)+","+q(x.p)+","+q(randomUUID())+",'service','transport','Fixture Guest','fixture@example.invalid',null,null,null,'Airport transfer request','transport-fixture')");
 const assign=(actor,person,version=1,id=appointment)=>user(actor,"select public.hotel_assign_facility_enquiry("+[x.p,id,person,version].map(q).join(',')+")");
 await fail(assign(x.desk,facilities),/42501/);
 await fail(assign(x.manager,inactive),/Facilities staff member unavailable/);
 await fail(assign(x.manager,foreignFacilities),/Facilities staff member unavailable/);
 await fail(assign(x.manager,facilities,1,transport),/Facility appointment enquiry unavailable/);
 assert.equal(await assign(x.manager,facilities),appointment);
 assert.equal(await assign(x.manager,facilities,2),appointment);
 assert.equal(await user(facilities,"select count(*) from public.guest_enquiries where property_id="+q(x.p)), '1');
 await fail(user(facilities,"select public.hotel_update_enquiry("+[x.p,transport,'in_progress','',1].map(q).join(',')+")"),/42501/);
 await fail(user(restaurant,"select public.hotel_update_enquiry("+[x.p,appointment,'in_progress','',1].map(q).join(',')+")"),/42501/);
 assert.equal(await user(facilities,"select public.hotel_update_enquiry("+[x.p,appointment,'in_progress','Checking poolside room calendar',2].map(q).join(',')+")"),appointment);
 await fail(assign(x.manager,facilities,2),/40001/);
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='facility_enquiry.assigned' and entity_id="+q(appointment)),'1');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await user(x.owner,"select public.hotel_invite_staff("+q(x.p)+",'facilities-fixture@example.invalid','facilities') is not null"),'t');
});
test('Turnover requires an independent inspection; maintenance work returns safely to cleaning and inspection',async()=>{
 const x=await seed({rooms:2}),housekeeper=randomUUID(),facilities=randomUUID(),otherFacilities=randomUUID(),inactiveFacilities=randomUUID(),firstTask=randomUUID(),secondTask=randomUUID();
 await run("insert into auth.users(id) values "+[housekeeper,facilities,otherFacilities,inactiveFacilities].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(housekeeper)+",'housekeeping',true),("+q(x.p)+","+q(facilities)+",'facilities',true),("+q(x.p)+","+q(otherFacilities)+",'facilities',true),("+q(x.p)+","+q(inactiveFacilities)+",'facilities',false); insert into public.housekeeping_tasks(id,property_id,room_id,reservation_id) values ("+q(firstTask)+","+q(x.p)+","+q(x.r)+","+q(x.res)+")");
 await user(x.owner,"select public.set_hotel_room_condition("+[x.p,x.r,'dirty'].map(q).join(',')+")");
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,firstTask,'in_progress'].map(q).join(',')+")");
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,firstTask,'completed'].map(q).join(',')+")");
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(x.r)),'cleaning');
 assert.equal(await run("select inspection_status from public.housekeeping_tasks where property_id="+q(x.p)+" and id="+q(firstTask)),'pending');
 await fail(user(x.owner,"select public.set_hotel_room_condition("+[x.p,x.r,'ready'].map(q).join(',')+")"),/approved cleaning inspection/);
 const all={bathroom:true,linen:true,surfaces:true,amenities:true,safety:true};
 const inspect=(task,result,checklist,notes,version,actor=x.manager)=>user(actor,"select public.hotel_inspect_turnover("+[x.p,task,result].map(q).join(',')+","+q(JSON.stringify(checklist))+"::jsonb,"+q(notes)+","+q(version)+")");
 await fail(inspect(firstTask,'passed',{...all,safety:false},'',3,x.desk),/42501/);
 assert.ok(await inspect(firstTask,'passed',all,'',3));
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(x.r)),'ready');
 assert.equal(await run("select inspection_status from public.housekeeping_tasks where property_id="+q(x.p)+" and id="+q(firstTask)),'passed');

 const secondReservation=await user(x.owner,"select public.create_room_reservation("+[x.p,x.g,x.t].map(q).join(',')+",current_date+10,current_date+12,"+q(randomUUID())+")");
 const secondRoom=await run("select room_id from public.reservations where property_id="+q(x.p)+" and id="+q(secondReservation));
 await run("insert into public.housekeeping_tasks(id,property_id,room_id,reservation_id) values ("+[secondTask,x.p,secondRoom,secondReservation].map(q).join(',')+")");
 await user(x.owner,"select public.set_hotel_room_condition("+[x.p,secondRoom,'dirty'].map(q).join(',')+")");
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,secondTask,'in_progress'].map(q).join(',')+")");
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,secondTask,'completed'].map(q).join(',')+")");
 const issueChecklist={...all,bathroom:false};
 await inspect(secondTask,'maintenance',issueChecklist,'Broken shower fitting requires repair',3);
 const issue=await run("select id from public.room_maintenance_issues where property_id="+q(x.p)+" and task_id="+q(secondTask));
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(secondRoom)),'maintenance');
 await fail(user(x.owner,"select public.set_hotel_room_condition("+[x.p,secondRoom,'ready'].map(q).join(',')+")"),/approved cleaning inspection/);
 const assignment=async(actor,assignee,version)=>user(actor,"select public.hotel_assign_maintenance_issue("+[x.p,issue,assignee,version].map(q).join(',')+")");
 await fail(assignment(x.manager,inactiveFacilities,1),/Facilities staff member unavailable/);
 assert.equal(await assignment(x.manager,facilities,1),issue);
 assert.equal(await user(facilities,"select count(*) from public.room_maintenance_issues where property_id="+q(x.p)),'1');
 assert.equal(await user(otherFacilities,"select count(*) from public.room_maintenance_issues where property_id="+q(x.p)),'0');
 const update=(actor,status,note,version)=>user(actor,"select public.hotel_update_maintenance_issue("+[x.p,issue,status,note,version].map(q).join(',')+")");
 await fail(update(otherFacilities,'in_progress','',2),/42501/);
 assert.equal(await update(facilities,'in_progress','Repair started',2),issue);
 assert.equal(await update(facilities,'resolved','Shower fitting replaced and tested',3),issue);
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(secondRoom)),'dirty');
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,secondTask,'in_progress'].map(q).join(',')+")");
 await user(housekeeper,"select public.hotel_update_turnover("+[x.p,secondTask,'completed'].map(q).join(',')+")");
 await inspect(secondTask,'passed',all,'',7);
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(secondRoom)),'ready');
 assert.equal(await run("select status from public.room_maintenance_issues where property_id="+q(x.p)+" and id="+q(issue)),'resolved');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action in ('housekeeping.room_inspected','housekeeping.maintenance_escalated','maintenance.issue_updated')"),'6');
});
test('R02 request is durable, idempotent and cannot cancel or send a refund',async()=>{
 const x=await seed(),id=randomUUID();assert.equal(await request(x,{id}),id);assert.equal(await request(x,{id}),id);
 await fail(request(x,{id,reason:'Different guest instructions'}),/23505/);
 await fail(request(x),/23505/);
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await req(x,id,"status||':'||refund_estimate_minor||':'||financial_review_required"),'pending:120000:true');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id="+q(x.p)),'0');
});
test('R03 guest and cross-property users cannot read, request or decide; front desk cannot approve',async()=>{
 const x=await seed(),id=await request(x);
 await fail(request(x,{actor:x.other}),/42501/);await fail(decide(x,id,true,x.other),/42501/);await fail(decide(x,id,true,x.desk),/42501/);
 assert.equal(await user(x.other,"select count(*) from public.reservation_change_requests where property_id="+q(x.p)),'0');
 assert.equal(await user(x.desk,"select count(*) from public.reservation_change_requests where property_id="+q(x.p)),'1');
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await run("select has_table_privilege('authenticated','public.reservation_change_requests','UPDATE')"),'f');
 assert.equal(await run("select has_function_privilege('anon','public.hotel_decide_reservation_change(uuid,uuid,boolean,text)','EXECUTE')"),'f');
});
test('R04 legacy cancellation RPCs and premature no-show cannot bypass approval',async()=>{
 const x=await seed();
 await fail(user(x.desk,"select public.hotel_close_reservation("+q(x.p)+","+q(x.res)+",'cancelled','Caller tries direct closure')"),/42501/);
 await fail(user(x.owner,"select public.change_reservation_status("+q(x.p)+","+q(x.res)+",'cancelled')"),/42501/);
 await fail(user(x.desk,"select public.change_reservation_status("+q(x.p)+","+q(x.res)+",'no_show')"),/42501/);
 await fail(request(x,{kind:'no_show'}),/22023/);
 assert.equal(await row(x,'status'),'confirmed');
});
test('R05 approval atomically cancels and retains original folio; duplicate decision has one effect',async()=>{
 const x=await seed(),id=await request(x);
 assert.equal(await decide(x,id),'executed');assert.equal(await decide(x,id),'executed');
 await fail(decide(x,id,false),/23505/);
 assert.equal(await row(x,'status'),'cancelled');
 assert.equal(await req(x,id,"status||':'||decision||':'||financial_review_required"),'executed:approve:true');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='reservation.change_decided'"),'1');
 assert.equal(await run("select count(*) from public.folio_entries where property_id="+q(x.p)+" and kind='room_charge'"),'1');
 assert.equal(await run("select count(*) from public.folio_entries where property_id="+q(x.p)+" and kind='refund'"),'0');
});
test('R06 decline and expiration preserve the original stay',async()=>{
 const a=await seed(),id=await request(a);assert.equal(await decide(a,id,false),'declined');assert.equal(await row(a,'status'),'confirmed');
 const b=await seed(),expired=await request(b);
 await run("update public.reservation_change_requests set created_at=now()-interval '3 minutes',expires_at=now()-interval '1 minute' where id="+q(expired));
 assert.equal(await decide(b,expired),'expired');assert.equal(await row(b,'status'),'confirmed');
});
test('R07 legacy booking without policy never receives a retroactively published policy',async()=>{
 const x=await seed({policy:false});await publish(x);await fail(request(x),/No original policy snapshot/);assert.equal(await row(x,'status'),'confirmed');
});
test('R08 equal-price reschedule moves the same reservation and folio atomically',async()=>{
 const x=await seed();
 const original=await row(x,"status||':'||check_in::text||':'||check_out::text||':'||room_id");
 const reference=await verifiedSession(x),id=randomUUID();
 const requested=await run('set role service_role; select public.hotel_request_guest_reservation_change('+
  [x.p,reference,id,'reschedule',note].map(q).join(',')+',current_date+15,current_date+17,150000)');
 assert.equal(requested,id);
 assert.equal(await req(x,id,'status'),'pending');
 assert.equal(await row(x,"status||':'||check_in::text||':'||check_out::text||':'||room_id"),original);
 assert.equal(await decide(x,id),'executed');
 assert.equal(await row(x,"check_in::text||':'||check_out::text"),await run("select (current_date+15)::text||':'||(current_date+17)::text"));
 assert.equal(await row(x,"status||':'||total_minor"),'confirmed:150000');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await run("select count(*) from public.folios where reservation_id="+q(x.res)),'1');
});
test('R09 stale price, new price difference, unavailable replacement preserve original',async()=>{
 for(const kind of ['stale','difference','unavailable']){
  const x=await seed(),before=await row(x,"check_in::text||':'||check_out::text||':'||room_id::text");
  const id=await request(x,{kind:'reschedule',start:'current_date+15',end:kind==='difference'?'current_date+18':'current_date+17'});
  if(kind==='stale')await run("update public.room_types set nightly_rate_minor=80000 where id="+q(x.t));
  if(kind==='unavailable')await user(x.desk,"select public.create_room_reservation("+[x.p,x.g,x.t].map(q).join(',')+",current_date+15,current_date+17,"+q(randomUUID())+")");
  assert.equal(await decide(x,id),'review_required',kind);
  assert.equal(await row(x,"check_in::text||':'||check_out::text||':'||room_id::text"),before,kind);
  assert.equal(await row(x,'status'),'confirmed');
 }
});
test('R10 competing approve and decline decisions admit one winner; no duplicate financial effects',async()=>{
 const x=await seed(),id=await request(x);
 const outcomes=await Promise.allSettled(Array.from({length:16},(_,i)=>decide(x,id,i%2===0)));
 assert.ok(outcomes.some(x=>x.status==='fulfilled'));for(const e of outcomes.filter(x=>x.status==='rejected'))assert.match(String(e.reason.stderr||e.reason),/23505/);
 const state=await req(x,id,'status');
 assert.ok(['executed','declined'].includes(state));
 assert.equal(await row(x,'status'),state==='executed'?'cancelled':'confirmed');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='reservation.change_decided'"),'1');
});
test('R11 16 simultaneous different requests cannot create two active approval requests',async()=>{
 const x=await seed();const results=await Promise.allSettled(Array.from({length:16},()=>request(x)));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 for(const e of results.filter(x=>x.status==='rejected'))assert.match(String(e.reason.stderr||e.reason),/23505/);
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await run("select count(*) from public.reservation_change_requests where property_id="+q(x.p)+" and status='pending'"),'1');
});
test('R12 policy and request boundary validation rejects malformed state without mutation',async()=>{
 const x=await seed();
 for(const options of [{kind:'reschedule',start:'current_date+15',end:'current_date+15'},{kind:'reschedule',start:'current_date+15',end:'current_date+46'},{kind:'cancel',start:'current_date+15'},{reason:'short'},{kind:'wrong'}])await fail(request(x,options),/22023/);
 assert.equal(await run("select count(*) from public.reservation_change_requests where property_id="+q(x.p)),'0');
 assert.equal(await row(x,'status'),'confirmed');
});
test('R13 original snapshot deadline stays authoritative after policy revision',async()=>{
 const x=await seed();assert.equal(await publish(x,1,x.owner,525600,1000),'2');
 const id=await request(x);assert.equal(await req(x,id,"policy_version||':'||refund_estimate_minor"),'1:120000');
 const second=await user(x.desk,"select public.create_room_reservation("+[x.p,x.g,x.t].map(q).join(',')+",current_date+20,current_date+22,"+q(randomUUID())+")");
 await fail(request({...x,res:second}),/Outside the original reservation change window/);
});

async function verifiedSession(x){
 const reference='hotel-'+randomUUID();
 await run("insert into public.hotel_checkout_sessions(reference,property_id,reservation_id,amount_minor,currency,status) values ("+q(reference)+","+q(x.p)+","+q(x.res)+",150000,'NGN','verified')");
 return reference;
}
test('Verified arrival and departure requests require front desk approval and hand the room off to housekeeping',async()=>{
 const x=await seed({daysUntilArrival:0});
 const reference=await verifiedSession(x);
 const handoff=(id,category)=>run("set role service_role; select public.hotel_request_stay_handoff("+[x.p,reference,id,category].map(q).join(',')+")");
 const approval=(id,actor=x.desk)=>user(actor,"select public.hotel_decide_stay_handoff("+[x.p,id].map(q).join(',')+",true)");
 const arrival=randomUUID(),departure=randomUUID();
 await fail(handoff(departure,'departure_handoff'),/22023/);
 assert.equal(await handoff(arrival,'arrival_handoff'),arrival);
 assert.equal(await handoff(randomUUID(),'arrival_handoff'),arrival);
 await fail(approval(arrival,x.other),/42501/);
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await approval(arrival),'resolved');
 assert.equal(await row(x,'status'),'checked_in');
 assert.equal(await handoff(departure,'departure_handoff'),departure);
 assert.equal(await row(x,'status'),'checked_in');
 assert.equal(await approval(departure),'resolved');
 assert.equal(await approval(departure),'resolved');
 assert.equal(await row(x,'status'),'checked_out');
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(x.r)),'dirty');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='reservation.handoff_decided'"),'2');
});
const redeem=(x,ref)=>run("set role service_role; insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values ("+q(ref)+","+q(x.p)+","+q(x.desk)+") returning reference");
test('R19 redeemed reservation requires manual cancellation review',async()=>{
 const x=await seed(),ref=await verifiedSession(x),id=await request(x);
 assert.equal(await redeem(x,ref),ref);
 assert.equal(await decide(x,id),'review_required');assert.equal(await row(x,'status'),'confirmed');
});
test('R20 cancelled reservation cannot be redeemed despite verified checkout',async()=>{
 const x=await seed(),ref=await verifiedSession(x),id=await request(x);
 assert.equal(await decide(x,id),'executed');
 await fail(redeem(x,ref),/Reservation no longer authorizes/);
 assert.equal(await row(x,'status'),'cancelled');
});
test('R21 concurrent cancellation and redemption cannot both succeed',async()=>{
 for(let i=0;i<4;i++){
 const x=await seed(),ref=await verifiedSession(x),id=await request(x);
 const [decisionResult,redemption]=await Promise.allSettled([decide(x,id),redeem(x,ref)]);
 assert.equal(decisionResult.status,'fulfilled');
 const status=await row(x,'status');
 if(status==='cancelled'){assert.equal(decisionResult.value,'executed');assert.equal(redemption.status,'rejected');}
 else{assert.equal(status,'confirmed');assert.equal(decisionResult.value,'review_required');assert.equal(redemption.status,'fulfilled');}
 }
});

test('Owner staff administration identifies members, audits role/access changes, and cannot cross property or edit ownership',async()=>{
 const x=await seed(),foreignProperty=randomUUID(),foreignStaff=randomUUID();
 await run("update auth.users set email=case id when "+q(x.owner)+" then 'owner@example.invalid' when "+q(x.manager)+" then 'manager@example.invalid' when "+q(x.desk)+" then 'desk@example.invalid' else email end where id in ("+[x.owner,x.manager,x.desk].map(q).join(',')+"); insert into public.properties(id,name) values ("+q(foreignProperty)+",'Other staff property'); insert into auth.users(id,email) values ("+q(foreignStaff)+",'foreign@example.invalid'); insert into public.staff_memberships(property_id,user_id,role) values ("+q(foreignProperty)+","+q(foreignStaff)+",'inventory')");
 const listing=await user(x.owner,"select user_id::text||'|'||email||'|'||role||'|'||active from public.hotel_list_staff_access("+q(x.p)+")");
 assert.match(listing,new RegExp(x.owner+'\\|owner@example\\.invalid\\|owner\\|true'));
 assert.match(listing,new RegExp(x.desk+'\\|desk@example\\.invalid\\|front_desk\\|true'));
 await fail(user(x.manager,"select * from public.hotel_list_staff_access("+q(x.p)+")"),/42501/);
 await fail(user(x.desk,"select * from public.hotel_list_staff_access("+q(x.p)+")"),/42501/);
 await fail(user(x.manager,"select public.hotel_update_staff_access("+[x.p,x.desk,'front_desk',true,'facilities',false].map(q).join(',')+")"),/42501/);
 await fail(user(x.owner,"select public.hotel_update_staff_access("+[x.p,foreignStaff,'inventory',true,'concierge',false].map(q).join(',')+")"),/22023/);
 await fail(user(x.owner,"select public.hotel_update_staff_access("+[x.p,x.owner,'manager',true,'manager',false].map(q).join(',')+")"),/42501/);
 assert.equal(await run("select has_table_privilege('authenticated','public.staff_memberships','UPDATE')"),'f');

 const update="select public.hotel_update_staff_access("+[x.p,x.desk,'front_desk',true,'facilities',false].map(q).join(',')+")";
 assert.match(await user(x.owner,update),/\"changed\": true/);
 assert.equal(await run("select role||':'||active from public.staff_memberships where property_id="+q(x.p)+" and user_id="+q(x.desk)),'facilities:false');
 assert.equal(await user(x.desk,"select public.has_staff_role("+q(x.p)+",array['facilities'])"),'f');
 await fail(user(x.owner,update),/40001/);
 const noOp="select public.hotel_update_staff_access("+[x.p,x.desk,'facilities',false,'facilities',false].map(q).join(',')+")";
 assert.match(await user(x.owner,noOp),/\"changed\": false/);
 const reactivate="select public.hotel_update_staff_access("+[x.p,x.desk,'facilities',false,'concierge',true].map(q).join(',')+")";
 assert.match(await user(x.owner,reactivate),/\"changed\": true/);
 assert.equal(await run("select role||':'||active from public.staff_memberships where property_id="+q(x.p)+" and user_id="+q(x.desk)),'concierge:true');
 assert.equal(await user(x.desk,"select public.has_staff_role("+q(x.p)+",array['concierge'])"),'t');
 assert.equal(await run("select action||':'||count(*) from public.audit_events where property_id="+q(x.p)+" and action='staff.access_updated' group by action"),'staff.access_updated:2');
});

test('Owner can withdraw a pending invitation and a withdrawn email cannot claim hotel access',async()=>{
 const x=await seed(),invitee=randomUUID(),foreignOwner=randomUUID(),foreignProperty=randomUUID();
 await run("insert into auth.users(id,email,email_confirmed_at) values ("+q(invitee)+",'invitee@example.invalid',now()),("+q(foreignOwner)+",'foreign-owner@example.invalid',now()); insert into public.properties(id,name) values ("+q(foreignProperty)+",'Foreign invite property'); insert into public.staff_memberships(property_id,user_id,role) values ("+q(foreignProperty)+","+q(foreignOwner)+",'owner')");
 await user(x.owner,"select public.hotel_invite_staff("+[x.p,'invitee@example.invalid','concierge'].map(q).join(',')+")");
 await user(foreignOwner,"select public.hotel_invite_staff("+[foreignProperty,'foreign-invitee@example.invalid','inventory'].map(q).join(',')+")");
 const foreignInvite=await run("select id from hotel_private.staff_invites where property_id="+q(foreignProperty));
 const listed=await user(x.owner,"select id::text||'|'||email||'|'||role||'|'||expired from public.hotel_list_staff_invites("+q(x.p)+")");
 const actualId=listed.split('|')[0];assert.match(listed,/invitee@example\.invalid\|concierge\|false/);
 await fail(user(x.manager,"select * from public.hotel_list_staff_invites("+q(x.p)+")"),/42501/);
 await fail(user(x.owner,"select public.hotel_revoke_staff_invite("+[x.p,foreignInvite].map(q).join(',')+")"),/Staff invitation not found/);
 assert.equal(await user(x.owner,"select public.hotel_revoke_staff_invite("+[x.p,actualId].map(q).join(',')+")"),'t');
 assert.equal(await user(invitee,"select public.hotel_claim_staff_invite("+q(x.p)+")"),'f');
 assert.equal(await run("select count(*) from public.staff_memberships where property_id="+q(x.p)+" and user_id="+q(invitee)),'0');
 assert.equal(await user(x.owner,"select count(*) from public.hotel_list_staff_invites("+q(x.p)+")"),'0');
 assert.equal(await user(x.owner,"select public.hotel_revoke_staff_invite("+[x.p,actualId].map(q).join(',')+")"),'f');
 await user(x.owner,"select public.hotel_invite_staff("+[x.p,'invitee@example.invalid','facilities'].map(q).join(',')+")");
 assert.equal(await user(invitee,"select public.hotel_claim_staff_invite("+q(x.p)+")"),'t');
 assert.equal(await run("select role from public.staff_memberships where property_id="+q(x.p)+" and user_id="+q(invitee)),'facilities');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='staff.invitation_revoked'"),'1');
 assert.equal(await run("select has_function_privilege('anon','public.hotel_revoke_staff_invite(uuid,uuid)','EXECUTE')"),'f');
});

test('Guest reschedule quote is server-priced, exact guest consent is required, and hotel approval still preserves the original on price change',async()=>{
 const x=await seed(),reference=await verifiedSession(x),requestId=randomUUID();
 await fail(run("set role service_role; select public.hotel_quote_guest_reschedule("+
  [randomUUID(),reference].map(q).join(',')+",current_date+15,current_date+18)"),/42501/);
 const quote=await run("set role service_role; select public.hotel_quote_guest_reschedule("+
  [x.p,reference].map(q).join(',')+",current_date+15,current_date+18)");
 const parsed=JSON.parse(quote);
 assert.deepEqual(parsed,{currency:'NGN',originalTotalMinor:150000,replacementTotalMinor:225000,differenceMinor:75000,nightlyRateMinor:75000,nights:3});
 const rpc=(consent)=>run("set role service_role; select public.hotel_request_guest_reservation_change("+
  [x.p,reference,requestId,'reschedule',note].map(q).join(',')+",current_date+15,current_date+18,"+(consent===null?'null':consent)+")");
 await fail(rpc(null),/22023/);
 await fail(rpc(225001),/40001/);
 assert.equal(await run("select count(*) from public.reservation_change_requests where property_id="+q(x.p)+" and id="+q(requestId)),'0','failed price consent rolls back request creation');
 assert.equal(await rpc(225000),requestId);
 assert.equal(await req(x,requestId,"status||':'||guest_consented_replacement_total_minor||':'||(guest_price_consented_at is not null)"),'pending:225000:true');
 assert.equal(await decide(x,requestId),'review_required','price change still needs separate hotel/financial review');
 const original=`'confirmed:'||(current_date+10)::text||':'||(current_date+12)::text||':150000'`;
 assert.equal(await row(x,"status||':'||check_in::text||':'||check_out::text||':'||total_minor"),await run('select '+original),'hotel review leaves original reservation unchanged');
 assert.equal(await run("select to_regprocedure('public.hotel_request_guest_reservation_change(uuid,text,uuid,text,text,date,date)') is null"),'t','the old no-consent RPC signature is removed');
 assert.equal(await run("select has_function_privilege('anon','public.hotel_quote_guest_reschedule(uuid,text,date,date)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('authenticated','public.hotel_quote_guest_reschedule(uuid,text,date,date)','EXECUTE')"),'f');
});

test('Legacy guest date changes without stored price consent cannot be applied by later approval',async()=>{
 const x=await seed(),reference=await verifiedSession(x),requestId=randomUUID();
 const request=await run("set role service_role; select public.hotel_request_guest_reservation_change("+
  [x.p,reference,requestId,'reschedule',note].map(q).join(',')+",current_date+15,current_date+17,150000)");
 assert.equal(request,requestId);
 await run("update public.reservation_change_requests set guest_consented_replacement_total_minor=null,guest_price_consented_at=null where property_id="+q(x.p)+" and id="+q(requestId));
 assert.equal(await decide(x,requestId),'review_required');
 assert.equal(await row(x,"status||':'||total_minor"),'confirmed:150000');
 assert.equal(await req(x,requestId,'outcome_reason'),'Guest price consent is missing or does not match the quoted amount');
});

// Independent regression for the legacy attendance guard; actual SQL assertions.
test('R22 legacy receipt format, room staff authorization and food handoff remain enforced',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/legacy-receipt-guards.sql',import.meta.url),'utf8'));
});

test('R23 property profile publication, role boundaries and draft version conflicts',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/public-property-profile.sql',import.meta.url),'utf8'));
});
test('R24 property-local availability, quoted allocation and staff reservation dates',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/property-booking-dates.sql',import.meta.url),'utf8'));
});
test('R25 verified-stay reviews require consent and moderation and honor withdrawal',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/verified-guest-reviews.sql',import.meta.url),'utf8'));
});
test('R26 owner enquiry recovery keys prevent duplicates without changing original leads',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/owner-lead-recovery.sql',import.meta.url),'utf8'));
});

test('R27 room and menu image metadata uses canonical paths and property-scoped staff authorization',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 await run(readFileSync(new URL('./sql/catalog-media-authorization.sql',import.meta.url),'utf8'));
});
