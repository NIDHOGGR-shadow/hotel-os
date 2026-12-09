import test from 'node:test';
import assert from 'node:assert/strict';
import {runAcceptanceSql} from './support/hosted-postgres.mjs';
import {randomUUID} from 'node:crypto';

const run=runAcceptanceSql;
const asService=sql=>run('set role service_role; '+sql);
const asStaff=(actor,sql)=>run("set role authenticated; select set_config('request.jwt.claim.sub','"+actor+"',false); "+sql).then(s=>s.split('\n').slice(1).join('\n'));
const ref=()=>'hotel-'+randomUUID();
async function seed(count=1){
 const p=randomUUID(),t=randomUUID();
 await run("insert into public.properties(id,name) values ('"+p+"','CI test hotel'); insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ('"+t+"','"+p+"','CI rooms',2,75000); "+Array.from({length:count},(_,i)=>"insert into public.rooms(property_id,room_type_id,room_number) values ('"+p+"','"+t+"','"+(101+i)+"');").join(' '));
 return {p,t};
}
function allocate({p,t},reference,rate=75000){
 return asService("select reference||':'||amount_minor||':'||currency from public.hotel_create_quoted_checkout('"+p+"','"+t+"',current_date+1,current_date+3,2,'CI Guest','ci@example.invalid','', '"+reference+"',"+rate+");");
}
async function outcomes(tasks,successCount){
 const results=await Promise.allSettled(tasks);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,successCount,JSON.stringify(results.map(x=>x.status==='rejected'?String(x.reason.stderr||x.reason):x.value)));
 for(const x of results.filter(x=>x.status==='rejected'))assert.match(String(x.reason.stderr||x.reason),/23505|23P01|P0001|No available room for these dates/);
}
const complete=(reference,amount=150000,currency='NGN')=>asService("select public.hotel_complete_checkout('"+reference+"',"+amount+",'"+currency+"');");
// A successful provider observation must be durably recorded before settlement.
const recordCharge=reference=>run("insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','"+(BigInt('0x'+randomUUID().replaceAll('-','').slice(0,15))+1000n)+"',150000,'NGN','test',now())");

