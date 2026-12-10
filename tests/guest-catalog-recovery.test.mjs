import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {handleGuestEnquiries} from '../server/guest-enquiries.js';import {handlePublicCatalog} from '../server/public-catalog.js';
const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',HOTEL_PROPERTY_ID:'00000000-0000-4000-8000-000000000001',HOTEL_PUBLIC_URL:'https://hotel.example'};
function res(){let code,body;return {setHeader(){},status(v){code=v;return this},json(v){body=v;return this},get(){return {code,body}}}}
test('catalog uses modern admin key and integer authoritative prices',async()=>{const out=res();const id='00000000-0000-4000-8000-000000000002';await handlePublicCatalog({method:'GET'},out,env,async(url,opts)=>{assert.equal(opts.headers.apikey,env.SUPABASE_SECRET_KEY);assert.equal(opts.headers.Authorization,undefined);if(url.includes('/properties?'))return Response.json([{id:env.HOTEL_PROPERTY_ID,currency:'NGN',timezone:'Africa/Lagos'}]);if(url.includes('/room_types?'))return Response.json([{id,name:'Standard Room',capacity:2,nightly_rate_minor:40000000,rooms:[{count:1}]}]);if(url.includes('/menu_items?'))return Response.json([{id,name:'Sweets',category:'Confections',description:'',price_minor:30000}]);return Response.json([])});assert.equal(out.get().code,200);assert.equal(out.get().body.menu[0].priceMinor,30000);assert.equal(out.get().body.roomTypes[0].nightlyRateMinor,40000000)});
test('dining request returns a recorded reference only after RPC success',async()=>{const out=res();const requestKey='00000000-0000-4000-8000-000000000002';await handleGuestEnquiries({method:'POST',headers:{origin:'https://hotel.example','content-type':'application/json'},body:{requestKey,kind:'dining',topic:'table',guestName:'Test Guest',email:'test@example.invalid',preferredDate:'2030-12-01',preferredTime:'18:00',partySize:2,detail:'Window table'}},out,env,async(url,opts)=>{assert.match(url,/hotel_submit_enquiry$/);assert.equal(JSON.parse(opts.body).p_payload.partySize,2);return Response.json({recorded:true,reference:'HREQ-0000000000000001'})});assert.equal(out.get().code,200);assert.equal(out.get().body.status,'received')});
test('primary guest pages load their stylesheet before paint and do not advertise sandbox checkout',()=>{
  for(const name of ['index.html','rooms.html','book.html','dining.html','contact.html','services.html','events.html']){
    const source=readFileSync(new URL('../'+name,import.meta.url),'utf8');
    const head=source.match(/<head>([\s\S]*?)<\/head>/)?.[1]??'';
    const appearance=head.indexOf('src="/appearance-init.js"');
    const stylesheet=head.search(/href="\/site-shell\.css(?:\?[^"\s]+)?"/);
    assert.ok(appearance>=0&&stylesheet>appearance,`${name} must initialize appearance before loading the stylesheet`);
  }
  const book=readFileSync(new URL('../book.html',import.meta.url),'utf8');
  assert.ok(!book.includes('test-purchase.html'));
  const room=readFileSync(new URL('../rooms.html',import.meta.url),'utf8');
  assert.ok(room.includes('id="roomsGrid"'));
});

