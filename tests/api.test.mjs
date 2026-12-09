import test from 'node:test';
import assert from 'node:assert/strict';
import {handleOperations,validateAction,resources,actions} from '../server/api-core.ts';

const user='11111111-1111-4111-8111-111111111111';
const property='22222222-2222-4222-8222-222222222222';
const roomType='33333333-3333-4333-8333-333333333333';
const guest='44444444-4444-4444-8444-444444444444';
const key='55555555-5555-4555-8555-555555555555';
const env={SUPABASE_URL:'https://hotel-os.supabase.co',SUPABASE_ANON_KEY:'public-anon-key'};
const headers={authorization:'Bearer valid-jwt'};
function response(){
 let status=200;const hs={};let body;
 return {status(n){status=n;return this;},setHeader(k,v){hs[k]=v;return this;},
   json(v){body=v;},result(){return {status,headers:hs,body};}};
}
function remote(calls=[],value=[]){
 return async (url,options)=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/auth/v1/user'))return Response.json({id:user});
  return Response.json(value);
 };
}
async function run(req,fetcher=remote(),config=env){
 const res=response();await handleOperations({headers,...req},res,config,fetcher);
 return res.result();
}
test('Mutation actions are explicitly mapped and syntactically safe',()=>{
 assert.equal(Object.keys(actions).length,68);
 assert.equal(actions.manage_catalog_photo.fn,'hotel_manage_catalog_photo');
 assert.equal(actions.save_public_profile.fn,'hotel_save_public_profile');
 for(const [name,a] of Object.entries(actions)){
  assert.match(name,/^[a-z_]+$/);
  assert.match(a.fn,/^[a-z_]+$/);
  assert.ok(a.fields.length>0);
 }
});
test('Owner staff invitation list and withdrawal actions accept only fixed property and invitation IDs',async()=>{
 const invite='66666666-6666-4666-8666-666666666666';
 assert.deepEqual(validateAction('list_staff_invites',{p_property:property}),{
  fn:'hotel_list_staff_invites',params:{p_property:property}
 });
 const input={p_property:property,p_invite:invite};
 assert.deepEqual(validateAction('revoke_staff_invite',input),{fn:'hotel_revoke_staff_invite',params:input});
 for(const invalid of [{...input,p_invite:'nope'},{...input,admin:true},{p_property:property}])assert.throws(()=>validateAction('revoke_staff_invite',invalid));
 const calls=[],result=await run({method:'POST',query:{action:'revoke_staff_invite'},body:input},remote(calls,true));
 assert.equal(result.status,200);assert.deepEqual(result.body,{data:true});
 assert.equal(calls[1].url,env.SUPABASE_URL+'/rest/v1/rpc/hotel_revoke_staff_invite');
 assert.deepEqual(JSON.parse(calls[1].options.body),input);
});
test('Owner staff-access actions validate supported roles and compare the saved access state',async()=>{
 const target='66666666-6666-4666-8666-666666666666';
 assert.deepEqual(validateAction('list_staff_access',{p_property:property}),{
  fn:'hotel_list_staff_access',params:{p_property:property}
 });
 const input={p_property:property,p_user:target,p_expected_role:'front_desk',p_expected_active:true,p_role:'facilities',p_active:false};
 assert.deepEqual(validateAction('update_staff_access',input),{fn:'hotel_update_staff_access',params:input});
 for(const invalid of [
  {...input,p_role:'owner'},
  {...input,p_expected_role:'owner'},
  {...input,p_active:'false'},
  {...input,active:false},
  {...input,p_property:'wrong'}
 ])assert.throws(()=>validateAction('update_staff_access',invalid));
 const calls=[],result=await run({method:'POST',query:{action:'update_staff_access'},body:input},remote(calls,{changed:true,role:'facilities',active:false}));
 assert.equal(result.status,200);assert.deepEqual(result.body,{data:{changed:true,role:'facilities',active:false}});
 assert.equal(calls[1].url,env.SUPABASE_URL+'/rest/v1/rpc/hotel_update_staff_access');
 assert.equal(calls[1].options.headers.Authorization,'Bearer valid-jwt');
 assert.deepEqual(JSON.parse(calls[1].options.body),input);
});
test('Inventory purchasing actions validate item lines, prices, and durable request keys',()=>{
 const item='66666666-6666-4666-8666-666666666666',supplier='77777777-7777-4777-8777-777777777777',order='88888888-8888-4888-8888-888888888888';
 const lines=[{stock_item_id:item,quantity:4.25,unit_cost_minor:2500}];
 const create=validateAction('create_purchase_order',{p_property:property,p_supplier:supplier,p_lines:lines,p_request_key:key});
 assert.equal(create.fn,'create_hotel_purchase_order');assert.deepEqual(create.params.p_lines,lines);
 const receive=validateAction('receive_purchase_order',{p_property:property,p_order:order,p_lines:[{stock_item_id:item,quantity:1}],p_request_key:key});
 assert.equal(receive.fn,'receive_hotel_purchase_order');
 assert.equal(validateAction('create_supplier',{p_property:property,p_name:'Local Supplies',p_contact:null,p_request_key:key}).fn,'create_hotel_supplier');
 assert.equal(validateAction('submit_purchase_order',{p_property:property,p_order:order}).fn,'submit_hotel_purchase_order');
 assert.equal(validateAction('approve_purchase_order',{p_property:property,p_order:order}).fn,'approve_hotel_purchase_order');
 for(const invalid of [[],[{stock_item_id:item,quantity:0,unit_cost_minor:1}],[{stock_item_id:item,quantity:1.0001,unit_cost_minor:0}],[{stock_item_id:item,quantity:1,unit_cost_minor:-1}],[{stock_item_id:item,quantity:1,unit_cost_minor:1,admin:true}],[{stock_item_id:item,quantity:1,unit_cost_minor:1},{stock_item_id:item,quantity:2,unit_cost_minor:2}]]){
  assert.throws(()=>validateAction('create_purchase_order',{p_property:property,p_supplier:supplier,p_lines:invalid,p_request_key:key}));
 }
 assert.throws(()=>validateAction('receive_purchase_order',{p_property:property,p_order:order,p_lines:[{stock_item_id:item,quantity:1,unit_cost_minor:1}],p_request_key:key}));
});
test('Event enquiry assignment requires a valid active front desk owner and current record version',()=>{
 const enquiry='88888888-8888-4888-8888-888888888888';
 const action=validateAction('assign_event_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:2});
 assert.equal(action.fn,'hotel_assign_event_enquiry');assert.equal(action.params.p_version,2);
 assert.throws(()=>validateAction('assign_event_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:0}),/record version/);
 assert.throws(()=>validateAction('assign_event_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:2,admin:true}),/Unrecognized field/);
});
test('Concierge service assignment requires a valid staff member and current record version',()=>{
 const enquiry='77777777-7777-4777-8777-777777777777';
 const action=validateAction('assign_service_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:3});
 assert.equal(action.fn,'hotel_assign_service_enquiry');assert.equal(action.params.p_version,3);
 assert.throws(()=>validateAction('assign_service_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:0}),/record version/);
 assert.throws(()=>validateAction('assign_service_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:3,role:'owner'}),/Unrecognized field/);
});
test('Facility appointment assignment requires a valid assignee and record version',()=>{
 const enquiry='66666666-6666-4666-8666-666666666666';
 const action=validateAction('assign_facility_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:1});
 assert.equal(action.fn,'hotel_assign_facility_enquiry');
 assert.throws(()=>validateAction('assign_facility_enquiry',{p_property:property,p_enquiry:enquiry,p_assignee:user,p_version:-1}),/record version/);
});
test('Turnover inspections and maintenance transitions use fixed action contracts',()=>{
 const task='55555555-5555-4555-8555-555555555555',issue='44444444-4444-4444-8444-444444444444';
 const checklist={bathroom:true,linen:true,surfaces:true,amenities:true,safety:true};
 assert.equal(validateAction('inspect_turnover',{p_property:property,p_task:task,p_outcome:'passed',p_checklist:checklist,p_notes:'',p_version:3}).fn,'hotel_inspect_turnover');
 assert.throws(()=>validateAction('inspect_turnover',{p_property:property,p_task:task,p_outcome:'passed',p_checklist:{...checklist,admin:true},p_notes:'',p_version:3}));
 assert.equal(validateAction('assign_maintenance_issue',{p_property:property,p_issue:issue,p_assignee:null,p_version:1}).fn,'hotel_assign_maintenance_issue');
 assert.equal(validateAction('update_maintenance_issue',{p_property:property,p_issue:issue,p_status:'resolved',p_note:'Repair completed and room made safe',p_version:2}).fn,'hotel_update_maintenance_issue');
});
test('Arbitrary tables and database SQL are inaccessible',async()=>{
 const calls=[];const res=await run({method:'GET',query:{resource:'auth.users',property_id:property}},remote(calls));
 assert.equal(res.status,404);assert.equal(calls.length,1);
 assert.equal(resources.has('auth.users'),false);
 assert.throws(()=>validateAction('run_sql',{sql:'delete from reservations'}),/Unknown action/);
});
test('Missing bearer token cannot reach the database',async()=>{
 const calls=[];const res=response();
 await handleOperations({method:'GET',headers:{},query:{resource:'properties'}},res,env,remote(calls));
 assert.equal(res.result().status,401);assert.equal(calls.length,0);
});
test('Supabase Auth must validate the token',async()=>{
 const calls=[];
 const denied=async (url,options)=>{calls.push({url,options});return Response.json({message:'invalid'},{status:401});};
 const res=await run({method:'GET',query:{resource:'properties'}},denied);
 assert.equal(res.status,401);assert.equal(calls.length,1);
});
test('Properties list uses the caller JWT, never a service role',async()=>{
 const calls=[];const res=await run({method:'GET',query:{resource:'properties'}},remote(calls));
 assert.equal(res.status,200);assert.deepEqual(res.body,{data:[]});
 assert.match(calls[1].url,/\/rest\/v1\/properties\?/);
 assert.equal(calls[1].options.headers.Authorization,'Bearer valid-jwt');
 assert.equal(calls[1].options.headers.apikey,env.SUPABASE_ANON_KEY);
 assert.equal(res.headers['Cache-Control'],'no-store');
});
test('Every property-scoped read includes a property filter and bounded limit',async()=>{
 const calls=[];
 const res=await run({method:'GET',query:{resource:'rooms',property_id:property,limit:'10'}},remote(calls));
 assert.equal(res.status,200);
 const uri=new URL(calls[1].url);
 assert.equal(uri.searchParams.get('property_id'),'eq.'+property);
 assert.equal(uri.searchParams.get('limit'),'10');
 for(const limit of ['101','0','hello']){
  const denied=await run({method:'GET',query:{resource:'rooms',property_id:property,limit}},remote());
  assert.equal(denied.status,422);
 }
});
test('Purchasing reads expose only fields the inventory workspace needs',async()=>{
 for(const [resource,fields] of [
  ['suppliers','id,name,contact'],
  ['purchase_orders','id,supplier_id,status,created_at,version,closure_reason,closed_at'],
  ['purchase_order_lines','purchase_order_id,stock_item_id,quantity,received_quantity,unit_cost_minor'],
  ['purchase_order_receipts','id,purchase_order_id,request_key,created_at'],
  ['purchase_order_receipt_lines','receipt_id,purchase_order_id,stock_item_id,quantity,unit_cost_minor'],
  ['audit_events','id,property_id,actor_user_id,action,entity_type,entity_id,created_at']
 ]){
  const calls=[],result=await run({method:'GET',query:{resource,property_id:property}},remote(calls));
  assert.equal(result.status,200);assert.equal(new URL(calls[1].url).searchParams.get('select'),fields);
  if(resource==='audit_events')assert.equal(new URL(calls[1].url).searchParams.get('order'),'created_at.desc');
 }
});
test('Invalid property scope is rejected before querying records',async()=>{
 for(const property_id of [undefined,'not-a-uuid']){
  const result=await run({method:'GET',query:{resource:'guests',property_id}},remote());
  assert.equal(result.status,422);
 }
});
test('Reservation maps to a vetted SQL RPC and preserves request idempotency key',async()=>{
 const calls=[];
 const data={p_property:property,p_guest:guest,p_room_type:roomType,p_check_in:'2026-12-01',
  p_check_out:'2026-12-04',p_request_key:key};
 const res=await run({method:'POST',query:{action:'create_reservation'},body:data},remote(calls,'reservation-id'));
 assert.equal(res.status,200);assert.equal(res.body.data,'reservation-id');
 assert.equal(calls[1].url,env.SUPABASE_URL+'/rest/v1/rpc/create_room_reservation');
 assert.deepEqual(JSON.parse(calls[1].options.body),data);
});
test('Unexpected and missing mutation fields are rejected',()=>{
 const base={p_property:property,p_guest:guest,p_room_type:roomType,
  p_check_in:'2026-12-01',p_check_out:'2026-12-03',p_request_key:key};
 assert.throws(()=>validateAction('create_reservation',{...base,admin:true}),/Unrecognized field/);
 assert.throws(()=>validateAction('create_reservation',{...base,p_guest:undefined}),/Missing p_guest/);
});
test('Invalid calendar dates and reversed stays cannot be booked',()=>{
 const base={p_property:property,p_guest:guest,p_room_type:roomType,p_request_key:key};
 assert.throws(()=>validateAction('create_reservation',{...base,p_check_in:'2026-02-30',p_check_out:'2026-03-03'}),/Invalid date/);
 assert.throws(()=>validateAction('create_reservation',{...base,p_check_in:'2026-12-04',p_check_out:'2026-12-01'}),/Departure/);
});
test('Money and quantity values are validated before reaching the backend',()=>{
 for(const amount of [-1,NaN,Infinity,2.4,Number.MAX_SAFE_INTEGER+2])
  assert.throws(()=>validateAction('set_room_rate',{p_property:property,p_room_type:roomType,p_rate_minor:amount}),/Invalid amount/);
 for(const delta of [0,NaN,Infinity,1.0001])
  assert.throws(()=>validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_delta:delta,p_reason:'receipt',p_request_key:key}),/Invalid quantity/);
 assert.equal(validateAction('submit_stock_count',{p_property:property,p_item:roomType,p_counted:0,p_note:'Shelf count completed',p_request_key:key}).fn,'hotel_submit_stock_count');
 for(const counted of [-1,NaN,Infinity,1.0001])
  assert.throws(()=>validateAction('submit_stock_count',{p_property:property,p_item:roomType,p_counted:counted,p_note:'Shelf count completed',p_request_key:key}),/Invalid quantity/);
 assert.equal(validateAction('decide_stock_count',{p_property:property,p_count:key,p_approve:true,p_note:'Count reviewed by management',p_version:1}).fn,'hotel_decide_stock_count');
});
test('Retired direct staff grant and inherited action names are not routable',async()=>{
 for(const action of ['add_staff','constructor','toString','__proto__']){
  assert.throws(()=>validateAction(action,{p_property:property,p_user:guest,p_role:'owner'}),/Unknown action/);
  const calls=[];const res=await run({method:'POST',query:{action},body:{p_property:property,p_user:guest,p_role:'front_desk'}},remote(calls));
  assert.equal(res.status,404);assert.ok(calls.every(c=>!c.url.includes('/rpc/')));
 }
 assert.throws(()=>validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_delta:2,p_reason:'sale',p_request_key:key}),/Invalid reason/);
});
test('Unconfigured database explicitly fails closed',async()=>{
 const res=await run({method:'GET',query:{resource:'properties'}},remote(),{});
 assert.equal(res.status,503);
});
test('Database overlap errors map to 409 without exposing SQL internals',async()=>{
 const fetcher=async url=>String(url).includes('/auth/')?Response.json({id:user}):
 Response.json({code:'23P01',message:'internal relation detail'},{status:409});
 const data={p_property:property,p_guest:guest,p_room_type:roomType,
  p_check_in:'2026-12-01',p_check_out:'2026-12-03',p_request_key:key};
 const res=await run({method:'POST',query:{action:'create_reservation'},body:data},fetcher);
 assert.equal(res.status,409);assert.match(res.body.error,/conflicting/);
 assert.ok(!JSON.stringify(res.body).includes('internal relation'));
});
test('Unsupported mutation HTTP methods are rejected immediately',async()=>{
 const calls=[];const res=await run({method:'DELETE'},remote(calls));
 assert.equal(res.status,405);assert.equal(calls.length,0);
});

const reservationRequest={p_property:property,p_reservation:roomType,p_request_key:key,p_kind:'cancel',p_reason:'Guest confirmed cancellation',p_replacement_check_in:null,p_replacement_check_out:null};
test('R14 API keeps request and decision separate; exact key and caller token reach vetted RPC',async()=>{
 const calls=[];const r=await run({method:'POST',query:{action:'request_reservation_change'},body:reservationRequest},remote(calls,key));
 assert.equal(r.status,200);assert.equal(calls[1].url,env.SUPABASE_URL+'/rest/v1/rpc/hotel_request_reservation_change');assert.deepEqual(JSON.parse(calls[1].options.body),reservationRequest);
 assert.equal(calls[1].options.headers.Authorization,'Bearer valid-jwt');
 const decision={p_property:property,p_request:key,p_approve:true,p_note:'Reviewed original reservation terms'};
 const d=await run({method:'POST',query:{action:'decide_reservation_change'},body:decision},remote(calls,'executed'));
 assert.equal(d.status,200);assert.equal(calls[3].url,env.SUPABASE_URL+'/rest/v1/rpc/hotel_decide_reservation_change');
});
test('R15 HTTP legacy closure paths cannot invoke SQL directly',async()=>{
 for(const [action,body] of [['close_reservation',{p_property:property,p_reservation:roomType,p_status:'cancelled',p_note:'Guest requests cancellation'}],['change_reservation',{p_property:property,p_reservation:roomType,p_status:'cancelled'}],['change_reservation',{p_property:property,p_reservation:roomType,p_status:'no_show'}]]){
  const calls=[];const r=await run({method:'POST',query:{action},body},remote(calls));assert.equal(r.status,409);assert.equal(calls.length,1);
 }
});
test('R16 request boundary matrix rejects unsafe dates, kind and extra approval fields',()=>{
 for(const change of [{p_kind:'reschedule'},{p_kind:'reschedule',p_replacement_check_in:'2030-01-02',p_replacement_check_out:'2030-01-01'},{p_kind:'reschedule',p_replacement_check_in:'2030-01-01',p_replacement_check_out:'2030-02-01'},{p_replacement_check_in:'2030-01-01'},{p_kind:'refund'},{p_reason:'short'},{p_approve:true}]){
  assert.throws(()=>validateAction('request_reservation_change',{...reservationRequest,...change}),e=>e.statusCode===422);
 }
});
test('R17 explicit policy ranges and time format are validated before RPC',()=>{
 const p={p_property:property,p_expected_version:0,p_arrival_time:'14:00',p_cancellation_notice_minutes:0,p_reschedule_notice_minutes:525600,p_response_minutes:10080,p_cancellation_refund_bps:10000};
 assert.equal(validateAction('publish_reservation_policy',p).fn,'hotel_publish_reservation_policy');
 for(const change of [{p_expected_version:-1},{p_expected_version:2147483646},{p_arrival_time:'24:00'},{p_cancellation_notice_minutes:-1},{p_reschedule_notice_minutes:525601},{p_response_minutes:0},{p_response_minutes:10081},{p_cancellation_refund_bps:10001},{p_cancellation_refund_bps:1.5}])assert.throws(()=>validateAction('publish_reservation_policy',{...p,...change}),e=>e.statusCode===422);
});
test('R18 pending queue is property scoped, bounded and separately filterable',async()=>{
 const calls=[];const r=await run({method:'GET',query:{resource:'reservation_change_requests',property_id:property,state:'pending'}},remote(calls));
 assert.equal(r.status,200);const query=new URL(calls[1].url).searchParams;assert.equal(query.get('status'),'eq.pending');assert.equal(query.get('property_id'),'eq.'+property);assert.equal(query.get('order'),'created_at.desc');assert.equal(query.get('limit'),'50');
 for(const state of [['pending'],'in.(pending,executed)','executing'])assert.equal((await run({method:'GET',query:{resource:'reservation_change_requests',property_id:property,state}})).status,422);
});

test('guest request lookup keeps exact reference, property, and caller identity together', async () => {
 const reference='HREQ-0123456789ABCDEF';
 const calls=[];
 const query={resource:'guest_enquiries',property_id:property,reference};
 const result=await run({method:'GET',query},remote(calls));
 assert.equal(result.status,200);
 const uri=new URL(calls[1].url);
 assert.equal(uri.pathname,'/rest/v1/guest_enquiries');
 assert.equal(uri.searchParams.get('reference'),'eq.'+reference);
 assert.equal(uri.searchParams.get('property_id'),'eq.'+property);
 assert.equal(calls[1].options.headers.Authorization,headers.authorization);
 for(const invalid of ['', 'HREQ-0123456789ABCDEX', [reference]]){
  const invalidCalls=[];
  const denied=await run({method:'GET',query:{...query,reference:invalid}},remote(invalidCalls));
  assert.equal(denied.status,422);
  assert.equal(invalidCalls.length,1);
 }
});

test('housekeeping turnover lists active checkout tasks and accepts only explicit task transitions',async()=>{
 const calls=[];
 const response=await run({method:'GET',query:{resource:'housekeeping_tasks',property_id:property,lane:'turnover'}},remote(calls));
 assert.equal(response.status,200);
 const params=new URL(calls[1].url).searchParams;
 assert.equal(params.get('property_id'),'eq.'+property);
 assert.equal(params.get('or'),'(reservation_id.is.null,status.in.(pending,in_progress))');
 assert.equal(calls[1].options.headers.Authorization,headers.authorization);
 assert.equal(validateAction('update_turnover',{p_property:property,p_task:key,p_status:'completed'}).fn,'hotel_update_turnover');
 assert.throws(()=>validateAction('update_turnover',{p_property:property,p_task:key,p_status:'ready'}),/housekeeping status/);
 const assignment=validateAction('assign_turnover',{p_property:property,p_task:key,p_assignee:user,p_version:1});
 assert.equal(assignment.fn,'hotel_assign_turnover');assert.equal(assignment.params.p_assignee,user);assert.equal(assignment.params.p_version,1);
 assert.equal(validateAction('assign_turnover',{p_property:property,p_task:key,p_assignee:null,p_version:2}).params.p_assignee,null);
 assert.throws(()=>validateAction('assign_turnover',{p_property:property,p_task:key,p_assignee:'not-a-user',p_version:1}),/identifier/);
});

test('kitchen preparation action cannot accept fulfillment as a transition',()=>{
 const data={p_property:property,p_reference:'food-'+key,p_status:'preparing',p_note:'',p_version:1};
 assert.equal(validateAction('update_food_preparation',data).fn,'hotel_update_food_preparation');
 assert.throws(()=>validateAction('update_food_preparation',{...data,p_status:'delivered'}),/Invalid preparation status/);
 assert.equal(validateAction('update_food_handoff',{p_property:property,p_reference:'food-'+key,p_status:'exception',p_note:'Guest could not be reached at room 101',p_version:3}).fn,'hotel_update_food_handoff');
 assert.throws(()=>validateAction('update_food_handoff',{p_property:property,p_reference:'food-'+key,p_status:'delivered',p_note:'',p_version:3}),/Invalid food handoff status/);
 assert.throws(()=>validateAction('update_food_handoff',{p_property:property,p_reference:'food-'+key,p_status:'exception',p_note:'No',p_version:3}),/at least 10 characters/);
});

test('Department availability mutations validate hotel-local slots and explicit current-version confirmation',()=>{
 const id='66666666-6666-4666-8666-666666666666',requestKey='77777777-7777-4777-8777-777777777777';
 assert.equal(validateAction('create_service_resource',{p_property:property,p_department:'events',p_name:'Ballroom',p_party_limit:120}).fn,'hotel_create_service_resource');
 assert.equal(validateAction('create_service_resource',{p_property:property,p_department:'facilities',p_name:'Spa room',p_party_limit:null}).params.p_party_limit,null);
 assert.throws(()=>validateAction('create_service_resource',{p_property:property,p_department:'front_desk',p_name:'Ballroom',p_party_limit:120}));
 assert.throws(()=>validateAction('create_service_resource',{p_property:property,p_department:'events',p_name:'Ballroom',p_party_limit:0}));
 assert.equal(validateAction('create_service_slot',{p_property:property,p_resource:id,p_date:'2027-01-10',p_start:'09:30',p_end:'10:00',p_max_bookings:3}).fn,'hotel_create_service_slot');
 assert.throws(()=>validateAction('create_service_slot',{p_property:property,p_resource:id,p_date:'2027-01-10',p_start:'9:30',p_end:'10:00',p_max_bookings:3}));
 const confirm=validateAction('confirm_service_booking',{p_property:property,p_enquiry:id,p_resource:id,p_slot:id,p_request_key:requestKey,p_version:2});
 assert.equal(confirm.fn,'hotel_confirm_service_booking');
 assert.equal(validateAction('transition_service_booking',{p_property:property,p_booking:id,p_status:'exception',p_note:'Guest needs a later time',p_version:2}).fn,'hotel_transition_service_booking');
 assert.throws(()=>validateAction('transition_service_booking',{p_property:property,p_booking:id,p_status:'confirmed',p_note:'',p_version:2}));
 assert.throws(()=>validateAction('confirm_service_booking',{p_property:property,p_enquiry:id,p_resource:id,p_slot:id,p_request_key:requestKey,p_version:0}));
 assert.equal(validateAction('update_staff_access',{p_property:property,p_user:id,p_expected_role:'events',p_expected_active:true,p_role:'facilities',p_active:true}).fn,'hotel_update_staff_access');
});

// A stale manager must not overwrite another manager's assignment.
test('Housekeeping assignment API requires the displayed version and maps a stale RPC to conflict',async()=>{
 const body={p_property:property,p_task:key,p_assignee:user,p_version:1};
 const {p_version,...legacy}=body;
 const omittedCalls=[],omitted=await run({method:'POST',query:{action:'assign_turnover'},body:legacy},remote(omittedCalls,key));
 assert.equal(omitted.status,422);assert.equal(omittedCalls.filter(x=>x.url.includes('/rpc/')).length,0);
 for(const value of [undefined,null,0,-1,1.5,'1',2147483647]){
  const calls=[],result=await run({method:'POST',query:{action:'assign_turnover'},body:{...body,p_version:value}},remote(calls,key));
  assert.equal(result.status,422,`version ${value}`);
  assert.equal(calls.filter(x=>x.url.includes('/rpc/')).length,0);
 }
 const calls=[],good=await run({method:'POST',query:{action:'assign_turnover'},body},remote(calls,key));
 assert.equal(good.status,200);assert.deepEqual(good.body,{data:key});
 assert.deepEqual(JSON.parse(calls[1].options.body),body);
 assert.equal(calls[1].url,env.SUPABASE_URL+'/rest/v1/rpc/hotel_assign_turnover');
 assert.equal(calls[1].options.headers.Authorization,headers.authorization);
 const conflict=await run({method:'POST',query:{action:'assign_turnover'},body},async(url)=>String(url).endsWith('/auth/v1/user')?Response.json({id:user}):Response.json({code:'40001',message:'This housekeeping task changed. Refresh before saving.'},{status:500}));
 assert.equal(conflict.status,409);assert.equal(conflict.body.error,'This record changed. Refresh before saving.');
});

test('Inventory pagination is bounded, deterministic, and property scoped',async()=>{
 for(const [resource,sort] of [['purchase_orders','created_at.desc,id.desc'],['purchase_order_lines','purchase_order_id.asc,stock_item_id.asc'],['stock_balances','stock_item_id.asc'],['stock_counts','created_at.desc,id.desc'],['stock_movements','created_at.desc,id.desc']]){
  const calls=[],res=await run({method:'GET',query:{resource,property_id:property,offset:'100',limit:'100',...(resource==='stock_movements'?{item:roomType}:{})}},remote(calls));
  assert.equal(res.status,200);const url=new URL(calls[1].url);assert.equal(url.searchParams.get('offset'),'100');assert.equal(url.searchParams.get('limit'),'100');assert.equal(url.searchParams.get('order'),sort);assert.equal(url.searchParams.get('property_id'),'eq.'+property);
  if(resource==='stock_movements')assert.equal(url.searchParams.get('stock_item_id'),'eq.'+roomType);
 }
 for(const query of [{resource:'guests',offset:'100'},{resource:'stock_items',offset:'-1'},{resource:'stock_items',offset:'10001'},{resource:'stock_items',offset:['0','1']},{resource:'stock_items',item:roomType},{resource:'stock_movements',item:'not-a-uuid'}]){
  const calls=[],res=await run({method:'GET',query:{property_id:property,...query}},remote(calls));assert.equal(res.status,422);assert.equal(calls.length,1);
 }
});
test('Purchase closure requires reason, current version and fixed property/order IDs',async()=>{
 const body={p_property:property,p_order:key,p_reason:'Supplier unable to deliver outstanding items',p_version:3};
 assert.equal(validateAction('close_purchase_order',body).fn,'close_hotel_purchase_order');
 for(const invalid of [{...body,p_version:0},{...body,p_version:undefined},{...body,p_reason:'short'},{...body,p_order:'wrong'},{...body,status:'received'}])assert.throws(()=>validateAction('close_purchase_order',invalid));
 const calls=[],result=await run({method:'POST',query:{action:'close_purchase_order'},body},remote(calls,'closed_short'));assert.equal(result.status,200);assert.deepEqual(JSON.parse(calls[1].options.body),body);assert.match(calls[1].url,/\/rpc\/close_hotel_purchase_order$/);
});
test('Stock movement direction cannot be reversed by the client',()=>{
 for(const [reason,delta] of [['receipt',-1],['return',-1],['waste',1]])assert.throws(()=>validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_request_key:key,p_reason:reason,p_delta:delta}),/wrong sign/);
 for(const [reason,delta] of [['receipt',1],['return',1],['waste',-1],['adjustment',-1],['adjustment',1]])assert.equal(validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_request_key:key,p_reason:reason,p_delta:delta}).params.p_delta,delta);
});

test('Inventory quantities accept exact three decimal places despite binary floating point',()=>{
 for(const value of [1.001,4.013,0.001,99999999.999]){assert.equal(validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_request_key:key,p_reason:'receipt',p_delta:value}).params.p_delta,value);assert.equal(validateAction('receive_purchase_order',{p_property:property,p_order:key,p_lines:[{stock_item_id:roomType,quantity:value}],p_request_key:key}).params.p_lines[0].quantity,value);}
 for(const value of [1.0001,0.0011])assert.throws(()=>validateAction('stock_adjustment',{p_property:property,p_item:roomType,p_request_key:key,p_reason:'receipt',p_delta:value}));
});

test('Public operations cannot create a privileged property owner',()=>{assert.throws(()=>validateAction('create_property',{p_name:'Sample Hotel',p_timezone:'Africa/Lagos'}),/Unknown action/)});

test('Catalog gallery reads retain exact property and entity scope and use the authenticated JWT',async()=>{
 const calls=[],result=await run({method:'GET',query:{resource:'catalog_photos',property_id:property,catalog_kind:'room-types',entity_id:roomType}},remote(calls,[]));
 assert.equal(result.status,200);
 const url=new URL(calls[1].url);
 assert.equal(url.searchParams.get('property_id'),'eq.'+property);
 assert.equal(url.searchParams.get('entity_id'),'eq.'+roomType);
 assert.equal(url.searchParams.get('kind'),'eq.room-types');
 assert.equal(url.searchParams.get('limit'),'8');
 assert.equal(calls[1].options.headers.Authorization,'Bearer valid-jwt');
 for(const q of [{catalog_kind:'foreign-table',entity_id:roomType},{catalog_kind:'room-types',entity_id:'not-a-uuid'}]){
  const blocked=await run({method:'GET',query:{resource:'catalog_photos',property_id:property,...q}});
  assert.equal(blocked.status,422);
 }
});