test('PostgreSQL fixture is isolated; anonymous role cannot call privileged payment RPCs',async()=>{
 assert.equal(await run('select current_database()'),'hotel_os_ci');
 assert.equal(await run("select has_function_privilege('anon','public.hotel_create_quoted_checkout(uuid,uuid,date,date,integer,text,text,text,text,bigint)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('authenticated','public.hotel_complete_checkout(text,bigint,text)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_complete_checkout(text,bigint,text)','EXECUTE')"),'t');
});
test('B02 stale quote atomically rolls back allocation before creating a guest',async()=>{
 const x=await seed();
 await assert.rejects(allocate(x,ref(),74000),e=>/Room price changed/.test(e.stderr||''));
 assert.equal(await run("select count(*) from public.guests where property_id='"+x.p+"'"),'0');
 assert.equal(await run("select count(*) from public.hotel_checkout_sessions where property_id='"+x.p+"'"),'0');
});
test('B03 16 simultaneous requests with one reference cannot create duplicate holds',async()=>{
 const x=await seed(3),reference=ref();
 await outcomes(Array.from({length:16},()=>allocate(x,reference)),1);
 assert.equal(await run("select count(*) from public.hotel_checkout_sessions where property_id='"+x.p+"'"),'1');
 assert.equal(await run("select count(*) from public.reservations where property_id='"+x.p+"'"),'1');
 assert.equal(await run("select count(*) from public.guests where property_id='"+x.p+"'"),'1');
});
test('B03 16 distinct references competing for one room cannot double book',async()=>{
 const x=await seed();
 await outcomes(Array.from({length:16},()=>allocate(x,ref())),1);
 assert.equal(await run("select count(*) from public.reservations where property_id='"+x.p+"' and status='payment_pending'"),'1');
 assert.equal(await run("select count(*) from public.hotel_checkout_sessions where property_id='"+x.p+"'"),'1');
});
test('Simultaneous bookings fill distinct rooms up to the room type capacity',async()=>{
 const x=await seed(3);
 await outcomes(Array.from({length:16},()=>allocate(x,ref())),3);
 assert.equal(await run("select count(*)||':'||count(distinct room_id) from public.reservations where property_id='"+x.p+"' and status='payment_pending'"),'3:3');
 assert.equal(await run("select count(*) from public.hotel_checkout_sessions where property_id='"+x.p+"'"),'3');
});
test('B07 wrong amount and currency leave the original reservation pending',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await assert.rejects(complete(reference,1),e=>/Payment amount does not match reservation/.test(e.stderr||''));
 await assert.rejects(complete(reference,150000,'USD'),e=>/Payment amount does not match reservation/.test(e.stderr||''));
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'pending');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B08 20 concurrent verified settlement calls create exactly one payment and folio',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await recordCharge(reference);
 const result=await Promise.all(Array.from({length:20},()=>complete(reference)));
 assert.ok(result.every(x=>x==='confirmed'));
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'verified');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"' and amount_minor=150000"),'1');
 assert.equal(await run("select count(*) from public.folios where property_id='"+x.p+"'"),'1');
 assert.equal(await run("select kind||':'||count(*) from public.folio_entries where property_id='"+x.p+"' group by kind order by kind"),'payment:1\nroom_charge:1');
});
test('Finance review is property-scoped, audited, and does not change a payment',async()=>{
 const x=await seed(),reference=ref(),accountant=randomUUID(),desk=randomUUID(),review=randomUUID();
 await allocate(x,reference);
 await run("insert into auth.users(id) values ('"+accountant+"'),('"+desk+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+accountant+"','accountant'),('"+x.p+"','"+desk+"','front_desk')");
 const record=(actor,note='Check the settlement report tomorrow.')=>asStaff(actor,
  "select public.hotel_record_reconciliation_review('"+x.p+"','"+review+"','"+reference+"',true,'"+note+"')");
 await assert.rejects(record(desk),error=>/42501/.test(error.stderr||''));
 const first=JSON.parse(await record(accountant));
 assert.equal(first.disposition,'follow_up');
 assert.deepEqual(JSON.parse(await record(accountant)),first);
 await assert.rejects(record(accountant,'A different review for the same key.'),error=>/23505/.test(error.stderr||''));
 assert.deepEqual(JSON.parse(await asStaff(accountant,"select public.hotel_list_reconciliation_reviews('"+x.p+"')")),[first]);
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'pending');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='finance.reconciliation_reviewed'"),'1');
});
test('B05 late payment after expiry cannot reacquire a cancelled stay',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await recordCharge(reference);
 await run("update public.hotel_checkout_sessions set expires_at=now()-interval '1 second' where reference='"+reference+"'");
 assert.equal(await asService("select public.hotel_expire_checkout_holds('"+x.p+"',100)"),'1');
 assert.equal(await complete(reference),'manual_review');
 assert.equal(await run("select status from public.reservations where property_id='"+x.p+"'"),'cancelled');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B05 expiry and late settlement racing cannot confirm an expired hold',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await recordCharge(reference);
 await run("update public.hotel_checkout_sessions set expires_at=now()-interval '1 second' where reference='"+reference+"'");
 const results=await Promise.all([asService("select public.hotel_expire_checkout_holds('"+x.p+"',100)"),complete(reference)]);
 assert.equal(results[1],'manual_review');
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'manual_review');
 assert.equal(await run("select status from public.reservations where property_id='"+x.p+"'"),'cancelled');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B08 and B09 PostgreSQL conditional paid update and unique redemption each admit one winner',async()=>{
 const x=await seed(),item=randomUUID(),staff=randomUUID(),reference='food-'+randomUUID();
 await run("insert into auth.users(id) values ('"+staff+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+staff+"','restaurant'); insert into public.menu_items(id,property_id,name,price_minor) values ('"+item+"','"+x.p+"','CI food',30000); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values ('"+reference+"','"+x.p+"','"+item+"','CI food',1,30000,'ci@example.invalid','room','101');");
 await run("insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','123',30000,'NGN','live',now())");
 const updates=await Promise.all(Array.from({length:16},()=>asService("update public.hotel_food_purchases set paid_at=(select paid_at from public.paystack_verified_charges where reference='"+reference+"') where property_id='"+x.p+"' and reference='"+reference+"' and amount_minor=30000 and paid_at is null returning reference;")));
 assert.equal(updates.filter(x=>x===reference).length,1);
 assert.equal(await asStaff(staff,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','preparing','',1)"),'preparing');
 assert.equal(await asStaff(staff,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','ready','',2)"),'ready');
 assert.equal(await asStaff(staff,"select public.hotel_update_food_handoff('"+x.p+"','"+reference+"','in_progress','',3)"),'in_progress');
 const redemptions=await Promise.all(Array.from({length:16},()=>asService("select public.hotel_redeem_food_attendance('"+x.p+"','"+reference+"','"+staff+"',4)->>'reference';")));
 assert.equal(redemptions.filter(x=>x===reference).length,1);
 assert.equal(await run("select count(*) from public.hotel_receipt_redemptions where reference='"+reference+"'"),'1');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='payment.fulfillment.claimed' and details->>'reference'='"+reference+"'"),'1');
});

test('Dining delivery handoff reports and resumes exceptions; only receipt redemption marks delivery complete',async()=>{
 const x=await seed(),manager=randomUUID(),restaurant=randomUUID(),desk=randomUUID(),accountant=randomUUID(),item=randomUUID(),reference='food-'+randomUUID();
 await run("insert into auth.users(id) values ('"+[manager,restaurant,desk,accountant].join("'),('")+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+manager+"','manager'),('"+x.p+"','"+restaurant+"','restaurant'),('"+x.p+"','"+desk+"','front_desk'),('"+x.p+"','"+accountant+"','accountant'); insert into public.menu_items(id,property_id,name,price_minor) values ('"+item+"','"+x.p+"','CI handoff meal',30000); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label,paid_at,preparation_status) values ('"+reference+"','"+x.p+"','"+item+"','CI handoff meal',1,30000,'ci@example.invalid','room','101',now(),'ready'); insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','"+randomUUID()+"',30000,'NGN','live',now());");
 const update=(actor,status,note,version)=>asStaff(actor,"select public.hotel_update_food_handoff('"+x.p+"','"+reference+"','"+status+"','"+note.replaceAll("'","''")+"',"+version+")");
 await assert.rejects(update(desk,'in_progress','',1),e=>/42501/.test(e.stderr||''));
 await assert.rejects(update(restaurant,'exception','Too short',1),e=>/22023/.test(e.stderr||''));
 assert.equal(await update(restaurant,'in_progress','',1),'in_progress');
 await assert.rejects(update(manager,'in_progress','',1),e=>/40001/.test(e.stderr||''));
 assert.equal(await update(restaurant,'exception','Guest not reachable at room 101',2),'exception');
 assert.equal(await run("select handoff_status from public.hotel_food_purchases where reference='"+reference+"'"),'exception');
 assert.equal(await update(manager,'in_progress','',3),'in_progress');
 assert.equal(await run("select handoff_issue_note from public.hotel_food_purchases where reference='"+reference+"'"),'Guest not reachable at room 101');
 assert.equal(await asService("select public.hotel_redeem_food_attendance('"+x.p+"','"+reference+"','"+restaurant+"',4)->>'reference'"),reference);
 assert.equal(await run("select handoff_status from public.hotel_food_purchases where reference='"+reference+"'"),'delivered');
 assert.equal(await run("select string_agg(status,',' order by created_at,id) from public.hotel_food_handoff_events where reference='"+reference+"'"),'in_progress,exception,in_progress,delivered');
 assert.equal(await run("select count(*) from public.paystack_verified_charges where reference='"+reference+"'"),'1');
 await assert.rejects(update(manager,'exception','Delivery requires another attempt',4),e=>/Order is not available for handoff/.test(e.stderr||''));
});

test('B09/B10 real PostgreSQL shared terminal action ID permits only one competing refund or fulfillment claim',async()=>{
 const x=await seed(),actor=randomUUID(),id=randomUUID(),reference=ref();
 await run("insert into auth.users(id) values ('"+actor+"')");
 const tasks=Array.from({length:20},(_,i)=>asService("insert into public.audit_events(id,property_id,actor_user_id,action,entity_type,details) values ('"+id+"','"+x.p+"','"+actor+"','"+(i%2?'payment.refund.dispatch_claimed':'payment.fulfillment.claimed')+"','payment',jsonb_build_object('reference','"+reference+"')) on conflict(id) do nothing returning action;"));
 const results=await Promise.all(tasks);
 assert.equal(results.filter(Boolean).length,1);
 assert.equal(await run("select count(*) from public.audit_events where id='"+id+"'"),'1');
 assert.equal(await run("select has_table_privilege('authenticated','public.audit_events','INSERT')"),'f');
 assert.equal(await run("select has_table_privilege('anon','public.audit_events','INSERT')"),'f');
});

test('Inventory stock movement request keys serialize concurrency and bind actor and payload',async()=>{
 const x=await seed(),owner=randomUUID(),inventory=randomUUID(),desk=randomUUID(),item=randomUUID(),key=randomUUID();
 await run("insert into auth.users(id) values ('"+owner+"'),('"+inventory+"'),('"+desk+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+owner+"','owner'),('"+x.p+"','"+inventory+"','inventory'),('"+x.p+"','"+desk+"','front_desk'); insert into public.property_features(property_id,feature) values ('"+x.p+"','inventory'); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+item+"','"+x.p+"','SKU-1','Soap','piece',2)");
 const record=(actor,delta=12,reason='receipt',request=key)=>asStaff(actor,"select public.record_stock_adjustment('"+x.p+"','"+item+"',"+delta+",'"+reason+"','"+request+"')");
 const results=await Promise.all(Array.from({length:16},()=>record(inventory)));
 assert.equal(new Set(results).size,1);
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and request_key='"+key+"'"),'1');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'12.000');
 await assert.rejects(record(inventory,13),e=>/23505/.test(e.stderr||''));
 await assert.rejects(record(owner),e=>/23505/.test(e.stderr||''));
 await assert.rejects(record(desk,1,'receipt',randomUUID()),e=>/42501/.test(e.stderr||''));
 await assert.rejects(record(inventory,-13,'waste',randomUUID()),e=>/22023/.test(e.stderr||''));
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'1');
});

test('Inventory physical counts require independent approval and become stale when the ledger changes',async()=>{
 const x=await seed(),owner=randomUUID(),inventory=randomUUID(),desk=randomUUID(),item=randomUUID(),initialKey=randomUUID(),countId=randomUUID();
 await run("insert into auth.users(id) values ('"+owner+"'),('"+inventory+"'),('"+desk+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+owner+"','owner'),('"+x.p+"','"+inventory+"','inventory'),('"+x.p+"','"+desk+"','front_desk'); insert into public.property_features(property_id,feature) values ('"+x.p+"','inventory'); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+item+"','"+x.p+"','COUNT-1','Towels','piece',2)");
 await asStaff(owner,"select public.record_stock_adjustment('"+x.p+"','"+item+"',10,'receipt','"+initialKey+"')");
 const submit="select public.hotel_submit_stock_count('"+x.p+"','"+item+"',8,'Counted shelf A after receiving delivery','"+countId+"')";
 assert.equal(await asStaff(inventory,submit),countId);
 assert.equal(await asStaff(inventory,submit),countId);
 assert.equal(await run("select expected_quantity||':'||counted_quantity||':'||variance||':'||status from public.stock_counts where property_id='"+x.p+"' and id='"+countId+"'"),'10.000:8.000:-2.000:pending');
 await assert.rejects(asStaff(inventory,"select public.hotel_decide_stock_count('"+x.p+"','"+countId+"',true,'Looks good manager approved',1)"),e=>/42501/.test(e.stderr||''));
 await assert.rejects(asStaff(inventory,"select public.record_stock_adjustment('"+x.p+"','"+item+"',-2,'adjustment','"+randomUUID()+"')"),e=>/42501/.test(e.stderr||''));
 const approve="select public.hotel_decide_stock_count('"+x.p+"','"+countId+"',true,'Variance checked against shelf log',1)";
 assert.equal(await asStaff(owner,approve),'approved');
 assert.equal(await asStaff(owner,approve),'approved');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'8.000');
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"' and request_key='"+countId+"'"),'1');
 assert.equal(await asStaff(desk,"select count(*) from public.stock_counts where property_id='"+x.p+"'"),'0');

 const staleId=randomUUID(),staleKey=randomUUID();
 assert.equal(await asStaff(inventory,"select public.hotel_submit_stock_count('"+x.p+"','"+item+"',6,'Second count before stock receipt','"+staleId+"')"),staleId);
 await asStaff(owner,"select public.record_stock_adjustment('"+x.p+"','"+item+"',1,'receipt','"+staleKey+"')");
 assert.equal(await asStaff(owner,"select public.hotel_decide_stock_count('"+x.p+"','"+staleId+"',true,'Review found a new receipt posted',1)"),'stale');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'9.000');
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and request_key='"+staleId+"'"),'0');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action in ('stock.count_submitted','stock.count_decided')"),'4');
});

