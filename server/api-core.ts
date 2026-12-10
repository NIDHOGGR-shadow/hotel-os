import {validAmenityDetails} from '../amenity-details.js';

/** Server-only Hotel OS HTTP boundary. Never accepts a service-role key. */
export interface Incoming {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  body?: unknown;
}
export interface Outgoing {
  status(code: number): Outgoing;
  setHeader(name: string, value: string): Outgoing;
  json(body: unknown): void;
}
export type Fetcher = typeof fetch;
type ParamType = 'amenity_details' | 'room_market' | 'room_currency' | 'room_market_price' | 'review_decision' | 'public_profile' | 'profile_version' | 'service_department' | 'party_limit' | 'slot_count' | 'service_booking_status' | 'service_booking_note' | 'food_reference' | 'food_preparation' | 'food_handoff_status' | 'food_handoff_note' | 'turnover_status' | 'inspection_outcome' | 'maintenance_status' | 'checklist' | 'inspection_note' | 'maintenance_note' | 'uuid' | 'date' | 'text' | 'name' | 'money' | 'count' | 'quantity' | 'stock_level' | 'stock_count' | 'delta' | 'role' | 'staff_role' | 'status' | 'reason' | 'boolean' | 'email' | 'phone' | 'timezone' | 'feature' | 'condition' | 'seats' | 'enquiry_status' | 'note' | 'version' | 'menu_category' | 'menu_description' | 'catalog_kind' | 'gallery_action' | 'photo_caption' | 'image_path' | 'close_status' | 'close_reason' | 'policy_version' | 'notice_minutes' | 'response_minutes' | 'refund_bps' | 'clock_time' | 'change_kind' | 'contact' | 'purchase_lines' | 'receipt_lines' | 'food_reference' | 'food_preparation' | 'food_handoff_status' | 'food_handoff_note' | 'turnover_status' | 'inspection_outcome' | 'maintenance_status' | 'privacy_status' | 'checklist' | 'inspection_note' | 'maintenance_note' | 'uuid' | 'date' | 'text' | 'name' | 'money' | 'count' | 'quantity' | 'stock_level' | 'stock_count' | 'delta' | 'role' | 'staff_role' | 'status' | 'reason' | 'boolean' | 'email' | 'phone' | 'timezone' | 'feature' | 'condition' | 'seats' | 'enquiry_status' | 'note' | 'version' | 'menu_category' | 'menu_description' | 'catalog_kind' | 'image_path' | 'close_status' | 'close_reason' | 'policy_version' | 'notice_minutes' | 'response_minutes' | 'refund_bps' | 'clock_time' | 'change_kind' | 'contact' | 'purchase_lines' | 'receipt_lines';
type Field = [name: string, type: ParamType, optional?: boolean];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nameRe = /^.{2,140}$/u;
const keyRe = /^[a-z][a-z_]*$/;

