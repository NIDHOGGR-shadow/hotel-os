// Isolated real-media rendering; never contacts the production API or payment providers.
import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const host='https://hotel-os-livid.vercel.app',root=resolve('dist'),uuid='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript','.mp4':'video/mp4','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json'};
const catalog={propertyId:uuid,currency:'NGN',today:'2026-12-09',timeZone:'Africa/Lagos',publicProfile:null,referenceMediaEnabled:true,menu:[],reviews:[],roomTypes:[{id,name:'Standard Room',capacity:2,nightlyRateMinor:2500000,roomCount:1,imageUrl:null,gallery:[]},{id:other,name:'Executive Suite',capacity:2,nightlyRateMinor:4500000,roomCount:1,imageUrl:null,gallery:[]}]};
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
await mkdir('welcome-video-evidence',{recursive:true});
async function contextFor(width,reducedMotion,origin=host,data=catalog){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion});
 let videoRequests=0;
 await context.route('**/*',async route=>{
  const request=route.request(),u=new URL(request.url());
  if(request.method()!=='GET')return route.abort();
  if(u.origin==='https://example.supabase.co'&&u.pathname==='/storage/v1/object/public/hotel-promo-video/'+uuid+'/property-video/'+id+'.mp4'){
   videoRequests++;return route.fulfill({body:await readFile('reference-media/lobby-welcome.mp4'),contentType:'video/mp4'});
  }
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/api/public-catalog')return route.fulfill({json:data});
  if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'{}',contentType:'application/json'});
  const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+sep))return route.abort();
  try{if(u.pathname.endsWith('.mp4'))videoRequests++;return route.fulfill({body:await readFile(file),contentType:mime[extname(file)]||'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
 });
 return {context,requests:()=>videoRequests};
}
try{
 for(const width of [320,390,834,1440,1920]){
  const {context,requests}=await contextFor(width,'no-preference');
  const page=await context.newPage();await page.goto(host+'/',{waitUntil:'domcontentloaded'});
  await page.locator('#welcomeMediaControls').waitFor();
  await page.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.15&&!document.querySelector('#welcomeVideo').hidden,{},{timeout:15000});
  assert.ok(requests()>0);assert.ok(await page.locator('#welcomeVideo').evaluate(v=>v.muted&&v.loop&&v.playsInline));
  assert.equal(await page.locator('.hero-content').evaluate(e=>e.contains(document.querySelector('#welcomeVideo'))),true);
  const layout=await page.evaluate(()=>{
   const bounds=selector=>document.querySelector(selector).getBoundingClientRect().toJSON();
   return {width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
    hero:bounds('.hero-content'),video:bounds('#welcomeVideo'),title:bounds('#home-title'),
    book:bounds('.hero-book-now'),explore:bounds('#experienceCTA'),booking:bounds('#heroBooking')};
  });
  const center=box=>box.left+box.width/2;
  assert.ok(layout.scrollWidth<=layout.width+2,`Page overflows at ${width}px`);
  assert.ok(Math.abs(layout.video.left)<=1&&Math.abs(layout.video.right-layout.width)<=1,`Video must span the viewport at ${width}px`);
  assert.equal(layout.video.height,layout.hero.height);
  assert.ok(Math.abs(center(layout.title)-layout.width/2)<=1);
  assert.ok(Math.abs((layout.book.left+layout.explore.right)/2-layout.width/2)<=1);
  assert.ok(Math.abs(layout.book.top-layout.explore.top)<=1&&layout.book.top>layout.hero.top+layout.hero.height*.55);
  assert.ok(layout.booking.top>=layout.hero.bottom&&layout.booking.top-layout.hero.bottom<=28);
  assert.equal(await page.locator('.hero-content .hero-book-now').getAttribute('href'),'/book.html');
  assert.equal(await page.locator('#experienceCTA').getAttribute('href'),'#experiences');
  await page.locator('#welcomeVideoToggle').click();await page.waitForFunction(()=>document.querySelector('#welcomeVideo').paused);
  assert.equal(await page.locator('#welcomeVideoToggle').getAttribute('aria-label'),'Play background video');
  assert.equal((await page.locator('#welcomeVideoToggle').innerText()).trim(),'');
  assert.equal(await page.locator('#welcomeMediaControls a').count(),0);
  assert.equal(await page.locator('footer #welcomeMediaCredit').isVisible(),true);
  assert.equal(await page.locator('#welcomeVideo').evaluate(v=>v.hidden),true);
  await page.locator('#welcomeVideoToggle').click();await page.waitForFunction(()=>!document.querySelector('#welcomeVideo').paused);
  await page.locator('#roomGrid .reference-photo').first().waitFor();assert.equal(await page.locator('#roomGrid .reference-photo').count(),2);
  await page.screenshot({path:'welcome-video-evidence/hero-'+width+'.png'});
  await context.close();
 }
 const reduced=await contextFor(390,'reduce');const page=await reduced.context.newPage();
 await page.goto(host+'/',{waitUntil:'domcontentloaded'});await page.locator('#welcomeMediaControls').waitFor();
 await page.locator('#welcomePoster').evaluate(img=>img.decode());assert.equal(reduced.requests(),0);
 assert.equal(await page.locator('#welcomeVideo').evaluate(v=>v.paused),true);
 await page.locator('#welcomeVideoToggle').click();await page.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.15&&!document.querySelector('#welcomeVideo').hidden,{},{timeout:15000});
 assert.ok(reduced.requests()>0);
 await page.goto(host+'/room-details.html?roomTypeId='+id,{waitUntil:'domcontentloaded'});
 await page.locator('#roomDetail .reference-photo').first().waitFor();assert.equal(await page.locator('#roomDetail .reference-photo').count(),2);
 await reduced.context.close();
 const isolated=await contextFor(390,'no-preference','https://other-hotel.example');const q=await isolated.context.newPage();await q.goto('https://other-hotel.example/',{waitUntil:'domcontentloaded'});await q.locator('#roomGrid .room-card').first().waitFor();assert.equal(await q.locator('#welcomeMediaControls').isVisible(),false);assert.equal(await q.locator('.reference-photo').count(),0);assert.equal(isolated.requests(),0);await isolated.context.close();
 const propertyVideo={...catalog,referenceMediaEnabled:false,publicProfile:{version:1,name:'Actual QA property',description:'',address:'',email:'',phone:'',logoUrl:null,heroUrl:null,heroVideoUrl:'https://example.supabase.co/storage/v1/object/public/hotel-promo-video/'+uuid+'/property-video/'+id+'.mp4',listedServices:[]}};
 const actual=await contextFor(834,'no-preference','https://other-hotel.example',propertyVideo);
 const actualPage=await actual.context.newPage();await actualPage.goto('https://other-hotel.example/',{waitUntil:'domcontentloaded'});await actualPage.locator('#welcomeMediaControls').waitFor();
 await actualPage.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.15&&!document.querySelector('#welcomeVideo').hidden,{},{timeout:15000});
 assert.equal(await actualPage.locator('footer #welcomeMediaCredit').isVisible(),false);assert.ok(actual.requests()>0);
 await actualPage.evaluate(()=>window.dispatchEvent(new CustomEvent('hotel:property-updated',{detail:{...HotelPropertyUI.catalogData,publicProfile:{...HotelPropertyUI.catalogData.publicProfile,heroVideoUrl:null}}})));
 await actualPage.waitForFunction(()=>document.querySelector('#welcomeMediaControls').hidden&&!document.querySelector('#welcomeVideo').hasAttribute('src'));
 await actual.context.close();
 console.log('Welcome background playback, pause, reduced-motion fallback, 5 viewports, room sets and host isolation PASS');
}finally{await browser.close();}
