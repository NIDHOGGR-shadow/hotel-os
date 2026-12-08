import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {inflateSync} from 'node:zlib';
import {encodeReceiptPng} from '../server/receipt-qr-png.js';
import jsQR from 'jsqr';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const food='food-00000000-0000-4000-8000-000000000002',room='hotel-00000000-0000-4000-8000-000000000003';
function pixels(ref){
 const png=encodeReceiptPng(ref),idat=[];
 for(let pos=8;pos<png.length;){const len=png.readUInt32BE(pos);if(png.toString('ascii',pos+4,pos+8)==='IDAT')idat.push(png.subarray(pos+8,pos+8+len));pos+=len+12;}
 const raw=inflateSync(Buffer.concat(idat)),out=new Uint8ClampedArray(240*240*4);
 for(let y=0;y<240;y++){assert.equal(raw[y*241],0);for(let x=0;x<240;x++){const i=(y*240+x)*4;out[i]=out[i+1]=out[i+2]=raw[y*241+x+1];out[i+3]=255;}}
 return out;
}
function harness({native,software=jsQR,frame=pixels(food),load}={}){
 const requests=[],calls=[],scripts=[],canvas={getContext(){return{drawImage(v,x,y,w,h){calls.push({w,h});},getImageData(){return {data:frame};}};}};
 const win={BarcodeDetector:native};if(software)win.jsQR=software;
 const document={createElement(tag){if(tag==='canvas')return canvas;const script={remove(){}};scripts.push(script);return script;},head:{appendChild(script){requests.push(script.src);if(load)load(script,win);}}};
 runInNewContext(source('staff-qr-decoder.js'),{window:win,document,setTimeout,clearTimeout});
 return {create:win.HotelReceiptDecoder.create,requests,calls,scripts};
}
const video={readyState:2,videoWidth:240,videoHeight:240};
test('real production room and food PNGs decode with the shipped software decoder',async()=>{
 for(const reference of [food,room]){
  const frame=pixels(reference),h=harness({frame});const detector=await h.create();
  const decoded=await detector.detect(video);assert.equal(decoded.length,1);assert.equal(decoded[0].rawValue,reference);assert.equal(h.requests.length,0);
 }
});
test('native QR decoder remains preferred; no fallback script or canvas is used',async()=>{
 class Native{static async getSupportedFormats(){return ['qr_code'];}async detect(){return [{rawValue:room}];}}
 const h=harness({native:Native,software:null});const d=await h.create();
 assert.equal((await d.detect(video))[0].rawValue,room);assert.equal(h.requests.length,0);assert.equal(h.calls.length,0);
});
test('native support or decoding failure falls back to actual RGBA decoding',async()=>{
 class Unsupported{static async getSupportedFormats(){return ['ean_13'];}}
 class Broken{static async getSupportedFormats(){return ['qr_code'];}async detect(){throw Error('Unavailable');}}
 for(const native of [Unsupported,Broken]){const h=harness({native});assert.equal((await (await h.create()).detect(video))[0].rawValue,food);}
});
test('fallback loads same-origin decoder once, retries failures, and caps pixel work',async()=>{
 let loads=0;const h=harness({software:null,load(script,win){loads++;if(loads===1)script.onerror();else{win.jsQR=()=>null;script.onload();}}});
 await assert.rejects(h.create(),/QR decoder unavailable/);const [a,b]=await Promise.all([h.create(),h.create()]);
 assert.equal(loads,2);assert.ok(h.requests.every(p=>p==='/receipt-qr-decoder.js'));
 assert.equal((await a.detect({readyState:1,videoWidth:0,videoHeight:0})).length,0);
 assert.equal((await b.detect({readyState:2,videoWidth:1920,videoHeight:1080})).length,0);
 assert.deepEqual(h.calls,[{w:960,h:540}]);
});
function el(){return {hidden:false,disabled:false,value:'',textContent:'',handlers:{},setAttribute(){},addEventListener(k,v){this.handlers[k]=v;},pause(){},async play(){},scrollIntoView(){}};}
const tick=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
function scanner({waitStream=false,decoded=food}={}){
 const nodes=Object.fromEntries(['financePanel','receiptResult','receiptId','receiptCamera','scanReceipt','redeemReceipt','checkReceipt','receiptPaymentState','receiptAttendanceState','verifyReceipt','signOut'].map(k=>[k,el()]));
 let stopped=0,resolveStream;const track={stop(){stopped++},addEventListener(){}},stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
 const pending=new Promise(r=>resolveStream=r),timers=new Map(),calls=[];let n=0;
 const win={isSecureContext:true,HotelReceiptDecoder:{async create(){return {async detect(){return [{rawValue:decoded}];}};}},addEventListener(){}};
 const document={getElementById:k=>nodes[k],hidden:false,addEventListener(){}};
 runInNewContext(source('staff-receipt.js'),{window:win,document,navigator:{mediaDevices:{getUserMedia:()=>waitStream?pending:Promise.resolve(stream)}},AbortController,withToken:async()=> 'synthetic-session',Intl,Date,
 fetch:async(url,opts)=>{calls.push({url,method:opts.method??'GET'});return {ok:true,json:async()=>({reference:food,kind:'food',verified:true,canRedeem:true,amountMinor:10000,redeemedAt:null,workflowVersion:2,item:'QA item',quantity:1,delivery:'table'})};},
 setTimeout:(fn,ms)=>{timers.set(++n,{fn,ms});return n},clearTimeout:id=>timers.delete(id)});
 return {nodes,win,timers,calls,stopped:()=>stopped,resolveStream:()=>resolveStream(stream)};
}
test('camera scan only verifies; no attendance write occurs without explicit confirmation',async()=>{
 const h=scanner();await h.nodes.scanReceipt.onclick();const frame=[...h.timers.values()].find(t=>t.ms===150);assert.ok(frame);await frame.fn();await tick();
 assert.equal(h.nodes.receiptId.value,food);assert.equal(h.stopped(),1);assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');assert.equal(h.nodes.redeemReceipt.hidden,false);
});
test('manual editing cancels pending camera permission; late stream is immediately stopped',async()=>{
 const h=scanner({waitStream:true});const task=h.nodes.scanReceipt.onclick();await tick();
 h.nodes.receiptId.value=room;h.nodes.receiptId.handlers.input();h.resolveStream();await task;
 assert.equal(h.stopped(),1);assert.equal(h.nodes.receiptId.value,room);assert.equal(h.nodes.receiptCamera.hidden,true);assert.equal(h.calls.length,0);
});
test('foreign QR content never initiates verification',async()=>{
 const h=scanner({decoded:'https://example.invalid/'+food});await h.nodes.scanReceipt.onclick();
 await [...h.timers.values()].find(t=>t.ms===150).fn();
 assert.equal(h.calls.length,0);assert.match(h.nodes.receiptResult.textContent,/not a Hotel OS receipt/);await h.nodes.scanReceipt.onclick();assert.equal(h.stopped(),1);
});
test('both scanner surfaces load the checked-in adapter before staff receipt code',()=>{
 for(const path of ['manage.html','admin-reconciliation.html']){const html=source(path);assert.ok(html.indexOf('src="/staff-qr-decoder.js"')>0);assert.ok(html.indexOf('src="/staff-qr-decoder.js"')<html.indexOf('src="/staff-receipt.js'));}
});
