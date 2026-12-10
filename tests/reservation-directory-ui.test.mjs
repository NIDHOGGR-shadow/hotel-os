import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Run the original frontend helpers against controlled API envelopes. These are
// component/contract tests, not authenticated browser or database acceptance.
const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../manage.html',import.meta.url),'utf8');
const property='00000000-0000-4000-8000-000000000001';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const scope={property};
const guest={property_id:property,id:id(2),full_name:'Fixture Guest'};
const room={property_id:property,id:id(3),room_number:'101',condition:'ready',active:true};
const type={property_id:property,id:id(4),name:'Standard'};
const stay={property_id:property,id:id(5),room_id:room.id,room_type_id:type.id,guest_id:guest.id,check_in:'2027-03-10',check_out:'2027-03-11',status:'confirmed'};
const envelope=data=>({data});
function helpers(){
 function node(tag,text='',cls=''){
  return {tag,textContent:text??'',className:cls,children:[],append(...nodes){this.children.push(...nodes)},get childElementCount(){return this.children.length},addEventListener(){},setAttribute(){}};
 }
 const context=vm.createContext({node,window:{},staffScope:()=>({...scope,role:'front_desk',epoch:1}),reservationActionLocks:new Map(),loadStaffWorkspace:()=>{}});
 const code=source.slice(source.indexOf('const careUUID='),source.indexOf('function reconcileCareLocks('))+'\n'+source.slice(source.indexOf('const RESERVATION_STATES='),source.indexOf('function clearSettledReservationLocks('))+'\n'+source.slice(source.indexOf('const reservationGuestName='),source.indexOf('function renderReservations('));
 vm.runInContext(code+'\nglobalThis.directory={reservationGuestName,reservationLookupRows,reservationReadNotice,frontDeskReservationCard};',context);
 return context.directory;
}
const allText=element=>[element.textContent,...element.children.map(allText)].join(' ');
test('reservation directory reads the actual full_name field, not an invented name alias',()=>{
 const h=helpers();assert.equal(h.reservationGuestName(guest),'Fixture Guest');assert.equal(h.reservationGuestName({name:'Wrong field'}),'');
 assert.equal(h.reservationLookupRows(envelope([guest]),scope,'guests')[0],guest);
 assert.equal(h.reservationLookupRows(envelope([{...guest,full_name:null}]),scope,'guests'),null);
});
test('reservation directory distinguishes failed, malformed, duplicate and cross-property reads from a valid empty result',()=>{
 const h=helpers();
 for(const data of [null,envelope(null),envelope({}),envelope([stay,stay]),envelope([{...stay,property_id:id(9)}]),envelope([{...stay,status:'invalid'}]),envelope([{...stay,room_id:null}])])assert.equal(h.reservationLookupRows(data,scope,'reservations'),null);
 assert.equal(h.reservationLookupRows(envelope([]),scope,'reservations').length,0);
 assert.equal(h.reservationLookupRows(envelope([stay]),scope,'reservations')[0],stay);
 assert.equal(h.reservationLookupRows(envelope([{...stay,status:'inquiry',room_id:null}]),scope,'reservations').length,1);
});
test('front-desk card exposes the exact room and guest, withholding check-in/out if the physical room is missing',()=>{
 const h=helpers(),types=new Map([[type.id,type.name]]),people=new Map([[guest.id,guest]]);
 const good=h.frontDeskReservationCard(stay,new Map([[room.id,room.room_number]]),types,people);
 assert.match(allText(good),/Room 101/);assert.match(allText(good),/Fixture Guest/);assert.match(allText(good),/Check in/);
 const unavailable=h.frontDeskReservationCard(stay,new Map(),types,new Map());
 assert.match(allText(unavailable),/Guest name unavailable/);assert.match(allText(unavailable),/Physical room unavailable/);assert.doesNotMatch(allText(unavailable),/Check in/);
});
test('unpaid checkout holds stay visible without check-in or checkout actions',()=>{
 const h=helpers(),pending={...stay,id:id(6),status:'payment_pending'};
 assert.equal(h.reservationLookupRows(envelope([stay,pending]),scope,'reservations')[1],pending);
 const card=h.frontDeskReservationCard(pending,new Map([[room.id,room.room_number]]),new Map([[type.id,type.name]]),new Map());
 assert.match(allText(card),/Awaiting payment/);
 assert.doesNotMatch(allText(card),/Check in|Check out/);
 for(const filter of ['reservationStatusFilter','staffReservationStatusFilter']){
  const select=html.match(new RegExp(`id="${filter}"[^>]*>(.*?)</select>`));
  assert.match(select?.[1]??'',/<option value="payment_pending">Awaiting payment<\/option>/);
 }
});
test('a room data failure leaves the verified owner in the management workspace',async()=>{
 const staffTab={},messages={},opened=[],views=[];
 let loadedTeam=false,failRead;
 const context=vm.createContext({
  staffScope:()=>scope,validateStaff:async()=> 'owner',requireSession(){},sessionCurrent:()=>true,
  maybeEl:id=>id==='managementTab-staff'?staffTab:null,el:()=>({append(){}}),
  loggedIn:view=>views.push(view),openManagementTab:tab=>opened.push(tab),
  location:{search:''},URLSearchParams,msg:(id,text)=>{messages[id]=text;},
  loadEnquiries(){},loadStaffMembers(){loadedTeam=true;},loadStaffInvites(){},
  loadData:()=>new Promise((resolve,reject)=>{failRead=reject;})
 });
 const enter=source.slice(source.indexOf('async function enterDashboard('),source.indexOf('async function init('));
 await vm.runInContext(enter+'\nenterDashboard()',context);
 assert.deepEqual(views,['admin']);
 assert.deepEqual(opened,['daily']);
 assert.equal(staffTab.hidden,false);
 assert.equal(loadedTeam,true);
 assert.equal(messages.loginStatus,'');
 failRead(Error('Room records unavailable'));
 await Promise.resolve();
 assert.match(messages.actionStatus,/Refresh records/);
});
test('directory coverage and failed lookup are visibly disclosed and both staff and owner search use the canonical guest name',()=>{
 const h=helpers();assert.match(h.reservationReadNotice({'physical rooms':null,'guest details':Array(100).fill(guest)}),/Unavailable: physical rooms.*First 100 records only for guest details/);
 assert.equal(h.reservationReadNotice({'physical rooms':[],'guest details':[]}), '');
 assert.match(source,/reservationGuestName\(people\.get\(record\.guest_id\)\)/);
 assert.match(source,/reservationGuestName\(person\),person\?\.email/);
 assert.match(html,/id="reservationDirectoryStatus"[^>]*role="status"/);
 assert.match(source,/reservationReadState='loading';reservationDirectoryNotice='';renderReservations\(\)/);
 assert.match(source,/reservationReadState='unavailable';/);
});