export const resources = new Set([
  'properties','catalog_photos','hotel_guest_reviews','hotel_public_profiles','staff_memberships','property_features','room_types','rooms','guests',
  'reservations','folios','folio_entries','restaurant_tables','menu_items','stock_items',
  'stock_balances','recipe_ingredients','restaurant_orders','restaurant_order_lines',
  'stock_movements','stock_counts','suppliers','purchase_orders','purchase_order_lines','purchase_order_receipts','purchase_order_receipt_lines',
  'housekeeping_tasks','housekeeping_task_inspections','room_maintenance_issues','guest_requests','guest_enquiries','hotel_service_resources','hotel_service_availability_slots','hotel_service_bookings','payment_transactions','notification_jobs','audit_events','reservation_change_policies','reservation_change_requests'
]);
export const actions: Record<string,{fn:string;fields:Field[]}> = {
  moderate_guest_review:{fn:'hotel_moderate_guest_review',fields:[['p_property','uuid'],['p_review','uuid'],['p_expected_version','version'],['p_decision','review_decision']]},
  save_public_profile:{fn:'hotel_save_public_profile',fields:[['p_property','uuid'],['p_expected_version','profile_version'],['p_content','public_profile'],['p_published','boolean']]},
  save_public_profile_amenities:{fn:'hotel_save_public_profile_amenities',fields:[['p_property','uuid'],['p_expected_version','profile_version'],['p_content','public_profile'],['p_published','boolean'],['p_amenities','amenity_details']]},
  set_feature:{fn:'set_hotel_feature',fields:[['p_property','uuid'],['p_feature','feature'],['p_enabled','boolean']]},
  list_staff_access:{fn:'hotel_list_staff_access',fields:[['p_property','uuid']]},
  update_staff_access:{fn:'hotel_update_staff_access',fields:[['p_property','uuid'],['p_user','uuid'],['p_expected_role','staff_role'],['p_expected_active','boolean'],['p_role','staff_role'],['p_active','boolean']]},
  list_staff_invites:{fn:'hotel_list_staff_invites',fields:[['p_property','uuid']]},
  revoke_staff_invite:{fn:'hotel_revoke_staff_invite',fields:[['p_property','uuid'],['p_invite','uuid']]},
  create_room_type:{fn:'create_hotel_room_type',fields:[['p_property','uuid'],['p_name','name'],['p_rate_minor','money'],['p_capacity','count']]},
  create_room:{fn:'create_hotel_room',fields:[['p_property','uuid'],['p_room_type','uuid'],['p_room_number','text']]},
  create_guest:{fn:'create_hotel_guest',fields:[['p_property','uuid'],['p_name','name'],['p_email','email',true],['p_phone','phone',true]]},
  create_reservation:{fn:'create_room_reservation',fields:[['p_property','uuid'],['p_guest','uuid'],['p_room_type','uuid'],['p_check_in','date'],['p_check_out','date'],['p_request_key','uuid']]},
  change_reservation:{fn:'change_reservation_status',fields:[['p_property','uuid'],['p_reservation','uuid'],['p_status','status']]},
  decide_stay_handoff:{fn:'hotel_decide_stay_handoff',fields:[['p_property','uuid'],['p_request','uuid'],['p_approve','boolean']]},
  list_shift_handoffs:{fn:'hotel_list_shift_handoffs',fields:[['p_property','uuid']]},
  create_shift_handoff:{fn:'hotel_create_shift_handoff',fields:[['p_property','uuid'],['p_handoff','uuid'],['p_team','staff_role'],['p_note','close_reason']]},
  acknowledge_shift_handoff:{fn:'hotel_acknowledge_shift_handoff',fields:[['p_property','uuid'],['p_handoff','uuid']]},
  list_guest_privacy_requests:{fn:'hotel_list_guest_privacy_requests',fields:[['p_property','uuid']]},
  decide_guest_privacy_request:{fn:'hotel_decide_guest_privacy_request',fields:[['p_property','uuid'],['p_request','uuid'],['p_status','privacy_status']]},
  close_reservation:{fn:'hotel_close_reservation',fields:[['p_property','uuid'],['p_reservation','uuid'],['p_status','close_status'],['p_note','close_reason']]},
  publish_reservation_policy:{fn:'hotel_publish_reservation_policy',fields:[['p_property','uuid'],['p_expected_version','policy_version'],['p_arrival_time','clock_time'],['p_cancellation_notice_minutes','notice_minutes'],['p_reschedule_notice_minutes','notice_minutes'],['p_response_minutes','response_minutes'],['p_cancellation_refund_bps','refund_bps']]},
  request_reservation_change:{fn:'hotel_request_reservation_change',fields:[['p_property','uuid'],['p_reservation','uuid'],['p_request_key','uuid'],['p_kind','change_kind'],['p_reason','close_reason'],['p_replacement_check_in','date',true],['p_replacement_check_out','date',true]]},
  decide_reservation_change:{fn:'hotel_decide_reservation_change',fields:[['p_property','uuid'],['p_request','uuid'],['p_approve','boolean'],['p_note','close_reason']]},
  manage_catalog_photo:{fn:'hotel_manage_catalog_photo',fields:[['p_property','uuid'],['p_kind','catalog_kind'],['p_entity','uuid'],['p_action','gallery_action'],['p_photo','uuid',true],['p_path','image_path',true],['p_caption','photo_caption',true]]},
  set_catalog_image:{fn:'hotel_set_catalog_image',fields:[['p_property','uuid'],['p_kind','catalog_kind'],['p_entity','uuid'],['p_path','image_path']]},
  daily_reconciliation:{fn:'hotel_daily_reconciliation',fields:[['p_property','uuid'],['p_day','date']]},
  daily_close_state:{fn:'hotel_daily_close_state',fields:[['p_property','uuid'],['p_day','date']]},
  record_daily_close:{fn:'hotel_record_daily_close',fields:[['p_property','uuid'],['p_day','date'],['p_fingerprint','text'],['p_note','close_reason']]},
  list_reconciliation_reviews:{fn:'hotel_list_reconciliation_reviews',fields:[['p_property','uuid']]},
  reconciliation_review_history:{fn:'hotel_reconciliation_review_history',fields:[['p_property','uuid'],['p_reference','text']]},
  record_reconciliation_review:{fn:'hotel_record_reconciliation_review',fields:[['p_property','uuid'],['p_review','uuid'],['p_reference','text'],['p_follow_up','boolean'],['p_note','close_reason']]},
  update_enquiry:{fn:'hotel_update_enquiry',fields:[['p_property','uuid'],['p_enquiry','uuid'],['p_status','enquiry_status'],['p_note','note'],['p_version','version']]},
  assign_event_enquiry:{fn:'hotel_assign_event_enquiry',fields:[['p_property','uuid'],['p_enquiry','uuid'],['p_assignee','uuid'],['p_version','version']]},
  create_service_resource:{fn:'hotel_create_service_resource',fields:[['p_property','uuid'],['p_department','service_department'],['p_name','name'],['p_party_limit','party_limit',true]]},
  create_service_slot:{fn:'hotel_create_service_slot',fields:[['p_property','uuid'],['p_resource','uuid'],['p_date','date'],['p_start','clock_time'],['p_end','clock_time'],['p_max_bookings','slot_count']]},
  confirm_service_booking:{fn:'hotel_confirm_service_booking',fields:[['p_property','uuid'],['p_enquiry','uuid'],['p_resource','uuid'],['p_slot','uuid'],['p_request_key','uuid'],['p_version','version']]},
  transition_service_booking:{fn:'hotel_transition_service_booking',fields:[['p_property','uuid'],['p_booking','uuid'],['p_status','service_booking_status'],['p_note','service_booking_note'],['p_version','version']]},
  deactivate_service_slot:{fn:'hotel_deactivate_service_slot',fields:[['p_property','uuid'],['p_slot','uuid'],['p_active','boolean'],['p_version','version']]},
  assign_service_enquiry:{fn:'hotel_assign_service_enquiry',fields:[['p_property','uuid'],['p_enquiry','uuid'],['p_assignee','uuid'],['p_version','version']]},
  assign_facility_enquiry:{fn:'hotel_assign_facility_enquiry',fields:[['p_property','uuid'],['p_enquiry','uuid'],['p_assignee','uuid'],['p_version','version']]},
  inspect_turnover:{fn:'hotel_inspect_turnover',fields:[['p_property','uuid'],['p_task','uuid'],['p_outcome','inspection_outcome'],['p_checklist','checklist'],['p_notes','inspection_note'],['p_version','version']]},
  assign_maintenance_issue:{fn:'hotel_assign_maintenance_issue',fields:[['p_property','uuid'],['p_issue','uuid'],['p_assignee','uuid',true],['p_version','version']]},
  update_maintenance_issue:{fn:'hotel_update_maintenance_issue',fields:[['p_property','uuid'],['p_issue','uuid'],['p_status','maintenance_status'],['p_note','maintenance_note'],['p_version','version']]},
  list_room_market_rates:{fn:'hotel_list_room_market_rates',fields:[['p_property','uuid'],['p_room_type','uuid']]},
  set_room_market_rate:{fn:'hotel_set_room_market_rate',fields:[['p_property','uuid'],['p_room_type','uuid'],['p_market','room_market'],['p_currency','room_currency'],['p_rate_minor','room_market_price']]},
  set_room_rate:{fn:'set_room_nightly_rate',fields:[['p_property','uuid'],['p_room_type','uuid'],['p_rate_minor','money']]},
  create_menu_item:{fn:'create_hotel_menu_item',fields:[['p_property','uuid'],['p_name','name'],['p_price_minor','money'],['p_tracks_ingredients','boolean']]},
  create_stock_item:{fn:'create_hotel_stock_item',fields:[['p_property','uuid'],['p_sku','text'],['p_name','name'],['p_unit','text'],['p_reorder_level','stock_level']]},
  save_menu_item:{fn:'hotel_save_menu_item',fields:[['p_property','uuid'],['p_item','uuid'],['p_name','name'],['p_price_minor','money'],['p_category','menu_category'],['p_description','menu_description'],['p_tracks_ingredients','boolean'],['p_active','boolean']]},
  set_recipe_ingredient:{fn:'set_hotel_recipe_ingredient',fields:[['p_property','uuid'],['p_menu_item','uuid'],['p_stock_item','uuid'],['p_quantity','quantity']]},
  submit_stock_count:{fn:'hotel_submit_stock_count',fields:[['p_property','uuid'],['p_item','uuid'],['p_counted','stock_count'],['p_note','close_reason'],['p_request_key','uuid']]},
  decide_stock_count:{fn:'hotel_decide_stock_count',fields:[['p_property','uuid'],['p_count','uuid'],['p_approve','boolean'],['p_note','close_reason'],['p_version','version']]},
  stock_adjustment:{fn:'record_stock_adjustment',fields:[['p_property','uuid'],['p_item','uuid'],['p_delta','delta'],['p_reason','reason'],['p_request_key','uuid']]},
  create_supplier:{fn:'create_hotel_supplier',fields:[['p_property','uuid'],['p_name','name'],['p_contact','contact',true],['p_request_key','uuid']]},
  create_purchase_order:{fn:'create_hotel_purchase_order',fields:[['p_property','uuid'],['p_supplier','uuid'],['p_lines','purchase_lines'],['p_request_key','uuid']]},
  submit_purchase_order:{fn:'submit_hotel_purchase_order',fields:[['p_property','uuid'],['p_order','uuid']]},
  approve_purchase_order:{fn:'approve_hotel_purchase_order',fields:[['p_property','uuid'],['p_order','uuid']]},
  receive_purchase_order:{fn:'receive_hotel_purchase_order',fields:[['p_property','uuid'],['p_order','uuid'],['p_lines','receipt_lines'],['p_request_key','uuid']]},
  cancel_draft_purchase_order:{fn:'cancel_draft_hotel_purchase_order',fields:[['p_property','uuid'],['p_order','uuid'],['p_reason','close_reason']]},
  close_purchase_order:{fn:'close_hotel_purchase_order',fields:[['p_property','uuid'],['p_order','uuid'],['p_reason','close_reason'],['p_version','version']]},
  open_restaurant_order:{fn:'open_restaurant_order',fields:[['p_property','uuid'],['p_table','uuid',true],['p_folio','uuid',true],['p_request_key','uuid']]},
  add_restaurant_item:{fn:'add_restaurant_item',fields:[['p_property','uuid'],['p_order','uuid'],['p_menu_item','uuid'],['p_quantity','quantity']]},
  create_restaurant_table:{fn:'create_hotel_restaurant_table',fields:[['p_property','uuid'],['p_label','text'],['p_seats','seats']]},
  assign_food_order:{fn:'hotel_assign_food_order',fields:[['p_property','uuid'],['p_reference','food_reference'],['p_assignee','uuid',true],['p_version','version']]},
  update_food_preparation:{fn:'hotel_update_food_preparation',fields:[['p_property','uuid'],['p_reference','food_reference'],['p_status','food_preparation'],['p_note','food_handoff_note'],['p_version','version']]},
  review_food_inventory:{fn:'hotel_review_food_inventory',fields:[['p_property','uuid'],['p_reference','food_reference'],['p_version','version'],['p_confirmed','boolean']]},
  update_food_handoff:{fn:'hotel_update_food_handoff',fields:[['p_property','uuid'],['p_reference','food_reference'],['p_status','food_handoff_status'],['p_note','food_handoff_note'],['p_version','version']]},
  update_turnover:{fn:'hotel_update_turnover',fields:[['p_property','uuid'],['p_task','uuid'],['p_status','turnover_status']]},
  assign_turnover:{fn:'hotel_assign_turnover',fields:[['p_property','uuid'],['p_task','uuid'],['p_assignee','uuid',true],['p_version','version']]},
  set_room_condition:{fn:'set_hotel_room_condition',fields:[['p_property','uuid'],['p_room','uuid'],['p_condition','condition']]},
  finalize_restaurant_order:{fn:'finalize_restaurant_order',fields:[['p_property','uuid'],['p_order','uuid']]}
};

