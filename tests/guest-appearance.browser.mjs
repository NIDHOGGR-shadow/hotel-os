// Hosted browser check; no backend calls, provider actions, or simulated API success.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const root=resolve('dist'),mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const server=createServer(async(req,res)=>{
 if(req.method!=='GET'||req.url.startsWith('/api/')){res.writeHead(503);res.end();return}
 try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(root+sep)){res.writeHead(403);res.end();return}
  const body=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});res.end(body);
 }catch{res.writeHead(404);res.end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const colors={
 graphite:{base:'rgb(214, 181, 138)',hover:'rgb(196, 161, 118)',active:'rgb(177, 138, 98)',ink:'rgb(36, 32, 27)',outlineHover:'rgb(43, 41, 38)',outlineActive:'rgb(64, 56, 46)'},
 linen:{base:'rgb(48, 40, 32)',hover:'rgb(68, 58, 48)',active:'rgb(33, 27, 22)',ink:'rgb(255, 255, 255)',outlineHover:'rgb(237, 232, 223)',outlineActive:'rgb(222, 213, 200)'},
 pearl:{base:'rgb(49, 95, 115)',hover:'rgb(36, 77, 95)',active:'rgb(28, 63, 79)',ink:'rgb(255, 255, 255)',outlineHover:'rgb(231, 237, 240)',outlineActive:'rgb(215, 226, 232)'}
};
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox']});
let passed=0;
try{
 for(const width of [390,834,1440]){
  const context=await browser.newContext({viewport:{width,height:900},colorScheme:'light',reducedMotion:'reduce'});
  const page=await context.newPage();
  await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
  await page.goto(base+'/',{waitUntil:'domcontentloaded'});
  await page.locator('.hotel-theme-toggle').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-hotel-theme'),'graphite','Light-system fresh session must default to Graphite');
  const contacts=page.locator('.hotel-contact-compact a');
  assert.equal(await contacts.count(),2);
  assert.deepEqual(await contacts.evaluateAll(nodes=>nodes.map(n=>({href:n.getAttribute('href'),text:n.textContent,icon:!!n.querySelector('svg'),name:!!n.getAttribute('aria-label')}))),[{href:'https://wa.me/2348067050658',text:'',icon:true,name:true},{href:'mailto:samuelirenikase@gmail.com',text:'',icon:true,name:true}]);
  const footer=page.locator('footer .hotel-contact-icons a');assert.equal(await footer.count(),3);
  assert.ok(await page.locator('.hotel-drawer-link svg').count()>0);
  assert.ok(await page.locator('header .nav').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Header does not overflow at '+width);

  for(const theme of ['graphite','linen','pearl']){
   await page.locator('.hotel-theme-toggle').click();
   await page.locator('#hotelThemePanel button[data-hotel-theme='+theme+']').click();
   assert.equal(await page.locator('html').getAttribute('data-hotel-theme'),theme);
   const expected=colors[theme];
   const color=locator=>locator.evaluate(e=>{const c=getComputedStyle(e);return {background:c.backgroundColor,ink:c.color};});
   async function check(locator,baseColor,hoverColor,activeColor,ink=null){
    await locator.scrollIntoViewIfNeeded();await page.mouse.move(1,1);
    if(baseColor)assert.equal((await color(locator)).background,baseColor);
    await locator.hover();
    assert.equal((await color(locator)).background,hoverColor,theme+' '+width+' hover');
    if(ink)assert.equal((await color(locator)).ink,ink);
    await page.mouse.down();
    try{assert.equal((await color(locator)).background,activeColor,theme+' '+width+' pressed');}
    finally{await page.mouse.move(1,1);await page.mouse.up();}
    passed++;
   }
   await check(page.locator('.hero-book-now'),expected.base,expected.hover,expected.active,expected.ink);
   const outline=page.locator('#experienceCTA');
   if(await outline.isVisible())await check(outline,null,expected.outlineHover,expected.outlineActive);
   if(width===390)await check(page.locator('.hotel-bottom-nav .hotel-book-action'),expected.base,expected.hover,expected.active,expected.ink);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('.hotel-theme-toggle').waitFor();
   assert.equal(await page.locator('html').getAttribute('data-hotel-theme'),theme,'Saved appearance survives reload');
  }
  await page.goto(base+'/receipts.html',{waitUntil:'domcontentloaded'});
  assert.equal(await page.locator('h1').innerText(),'My receipts');
  assert.equal(await page.locator('details.receipt-help').evaluate(el=>el.open),false);
  await page.locator('details.receipt-help summary').click();
  assert.equal(await page.locator('details.receipt-help').evaluate(el=>el.open),true);
  assert.ok(await page.locator('#recoverReference').isVisible());
  await context.close();
 }
 console.log('PASS: '+passed+' actual hover and pressed-state browser checks across all guest themes and 390/834/1440px. Default and saved preferences also verified. No backend/payment claims.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
