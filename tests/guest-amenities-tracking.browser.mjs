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
const catalog={propertyId,currency:'NGN',timeZone:'Africa/Lagos',today:'2026-12-10',roomTypes:[],publicProfile:null};
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css'};
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext({viewport:{width:390,height:840}});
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
 await page.locator('#experiences').getByRole('link',{name:'Hotel amenities'}).click();
 for(const name of ['Gym & fitness','Spa & wellness','Cosmetics & beauty','Recreation','Hotel shop']){
  assert.equal(await page.getByRole('link',{name,exact:true}).isVisible(),true);
 }
 await page.getByRole('link',{name:'Spa & wellness',exact:true}).click();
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
 await context.close();
 console.log('Mobile amenity discovery, receipt issuance, paste normalization, private tracking, and clearing PASS');
}finally{await browser.close();}
