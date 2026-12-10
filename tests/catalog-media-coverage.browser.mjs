// Real media bytes and an isolated catalog with names observed in the live property.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const host='https://hotel-os-livid.vercel.app',root=resolve('dist'),storage='https://example.supabase.co';
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),property=uid(1);
const roomNames=['Standard Room','Deluxe Room','Special Room','Presidential Room'];
const dishes=['Nigerian pepper soup','Suya platter','Beef steak','Local soup and swallow','Roast chicken with jollof','American breakfast','Tomato pasta','Cheesecake','French toast','Chocolate brownie','Nigerian breakfast','Grilled fish','Sweets & confections'];
const actual=(id,n)=>storage+'/storage/v1/object/public/hotel-media/'+property+'/room-types/'+id+'/'+uid(n)+'.webp';
const roomTypes=roomNames.map((name,i)=>({id:uid(10+i),name,capacity:2,nightlyRateMinor:2500000,roomCount:1,imageUrl:[0,2].includes(i)?actual(uid(10+i),100+i):null,gallery:[]}));
const menu=dishes.map((name,i)=>({id:uid(50+i),name,category:'Menu',description:'',priceMinor:250000,imageUrl:null,gallery:[]}));
const catalog={propertyId:property,currency:'NGN',today:'2026-12-10',timeZone:'Africa/Lagos',referenceMediaEnabled:true,publicProfile:{version:1,name:'Hotel',description:'',address:'',email:'',phone:'',logoUrl:null,heroUrl:null,listedServices:['dining']},roomTypes,menu,reviews:[]};
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript','.mp4':'video/mp4','.webp':'image/webp','.jpg':'image/jpeg','.json':'application/json'};
const image=await readFile('reference-media/bungalow-bedroom-1.webp');
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox','--autoplay-policy=no-user-gesture-required']});
await mkdir('catalog-media-coverage-evidence',{recursive:true});
async function session(width,data=catalog,origin=host){
 const context=await browser.newContext({viewport:{width,height:850},reducedMotion:'reduce'});
 await context.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url());if(req.method()!=='GET')return route.abort();
  if(u.origin===storage&&roomTypes.some(r=>r.imageUrl===u.href))return route.fulfill({contentType:'image/webp',body:image});
  if(u.origin!==origin)return route.abort();
  if(u.pathname==='/api/public-catalog')return route.fulfill({json:data});
  if(u.pathname.startsWith('/api/public-availability'))return route.fulfill({json:{propertyId:property,currency:'NGN',rooms:roomTypes.map(r=>({...r,availableRooms:1}))}});
  if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{}});
  const file=resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(root+sep))return route.abort();
  try{return route.fulfill({body:await readFile(file),contentType:mime[extname(file)]||'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
 });
 return context;
}
async function decodeAll(page,selector,count){
 await page.locator(selector).first().waitFor({state:'attached'});
 const nodes=await page.locator(selector).all();assert.equal(nodes.length,count,selector);
 for(const img of nodes){await img.scrollIntoViewIfNeeded();await img.evaluate(el=>new Promise((resolve,reject)=>{
  if(el.complete&&el.naturalWidth>0){resolve();return;}
  const t=setTimeout(()=>reject(Error('Photo not decoded: '+el.getAttribute('src'))),12000);
  el.addEventListener('load',()=>{clearTimeout(t);resolve()},{once:true});el.addEventListener('error',()=>{clearTimeout(t);reject(Error('Photo error'))},{once:true});
 }));assert.ok(await img.evaluate(el=>el.naturalWidth>0));}
}
try{
 for(const width of [390,834,1440]){
  const context=await session(width),page=await context.newPage();
  try{
   await page.goto(host+'/',{waitUntil:'domcontentloaded'});
   await page.locator('#roomGrid .room-card').first().waitFor();
   assert.equal(await page.locator('#roomGrid .room-card').count(),4);
   assert.equal(await page.locator('#roomGrid .reference-photo').count(),2);
   assert.equal(await page.locator('#roomGrid .room-detail-no-photo').count(),0);
   assert.equal(await page.locator('#welcomeMediaControls a').count(),0);
   await page.locator('#welcomeMediaControls').waitFor();assert.equal(await page.locator('footer #welcomeMediaCredit').isVisible(),true);
   assert.equal((await page.locator('#welcomeVideoToggle').innerText()).trim(),'');
   assert.equal(await page.locator('#welcomeVideoToggle').getAttribute('aria-label'),'Play background video');
   assert.equal(await page.locator('#welcomeVideoToggle').evaluate(b=>b.getBoundingClientRect().width>=44),true);
   await page.screenshot({path:'catalog-media-coverage-evidence/home-'+width+'.png'});
   await decodeAll(page,'#roomGrid .room-card img',4);
   await page.locator('#publishedDiningPhoto').scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('#publishedDiningPhoto').naturalWidth>0);
   assert.equal(await page.locator('#diningMediaCredit').isVisible(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);
   await page.goto(host+'/rooms.html',{waitUntil:'domcontentloaded'});await decodeAll(page,'#roomsGrid .card img',4);
   await page.goto(host+'/room-details.html?roomTypeId='+uid(11),{waitUntil:'domcontentloaded'});await decodeAll(page,'#roomDetail .reference-photo img',3);
   await page.goto(host+'/room-details.html?roomTypeId='+uid(13),{waitUntil:'domcontentloaded'});await decodeAll(page,'#roomDetail .reference-photo img',2);
   await page.goto(host+'/dining.html',{waitUntil:'domcontentloaded'});await decodeAll(page,'.priced-menu-item img',13);
   assert.equal(await page.locator('.priced-menu-item.menu-no-photo').count(),0);
   await page.goto(host+'/gallery.html',{waitUntil:'domcontentloaded'});await decodeAll(page,'#propertyGallery img',20);
   assert.equal(await page.locator('#propertyGallery .reference-photo').count(),18);
   console.log('Actual room/dish image decode and welcome control coverage '+width+'px PASS');
  }finally{await context.close();}
 }
 const c=await session(390,{...catalog,referenceMediaEnabled:false},'https://other-hotel.example'),q=await c.newPage();
 await q.goto('https://other-hotel.example/',{waitUntil:'domcontentloaded'});await q.locator('#roomGrid .room-card').first().waitFor();assert.equal(await q.locator('#roomGrid .reference-photo').count(),0);assert.equal(await q.locator('#roomGrid .room-img-empty').count(),2);assert.equal(await q.locator('#welcomeMediaControls').isVisible(),false);await c.close();
 console.log('Property media priority and non-showcase isolation PASS');
}finally{await browser.close();}
