import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../manage.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../manage.html',import.meta.url),'utf8');
function helpers(){
 const code=source.slice(source.indexOf('const housekeepingDispatchLoads='),source.indexOf('function roomCareCard('));
 const context=vm.createContext({roomCareLocks:new Map()});
 vm.runInContext(code+'\n globalThis.care={careKey,careRefreshable,careRows,reconcileCareLocks,roomCareLocks};',context);
 return context.care;
}
const scope={epoch:1,property:'property-one'},record={id:'00000000-0000-4000-8000-000000000021',property_id:scope.property};
const success=data=>({status:'fulfilled',value:{data}});
test('room care treats malformed, rejected, unscoped and wrong-property reads as unavailable, never an empty queue',()=>{
 const {careRows}=helpers();
 assert.equal(careRows({status:'rejected'},scope),null);
 for(const invalid of [null,{},[null],[{id:'unscoped'}],[record,{id:'other',property_id:'property-two'}]])assert.equal(careRows(success(invalid),scope),null);
 assert.equal(careRows(success([]),scope).length,0);
 assert.equal(careRows(success([record]),scope)[0],record);
});
test('room care only unlocks an uncertain mutation after a subsequent successful read of that record',()=>{
 const {careKey,careRefreshable,reconcileCareLocks,roomCareLocks}=helpers();
 const key=careKey(scope,'turnover',record.id),lock={phase:'pending'};roomCareLocks.set(key,lock);
 const earlier=careRefreshable();lock.phase='refresh_required';reconcileCareLocks(scope,'turnover',[record],earlier);assert.equal(roomCareLocks.get(key),lock);
 const later=careRefreshable();reconcileCareLocks(scope,'turnover',null,later);assert.equal(roomCareLocks.get(key),lock);
 reconcileCareLocks(scope,'turnover',[],later);assert.equal(roomCareLocks.get(key),lock);
 reconcileCareLocks(scope,'maintenance',[record],later);assert.equal(roomCareLocks.get(key),lock);
 reconcileCareLocks(scope,'turnover',[record],later);assert.equal(roomCareLocks.has(key),false);
});
test('a stale refresh cannot unlock a replacement mutation or a different staff session',()=>{
 const {careKey,careRefreshable,reconcileCareLocks,roomCareLocks}=helpers();
 const key=careKey(scope,'turnover',record.id),lock={phase:'refresh_required'};roomCareLocks.set(key,lock);
 const earlier=careRefreshable(),replacement={phase:'pending'};roomCareLocks.set(key,replacement);
 reconcileCareLocks(scope,'turnover',[record],earlier);assert.equal(roomCareLocks.get(key),replacement);
 const newer={...scope,epoch:2},newKey=careKey(newer,'turnover',record.id);roomCareLocks.set(newKey,{phase:'refresh_required'});
 reconcileCareLocks(newer,'turnover',[record],earlier);assert.equal(roomCareLocks.has(newKey),true);
 assert.notEqual(careKey(scope,'turnover',record.id),careKey(scope,'maintenance',record.id));
});
test('room care keeps the explicit inspection gate and owner-only directory boundary in the actual workspace',()=>{
 assert.match(html,/data-tab="housekeeping"/);assert.match(html,/id="housekeepingTab"/);
 assert.match(html,/id="staffRoomCareFilters" hidden/);
 assert.match(source,/Submit cleaning for inspection/);assert.doesNotMatch(source,/Mark room ready/);
 assert.match(source,/scope\.role==='owner'\?operations\('list_staff_access'/);
 assert.match(source,/\['','Not reviewed'\],\['pass','Pass'\],\['fail','Needs attention'\]/);
 assert.match(source,/p_version:task\.version/);assert.match(source,/p_version:issue\.version/);
});

test('room care rejects malformed same-property records and duplicate identities before rendering actions',()=>{
 const {careRows}=helpers();
 const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const room={id:id(11),property_id:scope.property,room_number:'101',condition:'dirty',active:true};
 const task={...record,room_id:room.id,reservation_id:id(41),assignee_id:null,status:'pending',inspection_status:'not_required',version:1};
 const staff={property_id:scope.property,user_id:id(3),role:'housekeeping',active:true};
 const issue={id:id(31),property_id:scope.property,room_id:room.id,task_id:task.id,assigned_to:null,status:'open',version:1};
 for(const [kind,row,invalid] of [
  ['turnover',task,[{...task,id:undefined},{...task,room_id:'invalid'},{...task,status:'unknown'},{...task,version:0},{...task,reservation_id:undefined}]],
  ['rooms',room,[{...room,id:null},{...room,room_number:null},{...room,active:'true'},{...room,condition:'unknown'}]],
  ['staff',staff,[{...staff,user_id:undefined},{...staff,active:'false'}]],
  ['maintenance',issue,[{...issue,id:'invalid'},{...issue,task_id:undefined},{...issue,assigned_to:'invalid'},{...issue,status:'unknown'},{...issue,version:0}]],
 ]){
  assert.equal(careRows(success([row]),scope,kind)[0],row);
  assert.equal(careRows(success([row,row]),scope,kind),null,kind+' duplicate identity');
  for(const bad of invalid)assert.equal(careRows(success([bad]),scope,kind),null,kind+' malformed');
 }
 assert.equal(careRows(success([room,{...room,id:id(12)}]),scope,'rooms'),null,'duplicate physical room number');
});

test('assignment submits the displayed version for both housekeeping and maintenance',()=>{
 assert.match(source,/p_task:record\.id,p_assignee:select\.value\|\|null,p_version:record\.version/);
 assert.match(source,/p_issue:record\.id,p_assignee:select\.value\|\|null,p_version:record\.version/);
});
