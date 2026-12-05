import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('Disposable CI PostgreSQL required');
const run=async sql=>{
 const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql],{timeout:30000,maxBuffer:1024*1024});return stdout.trim();
};
const user=(actor,sql)=>run("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false); "+sql).then(s=>s.split('\n').slice(1).join('\n'));
const fail=(promise,pattern)=>assert.rejects(promise,e=>pattern.test(String(e.stderr||e)));
const note='Guest requested a change in writing',decision='Reviewed original reservation terms';
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
async function seed({policy=true,rooms=1}={}){
 const p=randomUUID(),owner=randomUUID(),manager=randomUUID(),desk=randomUUID(),other=randomUUID(),g=randomUUID(),t=randomUUID(),r=randomUUID();
 await run("insert into public.properties(id,name) values ("+q(p)+",'Approval CI hotel'); insert into auth.users(id) values "+[owner,manager,desk,other].map(x=>"("+q(x)+")").join(",")+"; insert into public.staff_memberships(property_id,user_id,role) values ("+q(p)+","+q(owner)+",'owner'),("+q(p)+","+q(manager)+",'manager'),("+q(p)+","+q(desk)+",'front_desk'); insert into public.property_features(property_id,feature) values ("+q(p)+",'reservations'); insert into public.guests(id,property_id,full_name) values ("+q(g)+","+q(p)+",'Fixture guest'); insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ("+q(t)+","+q(p)+",'Fixture rooms',2,75000); insert into public.rooms(id,property_id,room_type_id,room_number) values ("+q(r)+","+q(p)+","+q(t)+",'101'); "+Array.from({length:rooms-1},(_,i)=>"insert into public.rooms(property_id,room_type_id,room_number) values ("+q(p)+","+q(t)+","+q(102+i)+");").join(' '));
 const x={p,owner,manager,desk,other,g,t,r};
 if(policy)assert.equal(await publish(x),'1');
 const res=await user(desk,"select public.create_room_reservation("+[p,g,t].map(q).join(',')+",current_date+10,current_date+12,"+q(randomUUID())+");");
 return {...x,res};
}
const publish=(x,version=0,actor=x.owner,cutoff=0,refund=8000)=>user(actor,"select public.hotel_publish_reservation_policy("+q(x.p)+","+version+",'14:00',"+cutoff+",0,120,"+refund+");");
const request=(x,{id=randomUUID(),actor=x.desk,kind='cancel',reason=note,start="null",end="null"}={})=>user(actor,"select public.hotel_request_reservation_change("+[x.p,x.res,id,kind,reason].map(q).join(',')+","+start+","+end+");");
const decide=(x,id,approve=true,actor=x.manager,n=decision)=>user(actor,"select public.hotel_decide_reservation_change("+q(x.p)+","+q(id)+","+approve+","+q(n)+");");
const row=(x,fields)=>run("select "+fields+" from public.reservations where property_id="+q(x.p)+" and id="+q(x.res));
const req=(x,id,fields)=>run("select "+fields+" from public.reservation_change_requests where property_id="+q(x.p)+" and id="+q(id));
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
 const x=await seed(),housekeeper=randomUUID(),inactive=randomUUID(),foreignHousekeeper=randomUUID(),otherProperty=randomUUID(),task=randomUUID();
 await run("insert into auth.users(id) values "+[housekeeper,inactive,foreignHousekeeper,otherProperty].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(housekeeper)+",'housekeeping',true),("+q(x.p)+","+q(inactive)+",'housekeeping',false),("+q(otherProperty)+","+q(foreignHousekeeper)+",'housekeeping',true); insert into public.property_features(property_id,feature) values ("+q(x.p)+",'housekeeping'); insert into public.housekeeping_tasks(id,property_id,room_id,reservation_id) values ("+q(task)+","+q(x.p)+","+q(x.r)+","+q(x.res)+")");
 await fail(user(x.desk,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+q(housekeeper)+")"),/42501/);
 await fail(user(x.manager,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+q(inactive)+")"),/Housekeeping staff member unavailable/);
 await fail(user(x.manager,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+q(foreignHousekeeper)+")"),/Housekeeping staff member unavailable/);
 assert.equal(await user(x.owner,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+","+q(housekeeper)+")"),task);
 assert.equal(await run("select assignee_id from public.housekeeping_tasks where property_id="+q(x.p)+" and id="+q(task)),housekeeper);
 assert.equal(await run("select condition from public.rooms where property_id="+q(x.p)+" and id="+q(x.r)), 'ready');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='housekeeping.turnover_assigned' and entity_id="+q(task)), '1');
 await run("update public.housekeeping_tasks set status='in_progress' where property_id="+q(x.p)+" and id="+q(task));
 await fail(user(x.manager,"select public.hotel_assign_turnover("+q(x.p)+","+q(task)+",null)"),/Turnover unavailable for assignment/);
 assert.equal(await run("select has_table_privilege('authenticated','public.housekeeping_tasks','UPDATE')"),'f');
});
test('Event enquiries can be routed to an active same-property front desk member without confirming an event',async()=>{
 const x=await seed(),inactive=randomUUID(),foreignDesk=randomUUID(),otherProperty=randomUUID(),event=randomUUID(),general=randomUUID(),requestKey=randomUUID();
 await run("insert into auth.users(id) values ("+q(inactive)+"),("+q(foreignDesk)+"),("+q(otherProperty)+"); insert into public.properties(id,name) values ("+q(otherProperty)+",'Other hotel'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(inactive)+",'front_desk',false),("+q(otherProperty)+","+q(foreignDesk)+",'front_desk',true); insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,party_size,detail,submission_fingerprint) values ("+q(event)+","+q(x.p)+","+q(requestKey)+",'event','meeting','Fixture Guest','fixture@example.invalid',current_date+30,30,'Meeting space availability request','fixture-event'),("+q(general)+","+q(x.p)+","+q(randomUUID())+",'general','contact','Fixture Guest','fixture@example.invalid',null,null,'General question for the hotel','fixture-general')");
 const assign=(actor,person,version=1,id=event)=>user(actor,"select public.hotel_assign_event_enquiry("+[x.p,id,person,version].map(q).join(',')+")");
 await fail(assign(x.desk,x.desk),/42501/);
 await fail(assign(x.manager,inactive),/Front desk staff member unavailable/);
 await fail(assign(x.manager,foreignDesk),/Front desk staff member unavailable/);
 assert.equal(await assign(x.manager,x.desk),event);
 assert.equal(await assign(x.manager,x.desk,2),event);
 await fail(assign(x.manager,x.desk,1),/40001/);
 await fail(assign(x.manager,x.desk,1,general),/Event enquiry unavailable/);
 assert.equal(await run("select assigned_to::text||':'||version from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(event)),x.desk+':2');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='event_enquiry.assigned' and entity_id="+q(event)),'1');
 assert.equal(await row(x,'status'),'confirmed');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 await run("update public.guest_enquiries set status='resolved' where property_id="+q(x.p)+" and id="+q(event));
 await fail(assign(x.manager,x.desk,2),/Event enquiry unavailable/);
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
test('Facilities can receive only assigned facility appointment requests; generic updates cannot bypass fulfillment',async()=>{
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
 await fail(user(facilities,"select public.hotel_update_enquiry("+[x.p,appointment,'in_progress','Checking poolside room calendar',2].map(q).join(',')+")"),/42501/);
 assert.equal(await run("select version from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment)),'2');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='facility_enquiry.assigned' and entity_id="+q(appointment)),'1');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await user(x.owner,"select public.hotel_invite_staff("+q(x.p)+",'facilities-fixture@example.invalid','facilities') is not null"),'t');
});
test('Facility appointment review is manual, idempotent, isolated and never reserves an unconfirmed time',async()=>{
 const x=await seed(),facilities=randomUUID(),foreignFacilities=randomUUID(),restaurant=randomUUID(),otherProperty=randomUUID(),appointment=randomUUID();
 await run("insert into auth.users(id) values "+[facilities,foreignFacilities,restaurant,otherProperty].map(q).map(id=>"("+id+")").join(',')+
  "; insert into public.properties(id,name) values ("+q(otherProperty)+",'Other facilities property'); insert into public.staff_memberships(property_id,user_id,role,active) values ("+q(x.p)+","+q(facilities)+",'facilities',true),("+q(otherProperty)+","+q(foreignFacilities)+",'facilities',true),("+q(x.p)+","+q(restaurant)+",'restaurant',true); insert into public.guest_enquiries(id,property_id,request_key,kind,topic,guest_name,guest_email,preferred_date,preferred_time,party_size,detail,submission_fingerprint) values ("+q(appointment)+","+q(x.p)+","+q(randomUUID())+",'service','facility_appointment','Fixture Guest','fixture@example.invalid',current_date+30,'15:00',2,'Synthetic facility appointment request','facility-fulfillment-fixture')");
 const assign=await user(x.manager,"select public.hotel_assign_facility_enquiry("+[x.p,appointment,facilities,1].map(q).join(',')+")");assert.equal(assign,appointment);
 const command=(actor,action,version,key,date=null,time=null,capacity=false,note='Synthetic manual facilities review',property=x.p,id=appointment)=>user(actor,
  "select public.hotel_fulfill_facility_appointment("+[property,id,action,note,version,key].map(q).join(',')+","+(date===null?'null':q(date)+'::date')+","+(time===null?'null':q(time)+'::time')+","+capacity+")");
 const k1=randomUUID(),k2=randomUUID(),k3=randomUUID(),k4=randomUUID();
 await fail(command(restaurant,'start_review',2,k1),/42501/);
 await fail(command(foreignFacilities,'start_review',2,k1),/42501/);
 await fail(command(x.other,'start_review',2,k1),/42501/);
 await fail(command(facilities,'start_review',1,k1),/40001/);
 await fail(user(facilities,"select public.hotel_update_enquiry("+[x.p,appointment,'resolved','Attempt to bypass fulfillment',2].map(q).join(',')+")"),/42501/);
 assert.equal(await command(facilities,'start_review',2,k1),appointment);
 assert.equal(await command(facilities,'start_review',2,k1),appointment);
 assert.equal(await run("select facility_appointment_state||':'||version from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment)),'checking:3');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='facility_appointment.start_review' and entity_id="+q(appointment)),'1');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 await fail(command(facilities,'propose',3,k2,'2030-06-01','15:00',false),/Review availability/);
 const propose=(date,time,key)=>command(facilities,'propose',3,key,date,time,true);
 const competing=await Promise.allSettled([propose('2030-06-01','15:00',k2),propose('2030-06-01','16:00',k3)]);
 assert.equal(competing.filter(result=>result.status==='fulfilled').length,1);
 assert.equal(competing.filter(result=>result.status==='rejected').length,1);
 const proposed=await run("select facility_proposed_date::text||'|'||facility_proposed_time::text from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment));
 const [proposedDate,proposedTime]=proposed.split('|');
 const winningKey=proposedTime==='15:00:00'?k2:k3;
 assert.equal(await command(facilities,'propose',3,winningKey,proposedDate,proposedTime.slice(0,5),true),appointment);
 assert.equal(await run("select facility_appointment_state||':'||coalesce(facility_confirmed_date::text,'none') from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment)),'proposed:none');
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 await fail(command(facilities,'confirm',4,k4,proposedDate,proposedTime.slice(0,5),false),/Confirm only the proposed time/);
 await fail(command(facilities,'propose',3,winningKey,proposedDate,'17:00',true),/already used/);
 assert.equal(await command(facilities,'confirm',4,k4,proposedDate,proposedTime.slice(0,5),true),appointment);
 assert.equal(await run("select facility_appointment_state||':'||facility_confirmed_date::text||':'||facility_confirmed_time::text from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment)),'confirmed:'+proposedDate+':'+proposedTime);
 assert.equal(await run("select count(*) from public.reservations where property_id="+q(x.p)),'1');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action='facility_appointment.confirm' and entity_id="+q(appointment)),'1');
 assert.equal(await command(facilities,'complete',5,randomUUID()),appointment);
 assert.equal(await run("select facility_appointment_state||':'||status||':'||version from public.guest_enquiries where property_id="+q(x.p)+" and id="+q(appointment)),'completed:resolved:6');
 assert.equal(await run("select count(*) from public.audit_events where property_id="+q(x.p)+" and action like 'facility_appointment.%' and entity_id="+q(appointment)),'4');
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
 const x=await seed(),id=await request(x,{kind:'reschedule',start:'current_date+15',end:'current_date+17'});
 const original=await row(x,'check_in::text');
 assert.equal(await decide(x,id),'executed');
 assert.notEqual(await row(x,'check_in::text'),original);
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