test('feedback and complaint links select private topics accepted by the hotel enquiry endpoint', async () => {
  const contact = readFileSync(new URL('../contact.html', import.meta.url), 'utf8');
  const services = readFileSync(new URL('../services.html', import.meta.url), 'utf8');
  const support = readFileSync(new URL('../support.html', import.meta.url), 'utf8');
  assert.match(services, /href="\/support.html/);
  assert.match(support, /action="\/api\/guest-enquiries" data-enquiry-form data-enquiry-kind="general" data-support-form/);
  assert.match(contact, /id="contact-request"[^>]+data-enquiry-kind="general"/);
  for (const topic of ['private_feedback', 'complaint_follow_up']) {
    assert.ok(contact.includes(`href="/support.html?topic=${topic}"`));
    assert.ok(contact.includes(`<option value="${topic}">`));
    assert.ok(support.includes(`<option value="${topic}">`));
    const out = res();

    await handleGuestEnquiries({
      method: 'POST',
      headers: { origin: 'https://hotel.example', 'content-type': 'application/json' },
      body: {
        requestKey: '00000000-0000-4000-8000-000000000002',
        kind: 'general',
        topic,
        guestName: 'Test Guest',
        email: 'test@example.invalid',
        detail: 'Department: Dining\nReply preference: Email\n\nSynthetic feedback for the hotel team.'
      }
    }, out, env, async (url, options) => {
      assert.match(url, /hotel_submit_enquiry$/);
      const request = JSON.parse(options.body);
      assert.equal(request.p_property, env.HOTEL_PROPERTY_ID);
      assert.equal(request.p_payload.topic, topic);
      assert.equal(request.p_payload.kind, 'general');
      assert.match(request.p_payload.detail, /Department: Dining/);
      return Response.json({ recorded: true, reference: 'HREQ-0000000000000001' });
    });

    assert.equal(out.get().code, 200);
    assert.equal(out.get().body.reference, 'HREQ-0000000000000001');
    assert.equal(out.get().body.trackingToken, undefined);
  }
});

test('guest service form submits only listed topics and preserves availability errors', async () => {
  const services = readFileSync(new URL('../services.html', import.meta.url), 'utf8');
  assert.match(services, /action="\/api\/guest-enquiries" data-enquiry-form data-enquiry-kind="service"/);
  const body = {
    requestKey: '00000000-0000-4000-8000-000000000003',
    kind: 'service', topic: 'housekeeping', guestName: 'Fixture Guest',
    email: 'fixture@example.invalid', detail: 'Synthetic guest service request.'
  };
  const submit = (out, topic, adapter) => handleGuestEnquiries({
    method: 'POST',
    headers: { origin: 'https://hotel.example', 'content-type': 'application/json' },
    body: { ...body, topic }
  }, out, env, adapter);

  const experiences = readFileSync(new URL('../experiences.html', import.meta.url), 'utf8');
  const amenities = ['gym', 'spa', 'cosmetics', 'recreation', 'retail'];
  for (const topic of amenities) {
    assert.ok(experiences.includes(`href="/experiences.html?amenity=${topic}"`));
  }
  for (const topic of ['housekeeping', 'room_service', 'transport', ...amenities]) {
    assert.ok(services.includes(`<option value="${topic}">`));
    const out = res();
    await submit(out, topic, async (_url, options) => {
      assert.equal(JSON.parse(options.body).p_payload.topic, topic);
      return Response.json({ recorded: true, reference: 'HREQ-0000000000000002' });
    });
    assert.equal(out.get().body.reference, 'HREQ-0000000000000002');
  }

  const invalid = res();
  let upstreamCalls = 0;
  await submit(invalid, 'unknown_service', async () => { upstreamCalls++; });
  assert.equal(invalid.get().code, 422);
  assert.equal(upstreamCalls, 0);

  const unavailable = res();
  await submit(unavailable, 'housekeeping', async () =>
    Response.json({ message: 'This service is currently unavailable' }, { status: 400 }));
  assert.equal(unavailable.get().code, 422);
  assert.equal(unavailable.get().body.error, 'This service is currently unavailable');
  assert.equal(unavailable.get().body.reference, undefined);
});

test('service tracking returns only status and requires the property-bound receipt token', async () => {
  const services = readFileSync(new URL('../services.html', import.meta.url), 'utf8');
  const guestScript = readFileSync(new URL('../guest-enquiries.js', import.meta.url), 'utf8');
  assert.match(services, /method="post" action="\/api\/guest-enquiries" novalidate data-service-tracking-form/);
  assert.match(services, /name="token" type="password" required/);
  assert.match(guestScript, /Copy private code/);
  assert.match(guestScript, /private code cannot be recovered/i);
  const key = '00000000-0000-4000-8000-000000000004';
  const reference = 'HREQ-0000000000000004';
  const run = async (body, adapter, config = env) => {
    const out = res();
    await handleGuestEnquiries({
      method: 'POST', headers: { origin: config.HOTEL_PUBLIC_URL, 'content-type': 'application/json' }, body
    }, out, config, adapter);
    return out.get();
  };
  const receipt = await run({
    requestKey: key, kind: 'service', topic: 'concierge', guestName: 'Fixture Guest',
    email: 'fixture@example.invalid', detail: 'Synthetic service request.'
  }, async () => Response.json({ recorded: true, reference }));
  const token = receipt.body.trackingToken;
  assert.match(token, /^[a-f0-9]{64}$/);
  const lookup = async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.searchParams.has('token'), false);
    if (parsed.pathname.endsWith('/guest_enquiries')) {
      const params = parsed.searchParams;
      assert.equal(params.get('select'), 'id,request_key,status');
      assert.equal(params.get('reference'), 'eq.' + reference);
      assert.equal(params.get('kind'), 'eq.service');
      return Response.json([{ id: '00000000-0000-4000-8000-000000000009', request_key: key, status: 'in_progress', staff_note: 'Internal fixture note' }]);
    }
    assert.equal(parsed.pathname.endsWith('/hotel_service_bookings'), true);
    return Response.json([]);
  };
  const action = { action: 'track', reference, token };
  const tracked = await run(action, lookup);
  assert.deepEqual(tracked, { code: 200, body: { reference, status: 'in_progress' } });

  const noMatch = await run(action, async () => Response.json([]));
  const wrongToken = await run({ ...action, token: '0'.repeat(64) }, lookup);
  const wrongProperty = await run(action, lookup, { ...env, HOTEL_PROPERTY_ID: '00000000-0000-4000-8000-000000000005' });
  assert.equal(noMatch.code, 404);
  assert.deepEqual(wrongToken, noMatch);
  assert.deepEqual(wrongProperty, noMatch);

  let checked = false;
  const noToken = await run({ action: 'track', reference }, async () => { checked = true; });
  assert.equal(noToken.code, 422);
  assert.equal(checked, false);
});