export class ApiError extends Error {
  readonly statusCode:number;
  constructor(statusCode:number,message:string){super(message);this.statusCode=statusCode;this.name='ApiError';}
}
function onlyString(v: string | string[] | undefined): string | undefined {return Array.isArray(v)?undefined:v;}
function check(type:ParamType,value:unknown):unknown {
  if(type==='room_market'){
    if(typeof value!=='string'||(value!=='INTL'&&!/^[A-Z]{2}$/.test(value))||value==='NG')throw new ApiError(422,'Invalid pricing country');
    return value;
  }
  if(type==='room_currency'){
    if(value!=='NGN'&&value!=='USD')throw new ApiError(422,'Invalid room currency');
    return value;
  }
  if(type==='room_market_price'){
    if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>3333333333)throw new ApiError(422,'Invalid country room rate');
    return value;
  }
  if(type==='photo_caption'){
    if(typeof value!=='string'||value.length>120||/[\u0000-\u001f\u007f]/u.test(value))throw new ApiError(422,'Invalid photo caption');
    return value.trim();
  }
  if(type==='profile_version'){
    if(!Number.isSafeInteger(value)||Number(value)<0||Number(value)>=2147483646)throw new ApiError(422,'Invalid public profile version');
    return value;
  }
  if(type==='amenity_details'){
    if(!validAmenityDetails(value))throw new ApiError(422,'Invalid amenity details');
    return value;
  }
  if(type==='public_profile'){
    const max:Record<string,number>={name:140,description:1600,address:300,email:254,phone:25,logoPath:160,heroPath:160};
    if(!value||typeof value!=='object'||Array.isArray(value))throw new ApiError(422,'Invalid public property profile');
    const row=value as Record<string,unknown>;
    if(Object.hasOwn(row,'heroVideoPath'))max.heroVideoPath=160;
    const keys=[...Object.keys(max),'services'];
    if(Object.keys(row).length!==keys.length||keys.some(k=>!Object.hasOwn(row,k)))throw new ApiError(422,'Invalid public property profile');
    for(const [k,n] of Object.entries(max)){
      const v=row[k];if(typeof v!=='string'||v!==v.trim()||v.length>n||/[\u0000-\u001f\u007f]/u.test(v))throw new ApiError(422,'Invalid public property profile');
    }
    const services=row.services;
    if(String(row.name).length<2||(row.email!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(row.email)))||(row.phone!==''&&!/^[+0-9 ()-]{7,25}$/.test(String(row.phone)))||!Array.isArray(services)||new Set(services).size!==services.length||services.some(v=>!['dining','event','housekeeping','laundry','room_service','transport','concierge','facility_appointment'].includes(v)))throw new ApiError(422,'Invalid public property profile');
    return row;
  }
  if(type==='checklist'){
    const keys=['bathroom','linen','surfaces','amenities','safety'];
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>typeof (value as Record<string,unknown>)[k]!=='boolean'))throw new ApiError(422,'Complete the room inspection checklist');
    return value;
  }
  if(type==='inspection_note'||type==='maintenance_note'||type==='service_booking_note'){
    if(typeof value!=='string'||value.length>1000||value.includes('\u0000'))throw new ApiError(422,'Note is too long or invalid');
    return value.trim();
  }
  if(type==='food_handoff_note'){
    if(typeof value!=='string'||value.length>1000||value.includes('\u0000'))throw new ApiError(422,'Handoff note is too long or invalid');
    return value.trim();
  }
  if(type==='boolean'){if(typeof value!=='boolean')throw new ApiError(422,'Invalid boolean field');return value;}
  if(type==='purchase_lines'||type==='receipt_lines'){
    const receiving=type==='receipt_lines';
    if(!Array.isArray(value)||value.length<1||value.length>50)throw new ApiError(422,'Invalid inventory order lines');
    const seen=new Set<string>();
    return value.map(line=>{
      if(!line||typeof line!=='object'||Array.isArray(line))throw new ApiError(422,'Invalid inventory order line');
      const row=line as Record<string,unknown>,expected=receiving?['stock_item_id','quantity']:['stock_item_id','quantity','unit_cost_minor'];
      if(Object.keys(row).length!==expected.length||Object.keys(row).some(key=>!expected.includes(key)))throw new ApiError(422,'Invalid inventory order line');
      const item=check('uuid',row.stock_item_id) as string,quantity=row.quantity;
      if(seen.has(item)||typeof quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||quantity>1e8||Number(quantity.toFixed(3))!==quantity)throw new ApiError(422,'Invalid inventory order quantity');
      seen.add(item);
      if(receiving)return {stock_item_id:item,quantity};
      const cost=row.unit_cost_minor;
      if(!Number.isSafeInteger(cost)||Number(cost)<0||Number(cost)>9000000000000000)throw new ApiError(422,'Invalid inventory unit cost');
      return {stock_item_id:item,quantity,unit_cost_minor:cost};
    });
  }
  if(type==='policy_version'||type==='notice_minutes'||type==='response_minutes'||type==='refund_bps'){
    const limits={policy_version:[0,2147483645],notice_minutes:[0,525600],response_minutes:[1,10080],refund_bps:[0,10000]}[type];
    if(!Number.isSafeInteger(value)||Number(value)<limits[0]||Number(value)>limits[1])throw new ApiError(422,'Invalid reservation policy value');
    return value;
  }
  if(type==='version'){
    if(!Number.isSafeInteger(value)||Number(value)<1||Number(value)>2147483646)throw new ApiError(422,'Invalid record version');
    return value;
  }
  if(type==='party_limit'){
    if(!Number.isSafeInteger(value)||Number(value)<1||Number(value)>5000)throw new ApiError(422,'Invalid party capacity');
    return value;
  }
  if(type==='slot_count'){
    if(!Number.isSafeInteger(value)||Number(value)<1||Number(value)>100)throw new ApiError(422,'Invalid slot capacity');
    return value;
  }
  if(type==='service_department'){
    if(typeof value!=='string'||!['events','facilities','concierge','transport'].includes(value))throw new ApiError(422,'Invalid service department');
    return value;
  }
  if(type==='service_booking_status'){
    if(!['in_progress','exception','completed'].includes(String(value)))throw new ApiError(422,'Invalid arrangement status');
    return value;
  }
  if(type==='money'||type==='count'||type==='seats'){
    if(!Number.isSafeInteger(value)||Number(value)<0||(type==='count'&&(Number(value)<1||Number(value)>30))||(type==='seats'&&(Number(value)<1||Number(value)>40)))throw new ApiError(422,'Invalid amount or count');
    return value;
  }
  if(type==='quantity'||type==='stock_level'||type==='stock_count'||type==='delta'){
    if(typeof value!=='number'||!Number.isFinite(value)||Math.abs(value)>1e8||
      (type==='quantity'&&value<=0)||(type==='stock_level'&&value<0)||(type==='stock_count'&&value<0)||(type==='delta'&&value===0)||
      Number(value.toFixed(3))!==value)throw new ApiError(422,'Invalid quantity');
    return value;
  }
  if(typeof value!=='string')throw new ApiError(422,'Expected a text field');
  const s=value.trim();
  if(type==='uuid'&&!uuid.test(s))throw new ApiError(422,'Invalid identifier');
  if(type==='date'){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||Number.isNaN(Date.parse(s+'T00:00:00Z'))||
      new Date(s+'T00:00:00Z').toISOString().slice(0,10)!==s)throw new ApiError(422,'Invalid date');
  }
  if(type==='review_decision'&&!['published','rejected','hidden'].includes(s))throw new ApiError(422,'Invalid review decision');
  if(type==='name'&&!nameRe.test(s))throw new ApiError(422,'Invalid name');
  if(type==='contact'&&(s.length>240||s.includes('\u0000')))throw new ApiError(422,'Invalid supplier contact');
  if(type==='menu_category'&&(s.length<1||s.length>60))throw new ApiError(422,'Invalid menu category');
  if(type==='menu_description'&&(s.length>360||s.includes('\u0000')))throw new ApiError(422,'Invalid menu description');
  if(type==='text'&&(s.length<1||s.length>120))throw new ApiError(422,'Invalid text field');
  if(type==='note'&&(s.length>2000||s.includes('\u0000')))throw new ApiError(422,'Internal note is too long or invalid');
  if(type==='close_reason'&&(s.length<10||s.length>1000||s.includes('\u0000')))throw new ApiError(422,'Provide a reason between 10 and 1000 characters');
  if(type==='clock_time'&&!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(s))throw new ApiError(422,'Invalid arrival time');
  if(type==='change_kind'&&!['cancel','reschedule','no_show'].includes(s))throw new ApiError(422,'Invalid reservation change type');
  if(type==='close_status'&&!['cancelled','no_show'].includes(s))throw new ApiError(422,'Invalid closure status');
  if(type==='gallery_action'&&!['add','cover','remove','caption','move_up','move_down'].includes(s))throw new ApiError(422,'Invalid gallery operation');
  if(type==='catalog_kind'&&!['room-types','menu-items'].includes(s))throw new ApiError(422,'Invalid image category');
  if(type==='image_path'&&(s.length>240||!/^[0-9a-f-]{36}\/(?:room-types|menu-items)\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|jpeg|png|webp)$/.test(s)))throw new ApiError(422,'Invalid image reference');
  if(type==='food_reference'&&!/^food-[a-f0-9-]{36}$/.test(s))throw new ApiError(422,'Invalid food order reference');
  if(type==='food_preparation'&&!['preparing','ready','exception'].includes(s))throw new ApiError(422,'Invalid preparation status');
  if(type==='food_handoff_status'&&!['in_progress','exception'].includes(s))throw new ApiError(422,'Invalid food handoff status');
  if(type==='turnover_status'&&!['in_progress','completed'].includes(s))throw new ApiError(422,'Invalid housekeeping status');
  if(type==='inspection_outcome'&&!['passed','reclean','maintenance'].includes(s))throw new ApiError(422,'Invalid inspection result');
  if(type==='maintenance_status'&&!['in_progress','resolved'].includes(s))throw new ApiError(422,'Invalid maintenance status');
  if(type==='privacy_status'&&!['in_progress','completed','declined'].includes(s))throw new ApiError(422,'Invalid privacy request status');
  if(type==='enquiry_status'&&!['open','in_progress','resolved','cancelled'].includes(s))throw new ApiError(422,'Invalid enquiry status');
  if(type==='timezone'&&(s.length<2||s.length>80))throw new ApiError(422,'Invalid timezone');
  if(type==='role'&&!['manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'].includes(s))throw new ApiError(422,'Invalid role');
  if(type==='staff_role'&&!['manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'].includes(s))throw new ApiError(422,'Invalid staff role');
  if(type==='status'&&!['checked_in','checked_out','cancelled','no_show'].includes(s))throw new ApiError(422,'Invalid status');
  if(type==='reason'&&!['receipt','waste','adjustment','return'].includes(s))throw new ApiError(422,'Invalid reason');
  if(type==='condition'&&!['ready','dirty','cleaning','maintenance'].includes(s))throw new ApiError(422,'Invalid condition');
  if(type==='feature'&&!['reservations','restaurant','inventory','housekeeping','messaging','reporting'].includes(s))throw new ApiError(422,'Invalid feature');
  if(type==='email'&&(s.length>254||!/^\S+@\S+\.\S+$/.test(s)))throw new ApiError(422,'Invalid email');
  if(type==='phone'&&(s.length<7||s.length>25||!/^[+\d\s()\-]+$/.test(s)))throw new ApiError(422,'Invalid phone');
  return s;
}
export function validateAction(action:string,input:unknown):{fn:string;params:Record<string,unknown>}{
  if(!Object.hasOwn(actions,action))throw new ApiError(404,'Unknown action');
  const op=actions[action];
  if(typeof input!=='object'||!input||Array.isArray(input))throw new ApiError(400,'Expected a JSON object');
  const body=input as Record<string,unknown>;
  if(Object.keys(body).some(k=>!op.fields.some(([field])=>field===k)))throw new ApiError(422,'Unrecognized field');
  const params:Record<string,unknown>={};
  for(const [field,type,optional] of op.fields){
    if(body[field]===undefined||body[field]===null){
      if(!optional)throw new ApiError(422,'Missing '+field);
      if(Object.hasOwn(body,field))params[field]=null;
      continue;
    }
    params[field]=check(type,body[field]);
  }
  if(action==='manage_catalog_photo'){
    const operation=params.p_action;
    if(operation==='add'){
      const prefix=String(params.p_property).toLowerCase()+'/'+params.p_kind+'/'+String(params.p_entity).toLowerCase()+'/';
      if(typeof params.p_path!=='string'||!params.p_path.startsWith(prefix)||params.p_photo!=null)throw new ApiError(422,'Invalid photo destination');
    }else{
      if(!params.p_photo||params.p_path!=null)throw new ApiError(422,'Photo identifier required');
      if(operation==='caption'&&typeof params.p_caption!=='string')throw new ApiError(422,'Photo caption required');
      if(operation!=='caption'&&params.p_caption!=null)throw new ApiError(422,'Unexpected caption');
    }
  }
  if(action==='save_public_profile'||action==='save_public_profile_amenities'){
    const content=params.p_content as Record<string,unknown>;
    const prefix=String(params.p_property).toLowerCase()+'/property-media/';
    for(const field of ['logoPath','heroPath']){
      const path=String(content[field]);
      if(path!==''&&(!path.startsWith(prefix)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp)$/.test(path.slice(prefix.length))))throw new ApiError(422,'Invalid property image reference');
    }
    if(Object.hasOwn(content,'heroVideoPath')){
      const path=String(content.heroVideoPath),videoPrefix=String(params.p_property).toLowerCase()+'/property-video/';
      if(path!==''&&(!path.startsWith(videoPrefix)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(mp4|webm)$/.test(path.slice(videoPrefix.length))))throw new ApiError(422,'Invalid property video reference');
    }
  }
  if(action==='stock_adjustment' &&((params.p_reason==='waste'&&Number(params.p_delta)>=0)||(['receipt','return'].includes(String(params.p_reason))&&Number(params.p_delta)<=0)))throw new ApiError(422,'Movement quantity has the wrong sign');
  if(action==='close_reservation'||(action==='change_reservation'&&['cancelled','no_show'].includes(String(params.p_status))))throw new ApiError(409,'Hotel approval request required for reservation change');
  if(action==='request_reservation_change'){
    const start=params.p_replacement_check_in,end=params.p_replacement_check_out;
    if(params.p_kind==='reschedule'){
      if(typeof start!=='string'||typeof end!=='string'||end<=start||(Date.parse(end)-Date.parse(start))/86400000>30)throw new ApiError(422,'Choose valid replacement dates (up to 30 nights)');
    }else if(start!=null||end!=null)throw new ApiError(422,'Replacement dates are only allowed for rescheduling');
  }
  if(action==='review_food_inventory'&&params.p_confirmed!==true)throw new ApiError(422,'Explicit inventory review confirmation is required');
  if(['update_food_handoff','update_food_preparation'].includes(action)&&params.p_status==='exception'&&String(params.p_note).trim().length<10)throw new ApiError(422,'Describe the delivery issue in at least 10 characters');
  if(action==='create_reservation'&&String(params.p_check_out)<=String(params.p_check_in))throw new ApiError(422,'Departure must follow arrival');
  return {fn:op.fn,params};
}
function readBody(req:Incoming):unknown{
  const raw=req.body;
  if(typeof raw==='string'){
    if(raw.length>16000)throw new ApiError(413,'Request too large');
    try{return JSON.parse(raw);}catch{throw new ApiError(400,'Invalid JSON');}
  }
  if(raw&&JSON.stringify(raw).length>16000)throw new ApiError(413,'Request too large');
  return raw;
}
function apiConfig(env:Record<string,string|undefined>):{url:string;key:string}{
  const url=(env.SUPABASE_URL||env.NEXT_PUBLIC_SUPABASE_URL)?.replace(/\/$/,'');
  const key=env.SUPABASE_PUBLISHABLE_KEY||env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY||env.SUPABASE_ANON_KEY;
  if(!url||!key||!/^https:\/\/[^/]+$/.test(url))throw new ApiError(503,'Hotel OS database is not configured');
  return {url,key};
}
function safeDatabaseError(code:string|undefined,message:string|undefined,status:number):ApiError{
  if(code==='42501'||status===401||status===403)return new ApiError(403,'Not authorized for this operation');
  if(code==='40001')return new ApiError(409,'This record changed. Refresh before saving.');
  if(code==='23505'||code==='23P01')return new ApiError(409,'A conflicting record already exists');
  const known=['Invalid country room rate','Country already has a different booking currency','Unsupported property currency','Invalid public property profile','Property image upload not found','Invalid service resource','Invalid availability slot','Service resource unavailable','Availability overlaps an existing slot','An event venue can have only one booking per slot','Resource unavailable for this department','Selected availability does not match this request','This enquiry already has a confirmed arrangement','A confirmed arrangement needs manager review before the enquiry can be cancelled','Invalid arrangement update','Invalid arrangement transition','No available room for these dates','Guest not found','Room type not found',
    'Room is not ready','Invalid status transition','Invalid stay dates','Room-service folio is not checked in',
    'Insufficient stock','Insufficient ingredient stock','Recipe missing for a stock-tracked item',
    'Order is not open','Restaurant disabled','Reservations disabled','Inventory disabled','Required stock item unavailable','Invalid day close review','Close the day after it ends in the hotel time zone',
    'Reservation not found','Menu item not found','Unknown feature','Cannot finalize this order','Order has no items','Invalid report date',
    'Cannot mark no-show before check-in date','Please record a reason (at least 10 characters)',
    'Invalid image reference','Image upload not found','Catalog item not found',
    'Invalid reservation policy','Invalid reservation change request','Only a confirmed reservation in a supported currency can be changed',
    'No original policy snapshot; manual review required','Outside the original reservation change window',
    'Cannot request no-show before scheduled arrival','Invalid replacement stay','Replacement quote unavailable',
    'Invalid reservation decision','Reservation change request not found','Invalid property currency',
    'Invalid supplier details','Supplier not found','Invalid purchase order','Invalid purchase order line',
    'Conflicting supplier request key','Conflicting purchase order request key','Conflicting delivery receipt request key',
    'Duplicate stock item line','Invalid purchase order quantity or cost','Stock item not found',
    'Invalid delivery receipt','Invalid delivery receipt line','Duplicate delivery line','Purchase order not found',
    'Purchase order cannot be submitted','Purchase order is not awaiting manager approval','Purchase order is not receiving deliveries','Delivery exceeds outstanding quantity',
    'Only an unsent draft order may be cancelled','Purchase order cannot be closed','Conflicting purchase closure reason','Movement quantity has the wrong sign','Provide a cancellation reason','Housekeeping disabled',
    'Housekeeping staff member unavailable','Turnover unavailable','Turnover unavailable for assignment',
    'Invalid food handoff update','Invalid preparation transition','Order is not available for preparation','Paid food order unavailable','Food order requires payment review','Restaurant staff member unavailable','Food service already attended','Invalid food workflow version','Order is not available for handoff','Invalid food handoff transition','Invalid shift handoff','A vehicle can have only one trip per slot',
    'Invalid reconciliation review','Payment reference unavailable for review'];
  if(message&&known.includes(message))return new ApiError(message.startsWith('No available')?409:422,message);
  return new ApiError(status>=400&&status<500?422:502,'Unable to complete the requested operation');
}
function jsonHeaders(key:string,token:string):Record<string,string>{
  return {apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json','Accept':'application/json'};
}

export async function handleOperations(req:Incoming,res:Outgoing,env:Record<string,string|undefined>,request:Fetcher=fetch):Promise<void>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  try {
    const method=req.method?.toUpperCase();
    if(method!=='GET'&&method!=='POST'){
      res.setHeader('Allow','GET, POST');throw new ApiError(405,'Method not allowed');
    }
    const token=onlyString(req.headers.authorization)?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if(!token)throw new ApiError(401,'Authentication required');
    const {url,key}=apiConfig(env);
    const userResponse=await request(url+'/auth/v1/user',{headers:jsonHeaders(key,token),signal:AbortSignal.timeout(10000)});
    if(!userResponse.ok)throw new ApiError(401,'Invalid session');
    const user=await userResponse.json() as {id?:string};
    if(!user.id||!uuid.test(user.id))throw new ApiError(401,'Invalid session');
    if(method==='GET'){
      const resource=onlyString(req.query?.resource);
      if(!resource||!resources.has(resource)||!keyRe.test(resource))throw new ApiError(404,'Unknown resource');
      const property=onlyString(req.query?.property_id);
      if(resource!=='properties'&&(!property||!uuid.test(property)))throw new ApiError(422,'Property identifier required');
      const limitRaw=onlyString(req.query?.limit);
      const limit=limitRaw===undefined?50:Number(limitRaw);
      if(!Number.isInteger(limit)||limit<1||limit>100)throw new ApiError(422,'Invalid limit');
      const projection:Record<string,string>={
        catalog_photos:'id,property_id,kind,entity_id,path,caption,position',
        hotel_guest_reviews:'id,property_id,rating,comment,status,version,created_at,published_at',
        suppliers:'id,name,contact',
        purchase_orders:'id,supplier_id,status,created_at,version,closure_reason,closed_at',
        purchase_order_lines:'purchase_order_id,stock_item_id,quantity,received_quantity,unit_cost_minor',
        purchase_order_receipts:'id,purchase_order_id,request_key,created_at',
        purchase_order_receipt_lines:'receipt_id,purchase_order_id,stock_item_id,quantity,unit_cost_minor',
        audit_events:'id,property_id,actor_user_id,action,entity_type,entity_id,created_at'
      };
      const inventorySort:Record<string,string>={hotel_guest_reviews:'created_at.desc,id.desc',suppliers:'id.asc',stock_items:'id.asc',stock_balances:'stock_item_id.asc',purchase_orders:'created_at.desc,id.desc',purchase_order_lines:'purchase_order_id.asc,stock_item_id.asc',purchase_order_receipts:'created_at.desc,id.desc',purchase_order_receipt_lines:'receipt_id.asc,stock_item_id.asc',stock_counts:'created_at.desc,id.desc',stock_movements:'created_at.desc,id.desc'};
      const offsetRaw=onlyString(req.query?.offset);
      if(req.query?.offset!==undefined&&(!Object.hasOwn(inventorySort,resource)||!offsetRaw||!/^\d{1,5}$/.test(offsetRaw)||Number(offsetRaw)>10000))throw new ApiError(422,'Invalid inventory page offset');
      const params=new URLSearchParams({select:projection[resource]||'*',limit:String(limit)});
      if(offsetRaw!==undefined){params.set('offset',offsetRaw);params.set('order',inventorySort[resource]);}
      if(req.query?.item!==undefined){const item=onlyString(req.query.item);if(!['stock_movements','stock_counts'].includes(resource)||!item||!uuid.test(item))throw new ApiError(422,'Invalid stock item filter');params.set('stock_item_id','eq.'+item);}

      if(resource!=='properties')params.set('property_id','eq.'+property);
      if(resource==='catalog_photos'){
        const kind=onlyString(req.query?.catalog_kind),entity=onlyString(req.query?.entity_id);
        if(!kind||!['room-types','menu-items'].includes(kind)||!entity||!uuid.test(entity))throw new ApiError(422,'Select a catalog item');
        params.set('kind','eq.'+kind);params.set('entity_id','eq.'+entity);params.set('order','position.asc,id.asc');params.set('limit','8');
      }
      if(resource==='hotel_guest_reviews'){
        const state=onlyString(req.query?.state)??'pending';
        if(!['pending','published','rejected','hidden','withdrawn'].includes(state))throw new ApiError(422,'Choose a review state');
        params.set('status','eq.'+state);params.set('order','created_at.desc,id.desc');
      }
      if(resource==='guest_enquiries'||resource==='reservations'||resource==='reservation_change_requests'||resource==='audit_events'||(resource==='stock_counts'&&offsetRaw===undefined))params.set('order','created_at.desc');
      if(resource==='housekeeping_tasks'&&req.query?.lane!==undefined){
        const lane=onlyString(req.query.lane);
        if(lane==='turnover')params.set('or','(reservation_id.is.null,status.in.(pending,in_progress))');
        else if(lane==='inspection'){params.set('status','eq.completed');params.set('inspection_status','eq.pending');params.set('reservation_id','not.is.null');}
        else throw new ApiError(422,'Invalid housekeeping lane');
        params.set('order','created_at.desc');
      }
      if(resource==='guest_requests'&&req.query?.lane!==undefined){
        if(req.query.lane!=='stay_handoff')throw new ApiError(422,'Invalid guest request lane');
        params.set('category','in.(arrival_handoff,departure_handoff)');
        params.set('status','eq.open');
        params.set('order','created_at.desc');
      }
      if(resource==='guest_enquiries'&&req.query?.reference!==undefined){
        const reference=onlyString(req.query.reference);
        if(!reference||!/^HREQ-[A-F0-9]{16}$/.test(reference))throw new ApiError(422,'Invalid guest request reference');
        params.set('reference','eq.'+reference);
      }
      if(resource==='reservation_change_policies')params.set('order','version.desc');
      if(resource==='stock_counts'||resource==='reservation_change_requests'){
        const state=onlyString(req.query?.state);
        if(req.query?.state!==undefined){
          const allowed=resource==='stock_counts'?['pending','approved','rejected','stale']:['pending','executed','declined','expired','review_required'];
          if(!state||!allowed.includes(state))throw new ApiError(422,'Invalid '+(resource==='stock_counts'?'stock count':'reservation request')+' state');
        }
        if(state)params.set('status','eq.'+state);
      }
      const upstream=await request(url+'/rest/v1/'+resource+'?'+params,{headers:jsonHeaders(key,token),signal:AbortSignal.timeout(10000)});
      if(!upstream.ok){const error=await upstream.json().catch(()=>({}));throw safeDatabaseError(error.code,error.message,upstream.status);}
      res.status(200).json({data:await upstream.json()});return;
    }
    const action=onlyString(req.query?.action);
    if(!action)throw new ApiError(404,'Unknown action');
    const {fn,params}=validateAction(action,readBody(req));
    const upstream=await request(url+'/rest/v1/rpc/'+fn,{method:'POST',headers:jsonHeaders(key,token),body:JSON.stringify(params),signal:AbortSignal.timeout(15000)});
    if(!upstream.ok){const error=await upstream.json().catch(()=>({}));throw safeDatabaseError(error.code,error.message,upstream.status);}
    const responseText=await upstream.text();let result:unknown=null;
    if(responseText){try{result=JSON.parse(responseText);}catch{throw new ApiError(502,'Unexpected backend response');}}
    res.status(200).json({data:result});
  }catch(e){
    const error=e instanceof ApiError?e:new ApiError(502,'Backend is temporarily unavailable');
    res.status(error.statusCode).json({error:error.message});
  }
}