test('Inventory purchase order approvals and receipts are idempotent, atomic, audited and property scoped',async()=>{
 const x=await seed(),other=await seed(),inventory=randomUUID(),owner=randomUUID(),manager=randomUUID(),desk=randomUUID(),otherInventory=randomUUID(),item=randomUUID(),supplierKey=randomUUID(),orderKey=randomUUID();
 await run("insert into auth.users(id) values ('"+inventory+"'),('"+owner+"'),('"+manager+"'),('"+desk+"'),('"+otherInventory+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+inventory+"','inventory'),('"+x.p+"','"+owner+"','owner'),('"+x.p+"','"+manager+"','manager'),('"+x.p+"','"+desk+"','front_desk'),('"+other.p+"','"+otherInventory+"','inventory'); insert into public.property_features(property_id,feature) values ('"+x.p+"','inventory'),('"+other.p+"','inventory'); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+item+"','"+x.p+"','PO-1','Towels','piece',2)");
 const supplierSql="select public.create_hotel_supplier('"+x.p+"','Lagos Linen','orders@example.invalid','"+supplierKey+"')";
 const suppliers=await Promise.all(Array.from({length:12},()=>asStaff(inventory,supplierSql)));
 assert.equal(new Set(suppliers).size,1);const supplier=suppliers[0];
 const createSql="select public.create_hotel_purchase_order('"+x.p+"','"+supplier+"','[{\"stock_item_id\":\""+item+"\",\"quantity\":10,\"unit_cost_minor\":2500}]'::jsonb,'"+orderKey+"')";
 const orders=await Promise.all(Array.from({length:12},()=>asStaff(inventory,createSql)));
 assert.equal(new Set(orders).size,1);const order=orders[0];
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+order+"'"),'draft');
 assert.equal(await run("select count(*) from public.purchase_order_lines where property_id='"+x.p+"' and purchase_order_id='"+order+"'"),'1');
 await assert.rejects(asStaff(inventory,createSql.replace('quantity":10','quantity":11')),e=>/23505/.test(e.stderr||''));
 await assert.rejects(asStaff(otherInventory,"select public.create_hotel_purchase_order('"+other.p+"','"+supplier+"','[{\"stock_item_id\":\""+item+"\",\"quantity\":10,\"unit_cost_minor\":2500}]'::jsonb,'"+randomUUID()+"')"),e=>/Supplier not found/.test(e.stderr||''));
 await assert.rejects(asStaff(desk,"select public.submit_hotel_purchase_order('"+x.p+"','"+order+"')"),e=>/42501/.test(e.stderr||''));
 await Promise.all(Array.from({length:12},()=>asStaff(inventory,"select public.submit_hotel_purchase_order('"+x.p+"','"+order+"')")));
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+order+"'"),'pending_approval');
 await assert.rejects(asStaff(inventory,"select public.approve_hotel_purchase_order('"+x.p+"','"+order+"')"),e=>/42501/.test(e.stderr||''));
 await assert.rejects(asStaff(desk,"select public.approve_hotel_purchase_order('"+x.p+"','"+order+"')"),e=>/42501/.test(e.stderr||''));
 await Promise.all(Array.from({length:12},()=>asStaff(manager,"select public.approve_hotel_purchase_order('"+x.p+"','"+order+"')")));
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+order+"'"),'submitted');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='inventory.purchase_order_approved' and entity_id='"+order+"'"),'1');
 const receiptKey=randomUUID(),partial="[{\"stock_item_id\":\""+item+"\",\"quantity\":3}]";
 const receiveSql="select public.receive_hotel_purchase_order('"+x.p+"','"+order+"','"+partial+"'::jsonb,'"+receiptKey+"')";
 await assert.rejects(asStaff(desk,receiveSql),e=>/42501/.test(e.stderr||''));
 const receipts=await Promise.all(Array.from({length:16},()=>asStaff(inventory,receiveSql)));
 assert.equal(new Set(receipts).size,1);
 assert.equal(await run("select received_quantity from public.purchase_order_lines where property_id='"+x.p+"' and purchase_order_id='"+order+"' and stock_item_id='"+item+"'"),'3.000');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"' and source_type='purchase_order_receipt'"),'3.000');
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+order+"'"),'part_received');
 await assert.rejects(asStaff(inventory,receiveSql.replace('quantity":3','quantity":4')),e=>/23505/.test(e.stderr||''));
 await assert.rejects(asStaff(inventory,"select public.receive_hotel_purchase_order('"+x.p+"','"+order+"','[{\"stock_item_id\":\""+item+"\",\"quantity\":8}]'::jsonb,'"+randomUUID()+"')"),e=>/Delivery exceeds outstanding quantity/.test(e.stderr||''));
 await asStaff(inventory,"select public.receive_hotel_purchase_order('"+x.p+"','"+order+"','[{\"stock_item_id\":\""+item+"\",\"quantity\":7}]'::jsonb,'"+randomUUID()+"')");
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+order+"'"),'received');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'10.000');
 assert.equal(await run("select count(*) from public.purchase_order_receipts where property_id='"+x.p+"' and purchase_order_id='"+order+"'"),'2');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='inventory.purchase_order_received' and entity_id='"+order+"'"),'2');
 const draft=await asStaff(inventory,"select public.create_hotel_purchase_order('"+x.p+"','"+supplier+"','[{\"stock_item_id\":\""+item+"\",\"quantity\":1,\"unit_cost_minor\":2500}]'::jsonb,'"+randomUUID()+"')");
 await asStaff(inventory,"select public.cancel_draft_hotel_purchase_order('"+x.p+"','"+draft+"','Duplicate internal draft order')");
 assert.equal(await run("select status from public.purchase_orders where property_id='"+x.p+"' and id='"+draft+"'"),'cancelled');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+item+"'"),'10.000');
});

