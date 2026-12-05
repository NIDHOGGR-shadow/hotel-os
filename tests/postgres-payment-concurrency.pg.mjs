import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const execute=promisify(execFile);
const container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('This suite only runs against the disposable GitHub Actions PostgreSQL container.');
const run=async sql=>{
 const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql],{timeout:30000,maxBuffer:1024*1024});
 return stdout.trim();
};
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
test('B07 wrong amount and currency leave the original reservation pending',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await assert.rejects(complete(reference,1),e=>/Payment amount does not match reservation/.test(e.stderr||''));
 await assert.rejects(complete(reference,150000,'USD'),e=>/Payment amount does not match reservation/.test(e.stderr||''));
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'pending');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B08 20 concurrent verified settlement calls create exactly one payment and folio',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 const result=await Promise.all(Array.from({length:20},()=>complete(reference)));
 assert.ok(result.every(x=>x==='confirmed'));
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'verified');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"' and amount_minor=150000"),'1');
 assert.equal(await run("select count(*) from public.folios where property_id='"+x.p+"'"),'1');
 assert.equal(await run("select kind||':'||count(*) from public.folio_entries where property_id='"+x.p+"' group by kind order by kind"),'payment:1\nroom_charge:1');
});
test('B05 late payment after expiry cannot reacquire a cancelled stay',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await run("update public.hotel_checkout_sessions set expires_at=now()-interval '1 second' where reference='"+reference+"'");
 assert.equal(await asService("select public.hotel_expire_checkout_holds('"+x.p+"',100)"),'1');
 assert.equal(await complete(reference),'manual_review');
 assert.equal(await run("select status from public.reservations where property_id='"+x.p+"'"),'cancelled');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B05 expiry and late settlement racing cannot confirm an expired hold',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 await run("update public.hotel_checkout_sessions set expires_at=now()-interval '1 second' where reference='"+reference+"'");
 const results=await Promise.all([asService("select public.hotel_expire_checkout_holds('"+x.p+"',100)"),complete(reference)]);
 assert.equal(results[1],'manual_review');
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+reference+"'"),'manual_review');
 assert.equal(await run("select status from public.reservations where property_id='"+x.p+"'"),'cancelled');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.p+"'"),'0');
});
test('B08 and B09 PostgreSQL conditional paid update and unique redemption each admit one winner',async()=>{
 const x=await seed(),item=randomUUID(),staff=randomUUID(),reference='food-'+randomUUID();
 await run("insert into auth.users(id) values ('"+staff+"'); insert into public.menu_items(id,property_id,name,price_minor) values ('"+item+"','"+x.p+"','CI food',30000); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values ('"+reference+"','"+x.p+"','"+item+"','CI food',1,30000,'ci@example.invalid','room','101');");
 await run("insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','123',30000,'NGN','live',now())");
 const updates=await Promise.all(Array.from({length:16},()=>asService("update public.hotel_food_purchases set paid_at=(select paid_at from public.paystack_verified_charges where reference='"+reference+"') where property_id='"+x.p+"' and reference='"+reference+"' and amount_minor=30000 and paid_at is null returning reference;")));
 assert.equal(updates.filter(x=>x===reference).length,1);
 const redemptions=await Promise.all(Array.from({length:16},()=>asService("insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values ('"+reference+"','"+x.p+"','"+staff+"') on conflict(reference) do nothing returning reference;")));
 assert.equal(redemptions.filter(x=>x===reference).length,1);
 assert.equal(await run("select count(*) from public.hotel_receipt_redemptions where reference='"+reference+"'"),'1');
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
