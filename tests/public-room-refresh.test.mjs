import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const propertyId='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002';
const catalog=name=>({propertyId,currency:'NGN',roomTypes:[{id,name,nightlyRateMinor:2500000,capacity:2}]});
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
const flush=async()=>{for(let i=0;i<10;i++)await Promise.resolve();};
function element(tag='div'){
 return {tag,children:[],attributes:{},handlers:{},textContent:'',append(...items){this.children.push(...items)},replaceChildren(){this.children=[]},setAttribute(k,v){this.attributes[k]=v},addEventListener(k,v){this.handlers[k]=v}};
}
function fixture(){
 const root=element(),status=element(),initial=deferred(),events=[],listeners=new Map();
 let reloads=0;
 const window={HotelGuest:{catalog:initial.promise,loadCatalog(){reloads++;return Promise.resolve(catalog('Recovered room'));}},addEventListener(name,fn){const existing=listeners.get(name)||[];existing.push(fn);listeners.set(name,existing);},dispatchEvent(event){events.push(event.type);for(const fn of listeners.get(event.type)||[])fn(event);}};
 class CustomEvent{constructor(type,options={}){this.type=type;this.detail=options.detail;}}
 const context={window,URL,Intl,CustomEvent,document:{getElementById:name=>name==='roomGrid'?root:name==='roomCatalogStatus'?status:null,createElement:element}};
 runInNewContext(source('public-catalog-ui.js'),context);
 runInNewContext(source('live-room-catalog.js'),context);
 return {root,status,initial,events,reloads:()=>reloads,emit:(name,detail)=>window.dispatchEvent(new CustomEvent(name,{detail}))};
}
const textOf=node=>[node.textContent,...node.children.map(textOf)].join(' ');
test('another component can recover rooms and notify photo consumers after the first catalog failed',async()=>{
 const h=fixture();
 h.initial.reject(Error('offline'));await flush();
 assert.match(textOf(h.status),/could not be loaded/);
 assert.match(textOf(h.root),/Try again/);
 h.emit('hotel:property-updated',catalog('Fresh room'));await flush();
 assert.match(textOf(h.root),/Fresh room/);
 assert.equal(h.root.attributes['aria-busy'],'false');
 assert.ok(h.events.includes('hotel:catalog-updated'));
 assert.equal(h.reloads(),0);
});
test('a newer property result supersedes a delayed initial result without requesting again',async()=>{
 const h=fixture();h.emit('hotel:property-updated',catalog('Current room'));await flush();
 h.initial.resolve(catalog('Stale room'));await flush();
 assert.match(textOf(h.root),/Current room/);assert.doesNotMatch(textOf(h.root),/Stale room/);
 assert.equal(h.events.filter(x=>x==='hotel:catalog-updated').length,1);
 assert.equal(h.reloads(),0);
});
test('a failed property refresh removes previously published room links and notifies photo consumers',async()=>{
 const h=fixture();h.initial.resolve(catalog('Previous room'));await flush();
 assert.match(textOf(h.root),/Previous room/);
 h.emit('hotel:property-unavailable');await flush();
 assert.doesNotMatch(textOf(h.root),/Previous room|Check availability/);
 assert.match(textOf(h.root),/Try again/);
 assert.match(textOf(h.status),/could not be loaded/);
 assert.ok(h.events.includes('hotel:catalog-unavailable'));
 assert.equal(h.root.attributes['aria-busy'],'false');
 assert.equal(h.reloads(),0);
});