test('facility appointment intake requires a preferred slot and records a pending request', async () => {
  const body = {
    requestKey: '00000000-0000-4000-8000-000000000006', kind: 'service',
    topic: 'facility_appointment', guestName: 'Fixture Guest', email: 'fixture@example.invalid',
    preferredDate: '2027-06-01', preferredTime: '15:00', partySize: 2, detail: 'Synthetic spa appointment.'
  };
  const send = (out, payload, adapter) => handleGuestEnquiries({
    method: 'POST',
    headers: { origin: 'https://hotel.example', 'content-type': 'application/json' },
    body: payload
  }, out, env, adapter);
  for (const key of ['preferredDate', 'preferredTime', 'partySize']) {
    const out = res();
    let calls = 0;
    await send(out, { ...body, [key]: null }, async () => { calls++; });
    assert.equal(out.get().code, 422);
    assert.equal(calls, 0);
  }
  const out = res();
  await send(out, body, async (_url, options) => {
    const payload = JSON.parse(options.body).p_payload;
    for (const key of ['topic', 'preferredDate', 'preferredTime', 'partySize'])
      assert.equal(payload[key], body[key]);
    return Response.json({ recorded: true, reference: 'HREQ-0000000000000006' });
  });
  assert.equal(out.get().body.status, 'received');
  assert.match(out.get().body.message, /Arrangements are not confirmed/);
});

test('Selected country prices rooms independently of the restaurant currency',async()=>{
 const out=res(),id='00000000-0000-4000-8000-000000000002';
 const headers={'x-vercel-ip-country':'NG'};
 const countryEnv={...env,VERCEL:'1',HOTEL_ROOM_MARKET_PRICING:'true'};
 await handlePublicCatalog({method:'GET',query:{market:'GB'},headers},out,countryEnv,async(url,options)=>{
  if(url.endsWith('/hotel_public_room_market')){
   assert.deepEqual(JSON.parse(options.body),{p_property:env.HOTEL_PROPERTY_ID,p_requested:'GB',p_country:'NG'});
   return Response.json({market:'GB',currency:'USD',options:[{market:'NG',currency:'NGN'},{market:'GB',currency:'USD'}],rates:{[id]:30000}});
  }
  if(url.includes('/properties?'))return Response.json([{id:env.HOTEL_PROPERTY_ID,currency:'NGN',timezone:'Africa/Lagos'}]);
  if(url.includes('/room_types?'))return Response.json([{id,name:'Standard Room',capacity:2,nightly_rate_minor:40000000,rooms:[{count:1}]}]);
  if(url.includes('/menu_items?'))return Response.json([{id,name:'Sweets',category:'Confections',description:'',price_minor:30000}]);
  return Response.json([]);
 });
 assert.equal(out.get().code,200);
 const {roomMarket,roomCurrency,currency,roomTypes,menu}=out.get().body;
 assert.deepEqual([roomMarket.key,roomCurrency,roomTypes[0].nightlyRateMinor],['GB','USD',30000]);
 assert.deepEqual([currency,menu[0].priceMinor],['NGN',30000]);
});
