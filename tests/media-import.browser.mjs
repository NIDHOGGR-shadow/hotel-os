// Actual media bytes in a hosted Chromium browser, with isolated network routes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.HOTEL_QA_PLAYWRIGHT);
const browser=await chromium.launch({executablePath:process.env.HOTEL_QA_CHROME,headless:true,args:['--no-sandbox']});
try{
 const context=await browser.newContext();
 const page=await context.newPage(),clip=await readFile('reference-media/lobby-welcome.mp4'),img=await readFile('reference-media/bungalow-bedroom-1.webp');
 await context.route('**/*',async route=>{
  const url=route.request().url();
  if(url==='https://media-test.example.test/')return route.fulfill({contentType:'text/html',body:'<!doctype html><label>Video<input id="video" type="file"></label><label>Photos<input id="photos" type="file" multiple></label>'});
  if(url==='https://media-files.example.com/clip.mp4')return route.fulfill({contentType:'video/mp4',body:clip,headers:{'Access-Control-Allow-Origin':'*'}});
  if(url==='https://media-files.example.com/room.webp')return route.fulfill({contentType:'image/webp',body:img,headers:{'Access-Control-Allow-Origin':'*'}});
  if(url==='https://media-files.example.com/page')return route.fulfill({contentType:'text/html',body:'<html>Not a file</html>',headers:{'Access-Control-Allow-Origin':'*'}});
  return route.abort();
 });
 await page.goto('https://media-test.example.test/');
 await page.evaluate(()=>{window.config={};window.staffScope=()=>({role:'owner'});window.staffCurrent=()=>true;});
 await page.addScriptTag({path:'dist/media-source-picker.js'});
 await page.addScriptTag({path:'dist/property-video-admin.js'});
 await page.evaluate(()=>{HotelMediaSources.attach(document.querySelector('#video'),{kind:'video'});HotelMediaSources.attach(document.querySelector('#photos'),{max:7});});
 const videoPanel=page.locator('.media-source-options').nth(0);
 await videoPanel.locator('summary').click();await videoPanel.locator('input').fill('https://media-files.example.com/clip.mp4');await videoPanel.getByRole('button',{name:'Import link'}).click();
 await page.waitForFunction(()=>HotelMediaSources.files(document.querySelector('#video')).length===1);
 const actual=await page.evaluate(async()=>{const file=HotelMediaSources.files(document.querySelector('#video'))[0];return {size:file.size,...await HotelPropertyVideo.prepare(file)};});
 assert.equal(actual.size,clip.length);assert.ok(actual.duration>1&&actual.duration<=30&&actual.width>0&&actual.height>0);
 const photos=page.locator('.media-source-options').nth(1);
 await photos.locator('summary').click();await photos.locator('input').fill('https://media-files.example.com/room.webp');await photos.getByRole('button',{name:'Import link'}).click();
 await page.waitForFunction(()=>HotelMediaSources.files(document.querySelector('#photos')).length===1);
 assert.equal(await page.evaluate(()=>HotelMediaSources.files(document.querySelector('#photos'))[0].size),img.length);
 await photos.locator('input').fill('https://media-files.example.com/page');await photos.getByRole('button',{name:'Import link'}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.media-source-options [role=status]')[1].textContent.includes('Links must point directly'));
 assert.equal(await page.evaluate(()=>HotelMediaSources.files(document.querySelector('#photos')).length),1);
 await page.locator('#video').setInputFiles({name:'local.mp4',mimeType:'video/mp4',buffer:clip});
 assert.equal(await page.evaluate(()=>HotelMediaSources.files(document.querySelector('#video'))[0].name),'local.mp4');
 await page.evaluate(()=>HotelMediaSources.clearAll());
 assert.equal(await page.evaluate(()=>HotelMediaSources.files(document.querySelector('#video')).length+HotelMediaSources.files(document.querySelector('#photos')).length),0);
 console.log('Actual local file, CORS link bytes, video decode, invalid-link rejection and session cleanup PASS');
 await context.close();
}finally{await browser.close();}
