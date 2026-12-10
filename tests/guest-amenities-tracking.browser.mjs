// Exercises the browser and the real enquiry handler with an isolated data fixture.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {extname, resolve, sep} from 'node:path';
import {handleGuestEnquiries} from '../server/guest-enquiries.js';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const origin='https://hotel-qa.example';
const root=resolve('dist');
const propertyId='00000000-0000-4000-8000-000000000001';
const enquiryId='00000000-0000-4000-8000-000000000002';
const reference='HREQ-ABCD1234EF567890';
const env={HOTEL_PUBLIC_URL:origin,HOTEL_PROPERTY_ID:propertyId,SUPABASE_URL:'https://qa-example.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'qa-isolated-service-key-unused'};
const roomId='00000000-0000-4000-8000-000000000003';
const room={id:roomId,name:'Garden Suite',capacity:2,nightlyRateMinor:85000,roomCount:1,imageUrl:null};
const catalog={propertyId,currency:'NGN',timeZone:'Africa/Lagos',today:'2026-12-10',roomTypes:[room],publicProfile:{
 version:1,name:'QA Hotel',description:'',address:'',phone:'',email:'',logoUrl:null,heroUrl:null,listedServices:[],
 amenityDetails:{spa:{hours:'10 am to 6 pm',price:'Ask for the treatment price',accessibility:'Step-free entrance',rules:'An appointment is required',roomTerms:[{roomTypeId:roomId,terms:'One complimentary treatment per stay'}]}}
}};
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.webp':'image/webp'};
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext({viewport:{width:390,height:840},hasTouch:true});
 const requests=[];
 let saved=null,issuedCode=null;
 await context.route('**/*',async route=>{
  const request=route.request();
  const url=new URL(request.url());
  if(url.origin!==origin)return route.abort();
  if(url.pathname==='/api/public-catalog')return route.fulfill({json:catalog});
  if(url.pathname==='/api/guest-enquiries'&&request.method()==='GET')return route.fulfill({json:{today:catalog.today}});
  if(url.pathname==='/api/guest-enquiries'&&request.method()==='POST'){
   const body=request.postDataJSON();
   requests.push(body);
   assert.equal(url.search,'');
   let status,json;
   await handleGuestEnquiries({headers:{origin,'content-type':'application/json'},method:'POST',body},{
    setHeader(){},
    status(code){status=code;return this;},
    json(data){json=data;}
   },env,async(upstream,options)=>{
    const endpoint=new URL(upstream);
    if(endpoint.pathname.endsWith('/rpc/hotel_submit_enquiry')){
     const payload=JSON.parse(options.body);
     assert.equal(payload.p_property,propertyId);
     assert.equal(payload.p_payload.topic,'spa');
     saved={id:enquiryId,request_key:payload.p_request_key,status:'open'};
     return Response.json({recorded:true,reference});
    }
    if(endpoint.pathname.endsWith('/guest_enquiries')){
     assert.equal(endpoint.searchParams.get('property_id'),'eq.'+propertyId);
     assert.equal(endpoint.searchParams.get('reference'),'eq.'+reference);
     return Response.json(saved?[saved]:[]);
    }
    assert.ok(endpoint.pathname.endsWith('/hotel_service_bookings'));
    return Response.json([]);
   });
   if(json.trackingToken)issuedCode=json.trackingToken;
   return route.fulfill({status,json});
  }
  const file=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+sep))return route.abort();
  try{return route.fulfill({body:await readFile(file),contentType:mime[extname(file)]||'application/octet-stream'});}
  catch{return route.fulfill({status:404,body:''});}
 });
 const page=await context.newPage();
 await page.goto(origin+'/');
 const mobile=page.getByRole('navigation',{name:'Quick guest navigation'});
 const tablet=page.locator('.hotel-tablet-amenities');
 const desktop=page.getByRole('navigation',{name:'Main guest navigation'});
 const shortcut=mobile.getByRole('link',{name:'Health & Wellness',exact:true});
 const stay=mobile.getByRole('link',{name:'My Stay',exact:true});
 for(const [width,height,placement] of [[320,533,shortcut],[380,800,shortcut],[381,800,shortcut],[390,840,shortcut],[844,390,shortcut],[601,840,tablet],[834,840,tablet],[1101,900,desktop.getByRole('link',{name:'Health & Wellness',exact:true})],[1440,900,desktop.getByRole('link',{name:'Health & Wellness',exact:true})]]){
  await page.setViewportSize({width,height});
  await placement.waitFor();
  const bounds=await placement.boundingBox();
  assert.ok(bounds.width>=44&&bounds.x+bounds.width<=width,'Health & Wellness has a visible touch target at '+width);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,'No horizontal overflow at '+width);
  if(placement===shortcut){
   assert.equal(await stay.isVisible(),width>380);
   assert.equal(await mobile.locator(':scope > :visible').count(),width<=380?5:6);
  }
 }
 await page.setViewportSize({width:320,height:533});
 const more=mobile.getByRole('button',{name:'More',exact:true});
 await more.click();
 const drawer=page.getByRole('dialog',{name:'Guest menu'});
 const drawerStay=drawer.getByRole('link',{name:'My Stay',exact:true});
 assert.equal(await drawerStay.getAttribute('href'),'/stay.html');
 await drawerStay.click();
 await page.waitForURL(origin+'/stay.html');
 assert.equal(await stay.isVisible(),false);
 await more.click();
 assert.equal(await drawerStay.getAttribute('aria-current'),'page');
 await page.goto(origin+'/');
 await page.setViewportSize({width:390,height:840});
 await shortcut.click();
 await page.getByRole('heading',{name:'Health & Wellness',exact:true}).waitFor();
 for(const name of ['Gym & fitness','Spa & wellness','Cosmetics & beauty','Recreation','Hotel shop']){
  const link=page.getByRole('link',{name,exact:true});
  assert.equal(await link.isVisible(),true);
  assert.equal(await link.locator('svg[aria-hidden="true"]').count(),1);
 }
 await page.getByRole('link',{name:'Gym & fitness',exact:true}).click();
 await page.getByRole('heading',{name:'Gym & fitness'}).waitFor();
 await page.locator('[data-amenity-unpublished]').waitFor();
 await page.locator('.amenity-photo img').evaluate(img=>img.decode());
 await page.goBack();
 for(const [label,key] of [['Cosmetics & beauty','cosmetics'],['Recreation','recreation'],['Hotel shop','retail']]){
  await page.getByRole('link',{name:label,exact:true}).click();
  await page.getByRole('heading',{name:label,exact:true}).waitFor();
  const image=page.locator('.amenity-photo img');
  assert.equal(await image.getAttribute('src'),'/reference-media/amenities/'+key+'.webp');
  await image.evaluate(img=>img.decode());
  await page.goBack();
 }
 await page.getByRole('link',{name:'Spa & wellness',exact:true}).click();
 await page.getByRole('heading',{name:'Spa & wellness'}).waitFor();
 await page.locator('.amenity-photo img').evaluate(img=>img.decode());
 await page.getByText('One complimentary treatment per stay').waitFor();
 for(const value of ['10 am to 6 pm','Step-free entrance','Garden Suite','An appointment is required']){
  assert.equal(await page.getByText(value,{exact:true}).isVisible(),true);
 }
 await page.getByRole('link',{name:'Ask the hotel',exact:true}).click();
 const service=page.getByLabel('Service',{exact:true});
 await page.waitForFunction(()=>document.querySelector('#service-topic')?.value==='spa');
 assert.equal(await service.locator('option[value="facility_appointment"]').isDisabled(),true);
 await page.getByLabel('Full name').fill('QA Guest');
 await page.getByLabel('Email address').fill('guest@example.invalid');
 await page.getByLabel('Request details').fill('Please confirm whether spa appointments are available.');
 await page.getByRole('button',{name:'Send service request'}).click();
 await page.getByRole('button',{name:'Copy private code'}).waitFor();
 assert.match(issuedCode,/^[a-f0-9]{64}$/);
 await page.getByRole('link',{name:'Track this request'}).click();
 const referenceField=page.getByLabel('Request reference',{exact:true});
 const privateCode=page.getByLabel('Private tracking code',{exact:true});
 const track=page.getByRole('button',{name:'Track request',exact:true});
 const clear=page.getByRole('button',{name:'Clear tracking details'});
 const status=page.locator('[data-service-status]');
 assert.equal(await referenceField.inputValue(),reference);
 assert.equal(await privateCode.inputValue(),issuedCode);
 assert.equal(await privateCode.getAttribute('type'),'password');
 await track.click();
 await status.getByText('Received.',{exact:false}).waitFor();
 assert.deepEqual(requests.at(-1),{action:'track',reference,token:issuedCode});

 await clear.click();
 await referenceField.fill(reference.toLowerCase());
 await privateCode.fill(reference);
 const sent=requests.length;
 await track.click();
 await page.getByRole('alert').getByText('Paste the full 64 character private code',{exact:false}).waitFor();
 assert.equal(requests.length,sent);
 assert.equal(await privateCode.getAttribute('aria-invalid'),'true');

 await privateCode.fill('  '+issuedCode.slice(0,32).toUpperCase()+' '+issuedCode.slice(32)+'  ');
 await track.click();
 await status.getByText('Received.',{exact:false}).waitFor();
 assert.deepEqual(requests.at(-1),{action:'track',reference,token:issuedCode});

 await page.reload();
 assert.equal(await referenceField.inputValue(),reference);
 await clear.click();
 await privateCode.evaluate((field,bundle)=>{
  const clipboardData=new DataTransfer();
  clipboardData.setData('text/plain',bundle);
  field.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
 },reference+'\n'+issuedCode);
 assert.equal(await referenceField.inputValue(),reference);
 assert.equal(await privateCode.inputValue(),issuedCode);
 await track.click();
 await status.getByText('Received.',{exact:false}).waitFor();

 await privateCode.fill('0'.repeat(64));
 await track.click();
 await status.getByText('Check both values',{exact:false}).waitFor();
 assert.ok(!page.url().includes(issuedCode));
 await clear.click();
 assert.equal(await privateCode.inputValue(),'');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('hotel-os-latest-service-request')),null);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
 await page.evaluate(async room=>{
  const editor=document.createElement('div');
  editor.id='test-amenity-editor';
  document.getElementById('service-status').before(editor);
  const {loadAmenityEditor}=await import('/public-amenity-admin.js');
  window.testAmenityEditor=loadAmenityEditor(editor,[room],{});
 },room);
 const editor=page.locator('#test-amenity-editor details').filter({hasText:'Spa & wellness'});
 await editor.locator('summary').click();
 await editor.getByLabel('Price or complimentary access').fill('Included for Garden Suite guests');
 await editor.getByRole('button',{name:'Add room condition'}).click();
 await editor.getByLabel('Room type').selectOption(roomId);
 await editor.getByLabel('Access or price for this room').fill('One complimentary treatment');
 const details=await page.evaluate(()=>window.testAmenityEditor.read());
 assert.deepEqual(details.spa.roomTerms,[{roomTypeId:roomId,terms:'One complimentary treatment'}]);
 await editor.getByRole('button',{name:'Add room condition'}).click();
 await editor.getByLabel('Room type').last().selectOption(roomId);
 await editor.getByLabel('Access or price for this room').last().fill('Duplicate');
 assert.equal(await page.evaluate(()=>window.testAmenityEditor.read()),null);
 await context.close();
 console.log('Responsive amenity navigation, five images, room terms, manager inputs and private tracking PASS');
}finally{await browser.close();}
