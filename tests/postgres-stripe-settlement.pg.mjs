import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';

const execute=promisify(execFile),container=process.env.HOTEL_TEST_PG_CONTAINER;
if(process.env.GITHUB_ACTIONS!=='true'||!(/^[a-f0-9]{12,64}$/).test(container||''))throw Error('This suite only runs against the disposable GitHub Actions PostgreSQL container.');
const run=async sql=>{const {stdout}=await execute('docker',['exec','-i',container,'psql','-X','-qAt','-U','postgres','-d','hotel_os_ci','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-c',"set statement_timeout='20s'; set lock_timeout='10s'; "+sql],{timeout:30000,maxBuffer:1024*1024});return stdout.trim();};
const service=sql=>run('set role service_role; '+sql);
async function seed(){
 const property=randomUUID(),type=randomUUID(),reference='hotel-'+randomUUID();
 await run("insert into public.properties(id,name) values ('"+property+"','CI Stripe test hotel'); insert into public.room_types(id,property_id,name,capacity,nightly_rate_minor) values ('"+type+"','"+property+"','CI room',2,70000); insert into public.rooms(property_id,room_type_id,room_number) values ('"+property+"','"+type+"','401');");
 await service("select * from public.hotel_create_quoted_checkout('"+property+"','"+type+"',current_date+1,current_date+3,2,'CI Stripe Guest','stripe-ci@example.invalid','', '"+reference+"',70000)");
 const session='cs_test_'+randomUUID().replaceAll('-',''),intent='pi_'+randomUUID().replaceAll('-','');
 await run("update public.hotel_checkout_sessions set payment_provider='stripe',provider_session_id='"+session+"',status='initialized' where reference='"+reference+"'");
 return {property,reference,session,intent};
}
function settle(x,{amount=140000,currency='NGN',environment='test',event=null}={}){
 const [eventId,eventType]=event||[null,null];
 const q=v=>v===null?'null':"'"+v+"'";
 return service("select public.hotel_complete_stripe_checkout('"+x.property+"','"+x.reference+"','"+x.session+"','"+x.intent+"',"+amount+","+q(currency)+","+q(environment)+",now(),"+q(eventId)+","+q(eventType)+")");
}

test('Stripe settlement RPC is service-only and database constraints recognize Stripe payment records',async()=>{
 assert.equal(await run("select has_function_privilege('anon','public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamp with time zone,text,text)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('authenticated','public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamp with time zone,text,text)','EXECUTE')"),'f');
 assert.equal(await run("select has_function_privilege('service_role','public.hotel_complete_stripe_checkout(uuid,text,text,text,bigint,text,text,timestamp with time zone,text,text)','EXECUTE')"),'t');
 assert.equal(await run("select has_table_privilege('authenticated','public.stripe_verified_charges','select')"),'f');
});

test('Stripe payment confirms one pending reservation, writes one folio charge and deduplicates webhook events',async()=>{
 const x=await seed(),event=['evt_'+randomUUID().replaceAll('-',''),'checkout.session.completed'];
 assert.equal(await settle(x,{event}),'confirmed');
 assert.equal(await settle(x,{event}),'duplicate');
 assert.equal(await settle(x,{event:null}),'confirmed');
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+x.reference+"'"),'verified');
 assert.equal(await run("select status from public.reservations where property_id='"+x.property+"'"),'confirmed');
 assert.equal(await run("select provider||':'||count(*) from public.payment_transactions where property_id='"+x.property+"' group by provider"),'stripe:1');
 assert.equal(await run("select kind||':'||count(*)||':'||sum(amount_minor) from public.folio_entries where property_id='"+x.property+"' group by kind order by kind"),'payment:1:140000\nroom_charge:1:140000');
 const statement=JSON.parse(await service("select public.hotel_guest_folio_statement('"+x.property+"','"+x.reference+"')"));
 assert.equal(statement.currency,'NGN');assert.equal(statement.hasMore,false);
 assert.deepEqual(statement.entries.map(e=>[e.kind,e.amountMinor]).sort(),[['payment',140000],['room_charge',140000]]);
 assert.equal(await service("select public.hotel_guest_folio_statement('"+randomUUID()+"','"+x.reference+"')"),'');
 assert.equal(await run("select count(*) from public.stripe_verified_charges where reference='"+x.reference+"'"),'1');
 assert.equal(await run("select count(*) from public.stripe_webhook_events where event_id='"+event[0]+"'"),'1');
});

test('Paystack settlement cannot confirm a checkout assigned to Stripe',async()=>{
 const x=await seed();
 assert.equal(await service("select public.hotel_complete_checkout('"+x.reference+"',140000,'NGN')"),'manual_review');
 assert.equal(await run("select status from public.hotel_checkout_sessions where reference='"+x.reference+"'"),'initialized');
 assert.equal(await run("select status from public.reservations where property_id='"+x.property+"'"),'payment_pending');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.property+"'"),'0');
});

test('Concurrent Stripe webhook retries serialize to one settlement and one durable event',async()=>{
 const x=await seed(),event=['evt_'+randomUUID().replaceAll('-',''),'checkout.session.completed'];
 const results=await Promise.all(Array.from({length:16},()=>settle(x,{event})));
 assert.equal(results.filter(r=>r==='confirmed').length,1);
 assert.equal(results.filter(r=>r==='duplicate').length,15);
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.property+"' and provider='stripe'"),'1');
 assert.equal(await run("select count(*) from public.stripe_webhook_events where event_id='"+event[0]+"'"),'1');
});

test('Stripe amount, currency, mode or session identity mismatch cannot confirm or create a folio payment',async()=>{
 for(const options of [{amount:1},{currency:'USD'},{environment:'live'}]){
  const x=await seed();assert.equal(await settle(x,options),'manual_review');
  assert.equal(await run("select status from public.reservations where property_id='"+x.property+"'"),'payment_pending');
  assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.property+"'"),'0');
 }
 const x=await seed(),foreign={...x,session:'cs_test_'+randomUUID().replaceAll('-','')};
 assert.equal(await settle(foreign),'manual_review');
 assert.equal(await run("select count(*) from public.payment_transactions where property_id='"+x.property+"'"),'0');
});
