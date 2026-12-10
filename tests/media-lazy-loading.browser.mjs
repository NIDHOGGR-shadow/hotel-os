// Isolated real Chromium, real image/video bytes, controlled catalog; no live writes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
const root=resolve('dist'),host='https://hotel-os-livid.vercel.app',storage='https://example.supabase.co',p='00000000-0000-4000-8000-000000000001';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const imageBytes=await readFile('reference-media/bungalow-bedroom-1.webp'),clipBytes=await readFile('reference-media/lobby-welcome.mp4');
const image=(kind,id,n)=>storage+'/storage/v1/object/public/hotel-media/'+p+'/'+kind+'/'+id+'/'+uid(n)+'.webp';
const rooms=Array.from({length:20},(_,i)=>({id:uid(10+i),name:'QA room '+i,capacity:2,nightlyRateMinor:2500000,roomCount:1,imageUrl:image('room-types',uid(10+i),100+i),gallery:[]}));
const dishes=Array.from({length:40},(_,i)=>({id:uid(1000+i),name:'QA dish '+i,category:'Breakfast',description:'QA only',priceMinor:250000,imageUrl:image('menu-items',uid(1000+i),2000+i),gallery:[]}));
const hero=storage+'/storage/v1/object/public/hotel-media/'+p+'/property-media/'+uid(999)+'.webp';
const video=storage+'/storage/v1/object/public/hotel-promo-video/'+p+'/property-video/'+uid(998)+'.mp4';
const catalog={propertyId:p,currency:'NGN',today:'2026-12-09',timeZone:'Africa/Lagos',referenceMediaEnabled:false,publicProfile:{version:1,name:'Isolated QA hotel',description:'Real media playback fixture',address:'',email:'',phone:'',logoUrl:null,heroUrl:hero,heroVideoUrl:video,listedServices:['dining']},roomTypes:rooms,menu:dishes,reviews:[]};
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript','.mp4':'video/mp4','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json'};
async function session(width,{holdHero=false,saveData=false,effectiveType='4g'}={}){
 const context=await browser.newContext({viewport:{width,height:740},reducedMotion:'no-preference'});
 await context.addInitScript(network=>{
  const connection=Object.assign(new EventTarget(),network);
  Object.defineProperty(navigator,'connection',{value:connection});
 },{saveData,effectiveType});
 const requests=[];let release;
 const gate=holdHero?new Promise(r=>release=r):Promise.resolve();
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());if(req.method()!=='GET')return route.abort();
  if(url.origin===storage){
   requests.push(url.href);
   if(url.href===hero)await gate;
   if(url.href===video)return route.fulfill({contentType:'video/mp4',body:clipBytes});
   if(url.pathname.endsWith('.webp'))return route.fulfill({contentType:'image/webp',body:imageBytes});
   return route.abort();
  }
  if(url.origin!==host)return route.abort();
  if(url.pathname==='/api/public-catalog')return route.fulfill({json:catalog});
  if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,contentType:'application/json',body:'{}'});
  const path=resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!path.startsWith(root+sep))return route.abort();
  try{return route.fulfill({body:await readFile(path),contentType:mime[extname(path)]||'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
 });
 return {context,requests,release:()=>release?.()};
}
async function scrollLoad(page,image,url,requests){
 const before=await image.getAttribute('src');assert.equal(before,null,'offscreen image has no assigned URL');
 assert.equal(requests.includes(url),false,'offscreen bytes were not requested');
 await image.scrollIntoViewIfNeeded();
 await image.evaluate(img=>new Promise((ok,fail)=>{
  if(img.complete&&img.naturalWidth>0){ok();return;}
  const timer=setTimeout(()=>fail(Error('Photo did not load after scrolling')),10000);
  img.addEventListener('load',()=>{clearTimeout(timer);ok()},{once:true});img.addEventListener('error',()=>{clearTimeout(timer);fail(Error('Photo failed'))},{once:true});
 }));
 assert.equal(await image.getAttribute('src'),url);
 assert.ok(requests.includes(url));assert.ok(await image.evaluate(img=>img.naturalWidth>0));
}
try{
 for(const width of [390,1440]){
  const s=await session(width,{holdHero:true});const page=await s.context.newPage();
  try{
   await page.goto(host+'/',{waitUntil:'domcontentloaded'});
   await page.locator('#welcomeMediaControls').waitFor();
   await page.waitForFunction(()=>document.querySelector('#publishedHeroPhoto').hasAttribute('src'));
   assert.ok(s.requests.includes(hero)||await page.locator('#publishedHeroPhoto').getAttribute('src')===hero);
   assert.equal(s.requests.includes(video),false,'video must not compete with the initial image');
   const last=page.locator('#roomGrid .room-card img').last();await last.waitFor({state:'attached'});
   assert.equal(await last.getAttribute('src'),null);
   assert.equal(s.requests.includes(rooms.at(-1).imageUrl),false);
   s.release();
   await page.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.1&&!document.querySelector('#welcomeVideo').paused,{},{timeout:15000});
   await scrollLoad(page,last,rooms.at(-1).imageUrl,s.requests);
   await page.waitForFunction(()=>document.querySelector('#welcomeVideo').paused);
   assert.equal(await page.locator('#welcomeVideo').evaluate(v=>v.hidden),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   console.log('Home '+width+'px: initial hero prioritized; video deferred; far room bytes deferred; video pauses offscreen PASS');
  }finally{s.release();await s.context.close();}
 }
 for(const settings of [{saveData:true},{effectiveType:'3g'}]){
  const s=await session(390,settings),page=await s.context.newPage();
  try{
   await page.goto(host+'/',{waitUntil:'load'});
   await page.locator('#welcomeMediaControls').waitFor();
   const last=page.locator('#roomGrid .room-card img').last();
   await last.evaluate(img=>{
    window.scrollBy({top:img.getBoundingClientRect().top-innerHeight-50,behavior:'instant'});
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   });
   assert.ok(await last.evaluate(img=>img.getBoundingClientRect().top>innerHeight));
   assert.equal(await last.getAttribute('src'),null,'a photo just below the viewport waits on a constrained connection');
   await scrollLoad(page,last,rooms.at(-1).imageUrl,s.requests);
   await page.locator('#welcomeVideoToggle').scrollIntoViewIfNeeded();
   assert.equal(s.requests.includes(video),false);
   assert.equal(await page.locator('#welcomeVideo').getAttribute('src'),null);
   await page.locator('#welcomeVideoToggle').click();
   await page.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.1);
   assert.ok(s.requests.includes(video));
  }finally{await s.context.close();}
 }
 const fast=await session(390),fastPage=await fast.context.newPage();
 try{
  await fastPage.goto(host+'/',{waitUntil:'load'});
  await fastPage.waitForFunction(()=>document.querySelector('#welcomeVideo').currentTime>.1);
  await fastPage.evaluate(()=>{
   navigator.connection.effectiveType='3g';
   navigator.connection.dispatchEvent(new Event('change'));
  });
  const welcome=fastPage.locator('#welcomeVideo');
  assert.equal(await welcome.getAttribute('src'),null);
  assert.equal(await welcome.evaluate(el=>el.paused&&el.hidden),true);
 }finally{await fast.context.close();}
 for(const [route,selector,url] of [['/rooms.html','#roomsGrid .card img',rooms.at(-1).imageUrl],['/dining.html','.priced-menu-item img',dishes.at(-1).imageUrl],['/gallery.html','#propertyGallery .catalog-photo-preview img',dishes.at(-1).imageUrl]]){
  const a=await session(390),q=await a.context.newPage();
  try{
   await q.goto(host+route,{waitUntil:'domcontentloaded'});
   const last=q.locator(selector).last();await last.waitFor({state:'attached'});
   await scrollLoad(q,last,url,a.requests);
   if(route==='/gallery.html'){
    await last.locator('..').click();await q.locator('dialog[open] img').waitFor();
    assert.equal(await q.locator('dialog[open] img').getAttribute('src'),url);
    await q.getByRole('button',{name:'Close photo'}).click();
   }
   console.log(route+': offscreen photo not fetched until scroll, full-size gallery remains usable PASS');
  }finally{await a.context.close();}
 }
 console.log('Viewport media request gating and welcome video on 3G, Data Saver and connection downgrade PASS');
}finally{await browser.close();}
