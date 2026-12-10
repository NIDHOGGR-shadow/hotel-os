import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('../live-room-catalog.js',import.meta.url),'utf8');
const id='00000000-0000-4000-8000-000000000002';
const propertyId='00000000-0000-4000-8000-000000000001',currency='NGN';
const cover=`https://example.supabase.co/storage/v1/object/public/hotel-media/${propertyId}/room-types/${id}/00000000-0000-4000-8000-000000000011.jpg`;
const gallery=`https://example.supabase.co/storage/v1/object/public/hotel-media/${propertyId}/room-types/${id}/00000000-0000-4000-8000-000000000012.jpg`;
const room={id,name:'Hotel King',capacity:2,nightlyRateMinor:1250500,imageUrl:cover,gallery:[{url:cover,caption:'Duplicate cover'},{url:gallery,caption:'Window view'}]};
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}};
function harness({detail=false,roomId=id}={}){
 const make=tag=>({tag,children:[],attrs:{},listeners:{},textContent:'',className:'',append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},setAttribute(k,v){this.attrs[k]=String(v)},removeAttribute(k){delete this.attrs[k];if(k==='src')delete this.src;},getAttribute(k){return this.attrs[k]??null},removeEventListener(k,fn){if(this.listeners[k]===fn)delete this.listeners[k]},addEventListener(k,fn){this.listeners[k]=fn},replaceWith(n){this.replaced=n}});
 const root=make('section'),status=make('div'),initial=deferred(),retry=deferred();let reloads=0;
 const document={title:'Room details | Hotel',getElementById:k=>k==='roomCatalogStatus'?status:(k===(detail?'roomDetail':'roomsGrid')?root:null),createElement:make};
 const guest={catalog:initial.promise,loadCatalog(){reloads++;return retry.promise},price:n=>'NGN '+(n/100).toFixed(2)};
 vm.runInNewContext(source,{document,window:{HotelGuest:guest},location:{search:'?roomTypeId='+encodeURIComponent(roomId)},URL,URLSearchParams});
 const all=()=>{const out=[];const visit=n=>{out.push(n);n.children.forEach(visit)};visit(root);return out};
 const ready=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
 return {root,status,initial,retry,all,ready,document,reloads:()=>reloads};
}
test('Catalog list links a room to its actual detail and booking routes using the same ID',async()=>{
 const h=harness();assert.equal(h.root.attrs['aria-busy'],'true');h.initial.resolve({propertyId,currency,roomTypes:[room]});await h.ready();
 const a=h.all().filter(n=>n.tag==='a');assert.ok(a.some(n=>n.href==='/room-details.html?roomTypeId='+id));assert.ok(a.some(n=>n.href==='/book.html?roomTypeId='+id));assert.equal(h.root.attrs['aria-busy'],'false');
});
test('Detail shows actual server rate, capacity, gallery and original room ID without fabricated availability',async()=>{
 const h=harness({detail:true});h.initial.resolve({propertyId,currency,roomTypes:[room]});await h.ready();const all=h.all();
 assert.ok(all.some(n=>n.tag==='h1'&&n.textContent===room.name));assert.ok(all.some(n=>n.textContent===new Intl.NumberFormat(undefined,{style:'currency',currency:'NGN',currencyDisplay:'code'}).format(12505)+' / night'));assert.ok(all.some(n=>n.textContent==='Capacity: up to 2 guests'));
 assert.deepEqual(all.filter(n=>n.tag==='img').map(n=>n.src),[cover,gallery]);assert.ok(all.some(n=>n.href==='/book.html?roomTypeId='+id));assert.equal(h.document.title,'Hotel King | Hotel');assert.equal(h.root.attrs['aria-busy'],'false');
});
test('Missing room and invalid ID never offer checkout for a different room',async()=>{
 for(const roomId of ['invalid','00000000-0000-4000-8000-000000000003']){const h=harness({detail:true,roomId});h.initial.resolve({propertyId,currency,roomTypes:[room]});await h.ready();assert.equal(h.root.attrs['aria-busy'],'false');assert.ok(h.all().some(n=>n.textContent==='Room not found'));assert.ok(!h.all().some(n=>n.href?.startsWith('/book.html')))}
});
test('Unavailable catalog gives an actionable retry and restores the selected room',async()=>{
 const h=harness({detail:true});h.initial.reject(Error('Network unavailable'));await h.ready();assert.equal(h.root.attrs['aria-busy'],'false');const retry=h.all().find(n=>n.tag==='button'&&n.textContent==='Try again');assert.ok(retry);retry.listeners.click();assert.equal(h.reloads(),1);assert.equal(h.root.attrs['aria-busy'],'true');h.retry.resolve({propertyId,currency,roomTypes:[room]});await h.ready();assert.ok(h.all().some(n=>n.textContent===room.name));assert.equal(h.root.attrs['aria-busy'],'false');
});
test('Missing or untrusted photos do not fall back to stock or unsafe URLs',async()=>{
 const h=harness({detail:true});h.initial.resolve({propertyId,currency,roomTypes:[{...room,imageUrl:'javascript:alert(1)',gallery:[{url:'https://example.org/other-hotel.jpg',caption:'Not a published asset'}]}]});await h.ready();assert.ok(h.all().some(n=>n.textContent==='No room photos have been published.'));assert.ok(!h.all().some(n=>n.tag==='img'));
});
test('Room detail page and Stay Signal styles ship with actual frontend scripts',()=>{
 const html=readFileSync(new URL('../room-details.html',import.meta.url),'utf8'),css=readFileSync(new URL('../site-shell.css',import.meta.url),'utf8');
 assert.match(html,/id="roomDetail"/);assert.match(html,/src="\/live-room-catalog\.js(?:\?[^"\s]+)?"/);assert.match(css,/stay-signal-pulse 900ms ease-in-out 180ms 2 forwards/);assert.match(css,/prefers-reduced-motion:reduce\)\{\.stay-signal::before\{animation:none/);
});
test('Homepage consumes the real catalog instead of rendering illustrative rooms',async()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(html,/src="\/live-room-catalog\.js(?:\?[^"\s]+)?"/);assert.doesNotMatch(html,/function init\(\)\{renderRoomCards\(\)/);
 const make=tag=>({tag,children:[],attrs:{},listeners:{},textContent:'',className:'',append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},setAttribute(k,v){this.attrs[k]=String(v)},addEventListener(k,fn){this.listeners[k]=fn}});
 const root=make('section'),status=make('div');let calls=0;
 const document={getElementById:k=>k==='roomCatalogStatus'?status:k==='roomGrid'?root:null,createElement:make};
 vm.runInNewContext(source,{document,window:{},URL,URLSearchParams,AbortSignal,Intl,fetch:async(url)=>{assert.equal(url,'/api/public-catalog');calls++;return {ok:true,json:async()=>({propertyId,currency,roomTypes:[{...room,imageUrl:null,gallery:[]}]})}}});
 for(let i=0;i<15;i++)await Promise.resolve();
 const all=[];const visit=n=>{all.push(n);n.children.forEach(visit)};visit(root);
 assert.equal(calls,1);assert.ok(all.some(n=>n.tag==='h3'&&n.textContent===room.name));assert.ok(all.some(n=>n.href==='/book.html?roomTypeId='+id));assert.ok(all.some(n=>n.textContent==='No room photo published'));assert.equal(root.attrs['aria-busy'],'false');
});
test('Homepage production initialization contains no historical sample staff workspace',()=>{
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),home=readFileSync(new URL('../home.js',import.meta.url),'utf8');
 assert.doesNotMatch(html+home,/id="(?:appView|appContent|modalBody)"|\b(?:activateApp|renderApp|renderRoomCards|initialState|roomInventory)\s*[=(]/);
 assert.match(html,/src="\/home\.js"/);
 assert.match(home,/location\.assign\('\/book\.html\?'/);
});

test('Room detail rejects a valid media URL that belongs to a different property or room',async()=>{const h=harness({detail:true});h.initial.resolve({propertyId,currency,roomTypes:[{...room,imageUrl:cover.replace(propertyId,id),gallery:[{url:gallery.replace('/room-types/'+id+'/', '/room-types/'+propertyId+'/'),caption:'Other room'}]}]});await h.ready();assert.ok(!h.all().some(n=>n.tag==='img'));assert.ok(h.all().some(n=>n.textContent==='No room photos have been published.'));});