test('QR attendance history is append-only for the application service role',async()=>{
 assert.equal(await run("select has_table_privilege('service_role','public.hotel_receipt_redemptions','SELECT')::int||':'||has_table_privilege('service_role','public.hotel_receipt_redemptions','INSERT')::int||':'||has_table_privilege('service_role','public.hotel_receipt_redemptions','UPDATE')::int||':'||has_table_privilege('service_role','public.hotel_receipt_redemptions','DELETE')::int||':'||has_table_privilege('service_role','public.hotel_receipt_redemptions','TRUNCATE')::int||':'||has_table_privilege('authenticated','public.hotel_receipt_redemptions','INSERT')::int"),'1:1:0:0:0:0');
});

// Run the exact rollback-only SQL integrity suite in the existing disposable CI database.
test('Q1 room settlement requires durable charge evidence and atomic finance identity',async()=>{
 const {readFile}=await import('node:fs/promises');
 await run(await readFile(new URL('./sql/room-payment-settlement-integrity.sql',import.meta.url),'utf8'));
});

test('Actual overlapping quota transactions admit exactly one last checkout request',async()=>{
 const x=await seed(),subject='d'.repeat(64);
 const fn="public.hotel_consume_public_room_rate_limit('"+x.p+"','checkout','"+subject+"')";
 await asService("do $seed$ begin for i in 1..9 loop perform "+fn+";end loop;end $seed$;");
 const compete=()=>run("begin; set local role service_role; do $race$ declare state text; begin perform set_config('wkqa.started',clock_timestamp()::text,true); begin if not "+fn+" then raise exception 'Unexpected quota result';end if;state:='allowed';exception when raise_exception then if sqlerrm<>'Public request rate exceeded' then raise;end if;state:='limited';end;perform set_config('wkqa.outcome',state,true);perform pg_sleep(0.20);end $race$;select jsonb_build_object('pid',pg_backend_pid(),'started',current_setting('wkqa.started'),'finished',clock_timestamp(),'outcome',current_setting('wkqa.outcome'));commit;").then(JSON.parse);
 const results=await Promise.all(Array.from({length:12},compete));
 assert.equal(new Set(results.map(r=>r.pid)).size,12);
 assert.ok(results.some((a,i)=>results.slice(i+1).some(b=>Math.max(Date.parse(a.started),Date.parse(b.started))<Math.min(Date.parse(a.finished),Date.parse(b.finished)))),'Database sessions must overlap');
 assert.equal(results.filter(r=>r.outcome==='allowed').length,1);
 assert.equal(results.filter(r=>r.outcome==='limited').length,11);
 assert.equal(await run("select hits from hotel_private.public_room_rate_limits where property_id='"+x.p+"' and scope='checkout' and subject_key='"+subject+"'"),'10');
});
