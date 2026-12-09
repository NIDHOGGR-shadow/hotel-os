// Exact built frontend, isolated hosted browser. No actual property, staff or provider calls.
// Fixture tests exercise browser presentation/interaction only; they do not establish backend acceptance.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep,join} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const root=resolve('dist'),out=resolve('visual-screen-evidence');
await mkdir(join(out,'screenshots'),{recursive:true});
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8'};
const server=createServer(async(req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(req.method!=='GET'||path.startsWith('/api/')){res.writeHead(503,{'Content-Type':'application/json'});res.end('{"error":"Isolated QA: service unavailable"}');return}
 try{const file=resolve(root,'.'+(path==='/'?'/index.html':decodeURIComponent(path)));if(!file.startsWith(root+sep))throw Error('Path');const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(bytes);}catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const guest=['/','/about.html','/rooms.html','/room-details.html?roomTypeId=00000000-0000-4000-8000-000000000001','/book.html','/dining.html','/events.html','/experiences.html','/services.html','/offers.html','/gallery.html','/contact.html','/stay.html','/receipts.html','/support.html','/food-receipt.html','/payment-callback.html'];
const staff=['/manage.html','/admin-reconciliation.html','/marketing-dashboard.html'];
const widths=[320,390,834,1440],guestThemes=['graphite','linen','pearl'],staffThemes=['light','dark'];
const staffRoles=['owner','manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'];
const property='00000000-0000-4000-8000-000000000009',user='00000000-0000-4000-8000-000000000008';
const otherOrigin='https://visual-qa.supabase.co';
const today=()=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Africa/Lagos',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(t=>parts.find(p=>p.type===t).value).join('-')};
const shift=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const fixtureRooms=[{id:'00000000-0000-4000-8000-000000000001',name:'QA Standard room',capacity:2,availableRooms:2,nightlyRateMinor:2000000,roomCount:2},{id:'00000000-0000-4000-8000-000000000002',name:'QA Deluxe room',capacity:3,availableRooms:1,nightlyRateMinor:4000000,roomCount:1}];
const fixtureCatalog={propertyId:property,currency:'NGN',timeZone:'Africa/Lagos',today:today(),roomTypes:fixtureRooms.map((r,i)=>({...r,imageUrl:otherOrigin+'/storage/v1/object/public/hotel-media/'+property+'/room-types/'+r.id+'/00000000-0000-4000-8000-00000000000'+(i+4)+'.jpg',gallery:[]})),menu:[],reviews:[],publicProfile:{version:1,name:'Visual QA only',description:'Isolated visual test data',address:'',email:'qa@example.invalid',phone:'+12025550123',logoUrl:null,heroUrl:null,listedServices:[]}};
const json=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS'},body:JSON.stringify(data)});
const slug=s=>s.replace(/^\//,'').split('?')[0].replace(/\.html$/,'')||'home';
const results=[];
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox']});
const axePath=process.env.HOTEL_QA_AXE;
const axeSource=axePath?await readFile(axePath,'utf8'):null;
const capture=(name)=>join(out,'screenshots',name+'.png');
async function open(width,theme,kind,fixture=null){
 const context=await browser.newContext({viewport:{width,height:900},colorScheme:theme==='graphite'||theme==='dark'?'dark':'light',reducedMotion:'reduce'});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(({theme,kind,role})=>{try{if(kind==='staff')localStorage.setItem('hotel-os-staff-appearance',theme);else localStorage.setItem('hotel-os-appearance',theme);if(role)sessionStorage.setItem('hotel-os-staff-session',JSON.stringify({access_token:'visual-test-only',refresh_token:'visual-test-only',expiresAt:Date.now()+3600000}));}catch{}},{theme,kind,role:fixture?.role||null});
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url()),method=request.method();
  if(method==='OPTIONS'&&url.origin===otherOrigin)return route.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'GET, POST, OPTIONS'}});
  if(fixture?.booking&&url.origin===origin&&url.pathname==='/api/public-catalog'&&method==='GET')return json(route,fixtureCatalog);
  if(fixture?.booking&&url.origin===origin&&url.pathname==='/api/public-availability'&&method==='GET')return json(route,{rooms:fixtureRooms});
  if(fixture?.booking&&url.origin===otherOrigin&&url.pathname.startsWith('/storage/v1/object/public/hotel-media/')&&method==='GET'){
   // Neutral, explicitly labelled test artwork; not property photography.
   const fill=url.pathname.includes(fixtureRooms[0].id)?'#96795c':'#6e7a82';
   return route.fulfill({status:200,contentType:'image/svg+xml',headers:{'access-control-allow-origin':'*'},body:'<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400"><rect width="640" height="400" fill="'+fill+'"/><rect x="20" y="20" width="600" height="360" fill="none" stroke="#fff" stroke-width="4"/><text x="320" y="205" text-anchor="middle" fill="#fff" font-size="28">VISUAL QA ONLY</text></svg>'});
  }
  if(fixture?.role){
   if(url.origin===origin&&url.pathname==='/api/staff-config'&&method==='GET')return json(route,{supabaseUrl:otherOrigin,anonKey:'visual-test-public-key',propertyId:property});
   if(url.origin===otherOrigin&&url.pathname==='/auth/v1/user'&&method==='GET')return json(route,{id:user,email:'qa@example.invalid'});
   if(url.origin===otherOrigin&&url.pathname.startsWith('/rest/v1/rpc/'))return json(route,{error:'No invitation claim in visual QA'},403);
   if(url.origin===origin&&url.pathname==='/api/operations'&&method==='GET'){
    if(url.searchParams.get('resource')==='staff_memberships')return json(route,{data:[{user_id:user,property_id:property,active:true,role:fixture.role}]});
    return json(route,{data:[]});
   }
   if(url.origin===origin&&url.pathname==='/api/operations'&&method==='POST'&&['list_staff_access','list_staff_invites','hotel_public_profiles'].includes(url.searchParams.get('action')))return json(route,{data:[]});
  }
  // Explicitly deny all other writes and all external network traffic.
  if(url.origin===origin&&method==='GET')return route.continue();
  return route.abort();
 });
 return {context,page,errors};
}
async function inspect(page,errors,info,{screenshot=false,axe=false,themeAttr=true}={}){
 const row={...info,failures:[],violations:[]};
 try{
  const view=await page.evaluate(()=>{const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';const w=document.documentElement.clientWidth;return {width:w,scroll:document.documentElement.scrollWidth,main:[...document.querySelectorAll('main')].filter(visible).length,headings:[...document.querySelectorAll('h1')].filter(visible).length,guestTheme:document.documentElement.dataset.hotelTheme,staffTheme:document.documentElement.dataset.staffTheme,overflow:[...document.querySelectorAll('main *')].filter(e=>visible(e)&&e.getBoundingClientRect().right>w+4&&!e.closest('.table-wrap,.daily-table-wrap,.scroll,.admin-tabs,.finance-table-wrap')).slice(0,5).map(e=>e.tagName+(e.id?'#'+e.id:''))}});
  row.layout=view;
  if(view.scroll>view.width+2)row.failures.push('horizontal document overflow '+view.scroll+'/'+view.width+' '+view.overflow.join(','));
  if(view.main!==1)row.failures.push('visible main count '+view.main);
  if(view.headings<1)row.failures.push('missing visible H1');
  if(themeAttr&&(info.kind==='staff'?view.staffTheme:view.guestTheme)!==info.theme)row.failures.push('theme mismatch');
  if(errors.length)row.failures.push(...errors.map(e=>'page error: '+e));
  if(axe&&axeSource){if(!await page.evaluate(()=>!!window.axe))await page.evaluate(axeSource+'\n;void 0');const a=await page.evaluate(async()=>window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));row.violations=a.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary})).slice(0,8)}));}
  if(screenshot){const filename=info.case+'.png';await page.screenshot({path:join(out,'screenshots',filename),fullPage:true,animations:'disabled'});row.screenshot=filename;}
 }catch(e){row.failures.push(e.message);}
 results.push(row);console.log(JSON.stringify({case:row.case,failures:row.failures,violations:row.violations}));
 return row;
}
async function staticCase(path,width,theme,kind){
 const {context,page,errors}=await open(width,theme,kind);
 const key='static-'+slug(path)+'-'+width+'-'+theme;
 try{const response=await page.goto(origin+path,{waitUntil:'networkidle',timeout:20000});assert.equal(response.status(),200);await inspect(page,errors,{case:key,path,width,theme,kind,mode:'unavailable-services'},{screenshot:width===390||width===1440,axe:width===390});}
 catch(e){results.push({case:key,path,width,theme,kind,mode:'unavailable-services',failures:[e.message],violations:[]});console.error(key,e.message);}
 finally{await context.close();}
}
async function bookingCase(width,theme){
 const {context,page,errors}=await open(width,theme,'guest',{booking:true});
 const key='booking-fixture-'+width+'-'+theme;
 try{
  const start=shift(fixtureCatalog.today,2),end=shift(fixtureCatalog.today,4);
  await page.goto(origin+'/book.html?checkIn='+start+'&checkOut='+end+'&guests=2',{waitUntil:'networkidle'});
  if(await page.locator('#availableRooms .room-option').count()===0)await page.locator('#availabilityForm button[type=submit]').click();
  await page.locator('#availableRooms .room-option').first().waitFor({timeout:10000});
  assert.equal(await page.locator('#availableRooms .room-option').count(),2);
  assert.equal(await page.locator('#availableRooms img').count(),2);
  for(const image of await page.locator('#availableRooms img').all()){
   await image.scrollIntoViewIfNeeded();
   await image.evaluate(img=>new Promise((resolve,reject)=>{
    if(img.complete&&img.naturalWidth>0){resolve();return;}
    const timer=setTimeout(()=>reject(Error('Photo did not load after scrolling')),10000);
    img.addEventListener('load',()=>{clearTimeout(timer);resolve()},{once:true});img.addEventListener('error',()=>{clearTimeout(timer);reject(Error('Photo failed'))},{once:true});
   }));
   assert.ok(await image.evaluate(img=>img.naturalWidth>0));
  }
  await page.locator('#availableRooms .room-option').first().scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#availableRooms .room-option button').first().innerText(),'Book now');
  await inspect(page,errors,{case:key+'-rooms',path:'/book.html',width,theme,kind:'guest',mode:'controlled-catalog-fixture'},{screenshot:true,axe:width===390});
  await page.locator('#availableRooms .room-option button').first().click();await page.locator('#payForm').waitFor({state:'visible'});
  assert.equal(await page.locator('#amount').innerText(),new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',minimumFractionDigits:2,maximumFractionDigits:2}).format(fixtureRooms[0].nightlyRateMinor*2/100));
  await inspect(page,errors,{case:key+'-checkout',path:'/book.html',width,theme,kind:'guest',mode:'controlled-catalog-fixture'},{screenshot:true,axe:width===390});
 }catch(e){results.push({case:key,path:'/book.html',width,theme,kind:'guest',mode:'controlled-catalog-fixture',failures:[e.message],violations:[]});console.error(key,e.message);}
 finally{await context.close();}
}
async function roleCase(role,width,theme){
 const {context,page,errors}=await open(width,theme,'staff',{role});
 const key='role-fixture-'+role+'-'+width+'-'+theme;
 try{
  await page.goto(origin+'/manage.html',{waitUntil:'networkidle',timeout:20000});
  if(role==='owner'||role==='manager'){
   await page.locator('#dashboardSection').waitFor({state:'visible',timeout:10000});
   const tabs=page.locator('.admin-sidebar button[data-tab]:visible'),names=await tabs.evaluateAll(nodes=>nodes.map(n=>n.dataset.tab));
   assert.equal(names.includes('staff'),role==='owner');assert.equal(names.length,role==='owner'?11:10);
   for(const name of names){
    await page.locator('.admin-sidebar button[data-tab="'+name+'"]').click();await page.locator('#'+name+'Tab').waitFor({state:'visible'});if(name!=='daily')assert.equal(await page.locator('#publishGuide').isVisible(),false,'First-room guide belongs to Overview');assert.equal(await page.locator('.admin-sidebar button[data-tab="'+name+'"]').getAttribute('aria-selected'),'true');
    await inspect(page,errors,{case:key+'-'+name,path:'/manage.html',width,theme,kind:'staff',role,tab:name,mode:'controlled-role-fixture'},{screenshot:true,axe:width===390});
   }
  }else{
   await page.locator('#staffWorkspace').waitFor({state:'visible',timeout:10000});
   assert.equal(await page.locator('#dashboardSection').isVisible(),false);
   await inspect(page,errors,{case:key,path:'/manage.html',width,theme,kind:'staff',role,mode:'controlled-role-fixture'},{screenshot:true,axe:width===390});
  }
 }catch(e){results.push({case:key,path:'/manage.html',width,theme,kind:'staff',role,mode:'controlled-role-fixture',failures:[e.message],violations:[]});console.error(key,e.message);}
 finally{await context.close();}
}
async function pool(tasks,workers=4){let n=0;await Promise.all(Array.from({length:workers},async()=>{while(n<tasks.length){const fn=tasks[n++];await fn();}}));}
try{
 const tasks=[];
 for(const width of widths)for(const theme of guestThemes)for(const path of guest)tasks.push(()=>staticCase(path,width,theme,'guest'));
 for(const width of widths)for(const theme of staffThemes)for(const path of staff)tasks.push(()=>staticCase(path,width,theme,'staff'));
 await pool(tasks,4);
 await pool(widths.flatMap(width=>guestThemes.map(theme=>()=>bookingCase(width,theme))),3);
 await pool(widths.flatMap(width=>staffThemes.flatMap(theme=>staffRoles.map(role=>()=>roleCase(role,width,theme)))),3);
}finally{
 await browser.close();await new Promise(r=>server.close(r));
 results.sort((a,b)=>a.case.localeCompare(b.case));
 const totals={cases:results.length,layoutAndInteractionPass:results.filter(r=>!r.failures.length).length,layoutAndInteractionFail:results.filter(r=>r.failures.length).length,axeCases:results.filter(r=>r.layout&&r.width===390).length,axeViolationCases:results.filter(r=>r.violations.length).length,screenshots:results.filter(r=>r.screenshot).length};
 await writeFile(join(out,'report.json'),JSON.stringify({commit:process.env.GITHUB_SHA||null,scope:'Isolated static/fault and controlled catalog/role fixture browser evidence; no actual property authentication, writes or payments.',totals,results},null,2));
 console.log('SCREEN MATRIX '+JSON.stringify(totals));
 if(totals.layoutAndInteractionFail||totals.axeViolationCases)process.exitCode=1;
}
