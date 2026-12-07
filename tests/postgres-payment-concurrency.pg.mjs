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
 assert.equal(await run("select has_function_privilege('anon','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('authenticated','public.hotel_finish_notification_job(uuid,uuid,boolean,text)','EXECUTE')"),'f');
 assert.equal(await run("select has_column_privilege('authenticated','public.notification_jobs','claim_token','SELECT')"),'f');
 assert.equal(await run("select has_column_privilege('authenticated','public.notification_jobs','status','SELECT')"),'t');
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_claim_notification_jobs(integer,text)','EXECUTE')"),'t');
});
test('public SECURITY DEFINER functions pin search_path and are not executable by anon',async()=>{
 const unpinned=await run("select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not exists(select 1 from unnest(coalesce(p.proconfig,array[]::text[])) setting where setting like 'search_path=%')");
 const anonCallable=await run("select count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')");
 assert.equal(unpinned,'0','Every public SECURITY DEFINER function must pin its search_path');
 assert.equal(anonCallable,'0','Public SECURITY DEFINER functions must not be directly executable by anon');
});
test('property provisioning requires service role and owner invitation claim',async()=>{
 assert.equal(await run("select (to_regprocedure('public.create_hotel_property(text,text)') is null)::text"),'true');
 assert.equal(await run("select has_function_privilege('anon','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('authenticated','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_provision_property(text,text,text,uuid)','EXECUTE')"),'t');
 const key=randomUUID(),email='owner-'+randomUUID()+'@example.invalid';
 const sql="select public.hotel_provision_property('CI Provisioned Hotel','Africa/Lagos','"+email+"','"+key+"')";
 const property=await asService(sql);
 assert.match(property,/^[0-9a-f-]{36}$/i);
 assert.equal(await run("select count(*) from hotel_private.owner_invites where property_id='"+property+"' and email='"+email+"'"),'1');
 assert.equal(await run("select count(*) from public.staff_memberships where property_id='"+property+"'"),'0');
 assert.equal(await run("select count(*) from public.property_features where property_id='"+property+"'"),'6');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+property+"' and action='property.provisioned'"),'1');
 assert.equal(await asService(sql),property,'same idempotency key and payload returns the existing property');
 await assert.rejects(asService("select public.hotel_provision_property('CI Provisioned Hotel','Africa/Lagos','other@example.invalid','"+key+"')"),e=>/23505/.test(e.stderr||''));
 const user=randomUUID();
 await run("insert into auth.users(id,email) values ('"+user+"','"+email+"')");
 assert.equal(await asStaff(user,"select public.hotel_claim_initial_owner('"+property+"')"),'f');
 await run("update auth.users set email_confirmed_at=now() where id='"+user+"'");
 assert.equal(await asStaff(user,"select public.hotel_claim_initial_owner('"+property+"')"),'t');
 assert.equal(await run("select role from public.staff_memberships where property_id='"+property+"' and user_id='"+user+"'"),'owner');
});
test('public room read and checkout quotas are atomic, private, and service-only',async()=>{
 assert.equal(await run(\"select has_function_privilege('anon','public.hotel_consume_public_room_rate_limit(uuid,text,text)','EXECUTE')\"),'f');
 assert.equal(await run(\"select has_function_privilege('authenticated','public.hotel_consume_public_room_rate_limit(uuid,text,text)','EXECUTE')\"),'f');
 assert.equal(await run(\"select has_function_privilege('service_role','public.hotel_consume_public_room_rate_limit(uuid,text,text)','EXECUTE')\"),'t');
 assert.equal(await run(\"select has_table_privilege('service_role','hotel_private.public_room_rate_limits','SELECT')\"),'f');
 const {p}=await seed(),key='a'.repeat(64);
 const results=await Promise.allSettled(Array.from({length:20},()=>asService(\"select public.hotel_consume_public_room_rate_limit('\"+p+\"','checkout','\"+key+\"')\")));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,10);
 const denied=results.filter(x=>x.status==='rejected');
 assert.equal(denied.length,10);
 assert.ok(denied.every(x=>/P0001/.test(x.reason.stderr||'')));
 assert.equal(await run(\"select hits from hotel_private.public_room_rate_limits where property_id='\"+p+\"' and scope='checkout' and subject_key='\"+key+\"'\"),'10');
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

test('Confirmed paid reservations enqueue one private leased email job with bounded retries',async()=>{
 const x=await seed(),reference=ref();await allocate(x,reference);
 const outcomes=await Promise.all(Array.from({length:20},()=>complete(reference)));
 assert.ok(outcomes.every(result=>result==='confirmed'));
 assert.equal(await run("select count(*) from public.notification_jobs where source_reference='"+reference+"' and template_key='reservation_confirmation'"),'1');
 assert.equal(await run("select status||':'||channel||':'||attempt_count from public.notification_jobs where source_reference='"+reference+"'"),'queued:email:0');
 const claims=await Promise.all(Array.from({length:12},()=>asService("select job_id||':'||lease_token||':'||reference||':'||amount_minor||':'||currency||':'||recipient from public.hotel_claim_notification_jobs(10,'"+reference+"')")));
 const claimed=claims.map(value=>value.split('\n').filter(Boolean)).flat();assert.equal(claimed.length,1);
 const [jobId,lease,queuedReference,amount,currency,recipient]=claimed[0].split(':');
 assert.equal(queuedReference,reference);assert.equal(amount,'150000');assert.equal(currency,'NGN');assert.equal(recipient,'ci@example.invalid');
 assert.equal(await asService("select public.hotel_finish_notification_job('"+jobId+"','"+lease+"',false,'provider_failed')"),'queued');
 assert.equal(await run("select status||':'||attempt_count||':'||last_error_code from public.notification_jobs where source_reference='"+reference+"'"),'queued:1:provider_failed');
 assert.equal(await asService("select count(*) from public.hotel_claim_notification_jobs(10,'"+reference+"')"),'0');
 await run("update public.notification_jobs set scheduled_at=now()-interval '1 second' where source_reference='"+reference+"'");
 const second=await asService("select job_id||':'||lease_token from public.hotel_claim_notification_jobs(10,'"+reference+"')");
 const [nextId,nextLease]=second.split(':');assert.notEqual(nextLease,lease);
 assert.equal(await asService("select public.hotel_finish_notification_job('"+nextId+"','"+nextLease+"',true,null)"),'sent');
 assert.equal(await run("select status||':'||attempt_count from public.notification_jobs where source_reference='"+reference+"'"),'sent:2');
 assert.equal(await asService("select public.hotel_mark_notification_sent('"+reference+"')"),'t');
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

test('Paid website dining deducts recipe stock atomically once when kitchen marks ready',async()=>{
 const x=await seed(),restaurant=randomUUID(),desk=randomUUID(),menu=randomUUID(),stock=randomUUID(),reference='food-'+randomUUID();
 await run("insert into auth.users(id) values ('"+restaurant+"'),('"+desk+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+restaurant+"','restaurant'),('"+x.p+"','"+desk+"','front_desk'); insert into public.menu_items(id,property_id,name,price_minor,tracks_ingredients) values ('"+menu+"','"+x.p+"','CI tracked meal',30000,true); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+stock+"','"+x.p+"','RICE-"+stock.slice(0,8)+"','CI rice','kg',1); insert into public.recipe_ingredients(property_id,menu_item_id,stock_item_id,quantity_per_serving) values ('"+x.p+"','"+menu+"','"+stock+"',0.200); insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key) values ('"+x.p+"','"+stock+"',10,'receipt','ci_seed','"+randomUUID()+"','"+randomUUID()+"'); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values ('"+reference+"','"+x.p+"','"+menu+"','CI tracked meal',3,30000,'ci@example.invalid','room','101'); insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','"+randomUUID()+"',90000,'NGN','live',now()); update public.hotel_food_purchases set paid_at=(select paid_at from public.paystack_verified_charges where reference='"+reference+"') where reference='"+reference+"';");
 assert.equal(await asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','preparing')"),'preparing');
 await assert.rejects(asStaff(desk,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','ready')"),e=>/Forbidden/.test(e.stderr||''));
 const ready=await Promise.all(Array.from({length:16},()=>asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','ready')")));
 assert.ok(ready.every(result=>result==='ready'));
 assert.equal(await run("select inventory_status||':'||preparation_status from public.hotel_food_purchases where reference='"+reference+"'"),'deducted:ready');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+stock+"'"),'9.400');
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+stock+"' and source_type='online_food_purchase'"),'1');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='restaurant.online_purchase_inventory_resolved' and details->>'reference'='"+reference+"'"),'1');

 const menu2=randomUUID(),badRef='food-'+randomUUID(),stockIds=[randomUUID(),randomUUID()].sort();
 await run("insert into public.menu_items(id,property_id,name,price_minor,tracks_ingredients) values ('"+menu2+"','"+x.p+"','CI two ingredient meal',30000,true); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+stockIds[0]+"','"+x.p+"','A-"+stockIds[0].slice(0,8)+"','CI enough','kg',0),('"+stockIds[1]+"','"+x.p+"','B-"+stockIds[1].slice(0,8)+"','CI short','kg',0); insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key) values ('"+x.p+"','"+stockIds[0]+"',2,'receipt','ci_seed','"+randomUUID()+"','"+randomUUID()+"'),('"+x.p+"','"+stockIds[1]+"',0.2,'receipt','ci_seed','"+randomUUID()+"','"+randomUUID()+"'); insert into public.recipe_ingredients(property_id,menu_item_id,stock_item_id,quantity_per_serving) values ('"+x.p+"','"+menu2+"','"+stockIds[0]+"',1),('"+x.p+"','"+menu2+"','"+stockIds[1]+"',1); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values ('"+badRef+"','"+x.p+"','"+menu2+"','CI two ingredient meal',1,30000,'ci@example.invalid','table','T1'); insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+badRef+"','"+randomUUID()+"',30000,'NGN','live',now()); update public.hotel_food_purchases set paid_at=(select paid_at from public.paystack_verified_charges where reference='"+badRef+"') where reference='"+badRef+"';");
 await asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+badRef+"','preparing')");
 await assert.rejects(asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+badRef+"','ready')"),e=>/Insufficient ingredient stock/.test(e.stderr||''));
 assert.equal(await run("select preparation_status||':'||inventory_status from public.hotel_food_purchases where reference='"+badRef+"'"),'preparing:pending');
 assert.equal(await run("select count(*) from public.stock_movements where property_id='"+x.p+"' and source_type='online_food_purchase' and source_id=pg_catalog.md5('hotel-os:online-food-purchase:v1:'||'"+x.p+"'||':'||'"+badRef+"')::uuid"),'0');
});

test('Legacy paid dining needs manager recipe review before a new stock posting',async()=>{
 const x=await seed(),restaurant=randomUUID(),manager=randomUUID(),desk=randomUUID(),menu=randomUUID(),stock=randomUUID(),reference='food-'+randomUUID();
 await run("insert into auth.users(id) values ('"+restaurant+"'),('"+manager+"'),('"+desk+"'); insert into public.staff_memberships(property_id,user_id,role) values ('"+x.p+"','"+restaurant+"','restaurant'),('"+x.p+"','"+manager+"','manager'),('"+x.p+"','"+desk+"','front_desk'); insert into public.menu_items(id,property_id,name,price_minor,tracks_ingredients) values ('"+menu+"','"+x.p+"','CI legacy meal',30000,true); insert into public.stock_items(id,property_id,sku,name,unit,reorder_level) values ('"+stock+"','"+x.p+"','LEGACY-"+stock.slice(0,8)+"','CI legacy rice','kg',0); insert into public.recipe_ingredients(property_id,menu_item_id,stock_item_id,quantity_per_serving) values ('"+x.p+"','"+menu+"','"+stock+"',0.200); insert into public.stock_movements(property_id,stock_item_id,quantity_delta,reason,source_type,source_id,request_key) values ('"+x.p+"','"+stock+"',1,'receipt','ci_seed','"+randomUUID()+"','"+randomUUID()+"'); insert into public.hotel_food_purchases(reference,property_id,menu_item_id,item_name,quantity,unit_minor,guest_email,delivery_kind,delivery_label) values ('"+reference+"','"+x.p+"','"+menu+"','CI legacy meal',2,30000,'ci@example.invalid','room','102'); insert into public.paystack_verified_charges(reference,paystack_transaction_id,amount_minor,currency,environment,paid_at) values ('"+reference+"','"+randomUUID()+"',60000,'NGN','live',now()); update public.hotel_food_purchases set paid_at=(select paid_at from public.paystack_verified_charges where reference='"+reference+"'),preparation_status='preparing',inventory_status='legacy_review',ingredient_snapshot='[]'::jsonb,handoff_version=2 where reference='"+reference+"';");
 const review=(actor,version,confirmed=true)=>asStaff(actor,"select public.hotel_review_food_inventory('"+x.p+"','"+reference+"',"+version+","+confirmed+")");
 await assert.rejects(asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','ready')"),e=>/manager review/.test(e.stderr||''));
 await assert.rejects(review(desk,2),e=>/42501/.test(e.stderr||''));
 await assert.rejects(review(manager,2,false),e=>/Explicit manager confirmation/.test(e.stderr||''));
 await assert.rejects(review(manager,1),e=>/40001/.test(e.stderr||''));
 assert.equal(await review(manager,2),'pending');
 assert.equal(await run("select inventory_status||':'||pg_catalog.jsonb_array_length(ingredient_snapshot) from public.hotel_food_purchases where reference='"+reference+"'"),'pending:1');
 assert.equal(await asStaff(restaurant,"select public.hotel_update_food_preparation('"+x.p+"','"+reference+"','ready')"),'ready');
 assert.equal(await run("select inventory_status||':'||preparation_status from public.hotel_food_purchases where reference='"+reference+"'"),'deducted:ready');
 assert.equal(await run("select sum(quantity_delta) from public.stock_movements where property_id='"+x.p+"' and stock_item_id='"+stock+"'"),'0.600');
 assert.equal(await run("select count(*) from public.audit_events where property_id='"+x.p+"' and action='restaurant.online_purchase_inventory_reviewed' and details->>'reference'='"+reference+"'"),'1');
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
 await asService("insert into public.hotel_receipt_redemptions(reference,property_id,staff_user_id) values ('"+reference+"','"+x.p+"','"+restaurant+"') on conflict(reference) do nothing");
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
