import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../room-detail.js',import.meta.url),'utf8');
const page=readFileSync(new URL('../room.html',import.meta.url),'utf8');
const catalogScript=readFileSync(new URL('../live-room-catalog.js',import.meta.url),'utf8');
const shellScript=readFileSync(new URL('../hotel.js',import.meta.url),'utf8');
const styles=readFileSync(new URL('../room-detail.css',import.meta.url),'utf8');
const property='00000000-0000-4000-8000-000000000001';
const roomId='00000000-0000-4000-8000-000000000002';

class Element{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.href='';this.src='';this.alt='';this.loading='';this.className='';this.classList={add:value=>{this.className+=' '+value}};this._text='';}
 set textContent(value){this._text=String(value??'');this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 insertBefore(child,before){const index=this.children.indexOf(before);this.children.splice(index<0?0:index,0,child);}
 replaceChildren(...children){this._text='';this.children=[...children];}
 addEventListener(name,listener){this.listeners[name]=listener;}
 setAttribute(name,value){this.attributes[name]=String(value);}
}
function harness({room,roomTypeId=roomId,catalogError=false}={}){
 const ids={};for(const id of ['roomDetail','roomDetailStatus','roomBreadcrumb','roomName','roomCapacity','roomRate','roomBookLink','roomHeroImage','roomPhotoCaption','roomThumbnails'])ids[id]=new Element(id);
 const gallery=new Element('div');
 const document={getElementById:id=>ids[id]||null,createElement:tag=>new Element(tag),querySelector:selector=>selector==='.room-detail-gallery'?gallery:null};
 const catalog=catalogError?Promise.reject(Error('offline')):Promise.resolve({roomTypes:room?[room]:[]});
 const context={document,window:{HotelGuest:{catalog,price:value=>'₦'+value}},location:{origin:'https://hotel.test',search:roomTypeId===null?'':'?roomTypeId='+encodeURIComponent(roomTypeId)},URL,URLSearchParams,console};
 vm.runInNewContext(script,context,{filename:'room-detail.js'});
 return {ids,gallery,done:()=>new Promise(resolve=>setImmediate(resolve))};
}
const makeRoom=extra=>({id:roomId,name:'Deluxe Room',capacity:3,nightlyRateMinor:4500000,roomCount:2,imageUrl:'https://hotel.test/room.webp',gallery:[{url:'https://hotel.test/room.webp',caption:'A bright room'},{url:'https://media.test/room-b.webp',caption:'Window seating'}],...extra});

test('room listing exposes separate details and availability actions',()=>{
 assert.match(catalogScript,/View room details/);
 assert.match(catalogScript,/room\.html\?roomTypeId=/);
 assert.match(catalogScript,/book\.html\?roomTypeId=/);
 assert.match(shellScript,/\[data-hotel-menu\],#roomsGrid,#roomDetail/);
});

test('detail uses catalog facts, approved gallery images and keeps the booking selection',async()=>{
 const h=harness({room:makeRoom()});await h.done();
 assert.equal(h.ids.roomDetail.hidden,false);
 assert.equal(h.ids.roomName.textContent,'Deluxe Room');
 assert.equal(h.ids.roomCapacity.textContent,'Up to 3 guests');
 assert.equal(h.ids.roomRate.textContent,'₦4500000 / night');
 assert.equal(h.ids.roomBookLink.href,'/book.html?roomTypeId='+roomId);
 assert.equal(h.ids.roomThumbnails.children.length,2);
 assert.equal(h.ids.roomHeroImage.src,'https://hotel.test/room.webp');
 h.ids.roomThumbnails.children[1].listeners.click();
 assert.equal(h.ids.roomHeroImage.src,'https://media.test/room-b.webp');
 assert.equal(h.ids.roomThumbnails.children[1].attributes['aria-pressed'],'true');
 assert.match(page,/id="roomThumbnails" class="room-detail-thumbnails" role="group"/);
});

test('missing room id or removed catalog room shows a recovery message',async()=>{
 const missing=harness({roomTypeId:null});assert.equal(missing.ids.roomDetailStatus.textContent,'Choose a room from the rooms and suites page to view its details.');
 const removed=harness({room:null});await removed.done();assert.equal(removed.ids.roomDetailStatus.textContent,'This room is not listed in the current hotel catalog.');
});

test('catalog failure and missing photos retain useful states without inventing room features',async()=>{
 const failed=harness({room:makeRoom(),catalogError:true});await failed.done();assert.match(failed.ids.roomDetailStatus.textContent,/could not be loaded/);
 const empty=harness({room:makeRoom({imageUrl:null,gallery:[]})});await empty.done();
 assert.equal(empty.gallery.hidden,true);
 assert.match(empty.ids.roomDetail.textContent,/Room photography is not available yet/);
 assert.doesNotMatch(page,/Wi-Fi|king bed|private balcony/i);
});

test('detail styles preserve a mobile gallery, split booking actions, and separate the narrow footer lines',()=>{
 assert.match(styles,/\.room-detail-hero img\{[^}]*aspect-ratio:2\}/);
 assert.match(styles,/\.room-card-actions\{display:grid/);
 assert.match(styles,/\.room-detail-page-footer \.bottom span\+span\{display:block/);
});
