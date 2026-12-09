import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8')+'\n'+readFileSync(new URL('../public-photos.js',import.meta.url),'utf8');
const property='00000000-0000-4000-8000-000000000001',room='00000000-0000-4000-8000-000000000002',meal='00000000-0000-4000-8000-000000000003';
const photo='00000000-0000-4000-8000-000000000004.jpg';
const path=(kind,id)=>`https://demo.supabase.co/storage/v1/object/public/hotel-media/${property}/${kind}/${id}/${photo}`;
const cover=path('room-types',room),food=path('menu-items',meal);
const catalog={propertyId:property,currency:'NGN',roomTypes:[{id:room,name:'Room',imageUrl:cover,gallery:[{url:cover,caption:'Duplicate'},{url:cover.replace(property,meal),caption:'Other property'}]}],menu:[{id:meal,name:'Meal',priceMinor:100,imageUrl:food}]};
function fixture({gallery=false,data=catalog}={}){
 const make=tag=>({tag,hidden:true,children:[],attrs:{},listeners:{},handlers:{},append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;},setAttribute(k,v){this.attrs[k]=String(v);},getAttribute(k){return this.attrs[k]??null;},removeAttribute(k){delete this.attrs[k];},set src(v){this.attrs.src=v;},get src(){return this.attrs.src;},addEventListener(k,fn){(this.handlers[k]??=[]).push(fn);this.listeners[k]=()=>{for(const listener of [...this.handlers[k]])listener();};},removeEventListener(k,fn){this.handlers[k]=(this.handlers[k]||[]).filter(v=>v!==fn);},replaceWith(n){this.replaced=n;}});
 const nodes=gallery?{propertyGallery:make('section')}:{publishedHeroPhoto:make('img'),dining:make('section'),publishedDiningPhoto:make('img')};
 const events={};let reloads=0;
 const guest={catalog:Promise.resolve(data),loadCatalog(){reloads++;return Promise.resolve(catalog);}};
 const window={HotelGuest:guest,addEventListener(name,fn){events[name]=fn;}};
 vm.runInNewContext(source,{document:{getElementById:id=>nodes[id]??null,createElement:make},window,URL});
 return {nodes,emit:(name,detail)=>events[name]({detail}),ready:async()=>{for(let i=0;i<10;i++)await Promise.resolve();},reloads:()=>reloads};
}
test('Homepage reserves photo space before decoding and never exposes cross-property assets',()=>{
 const h=fixture(),hero=h.nodes.publishedHeroPhoto;
 h.emit('hotel:catalog-updated',catalog);assert.equal(hero.src,cover);assert.equal(hero.hidden,false);assert.equal(hero.attrs['data-hotel-photo'],'loading');
 hero.listeners.load();assert.equal(hero.attrs['data-hotel-photo'],'loaded');assert.equal(hero.hidden,false);assert.equal(h.nodes.dining.hidden,false);assert.equal(h.nodes.publishedDiningPhoto.src,food);
 hero.onerror();assert.equal(hero.hidden,true);assert.equal(hero.src,undefined);
 h.emit('hotel:catalog-updated',{...catalog,roomTypes:[{...catalog.roomTypes[0],imageUrl:cover.replace(property,meal),gallery:[]}]});
 assert.equal(hero.src,undefined);assert.equal(hero.hidden,true);
 h.emit('hotel:catalog-unavailable');assert.equal(h.nodes.dining.hidden,true);assert.equal(h.nodes.publishedDiningPhoto.src,undefined);
});
test('Gallery reads published catalog media, deduplicates and ignores other properties',async()=>{
 const h=fixture({gallery:true});await h.ready();const root=h.nodes.propertyGallery;
 assert.equal(root.attrs['aria-busy'],'false');assert.equal(root.children.length,2);
 assert.deepEqual(root.children.map(f=>f.children[0].children[0].src),[cover,food]);
 const photoLink=root.children[0].children[0];assert.match(photoLink.attrs['aria-label'],/^Enlarge photo:/);
 photoLink.children[0].listeners.error();assert.equal(photoLink.replaced.textContent,'Photo unavailable');
});
test('Gallery empty and invalid states never invent photos and support retry',async()=>{
 const empty=fixture({gallery:true,data:{...catalog,roomTypes:[],menu:[]}});await empty.ready();
 assert.match(empty.nodes.propertyGallery.children[0].textContent,/No photographs/);
 const bad=fixture({gallery:true,data:{}});await bad.ready();const root=bad.nodes.propertyGallery;
 assert.match(root.children[0].textContent,/could not be loaded/);root.children[1].listeners.click();await bad.ready();assert.equal(bad.reloads(),1);assert.equal(root.children.length,2);
});
test('Public pages no longer present stock imagery as hotel assets; reviews are truthful',()=>{
 for(const route of ['index','about','rooms','dining','events','experiences','offers','services','contact','gallery']){
  const html=readFileSync(new URL(`../${route}.html`,import.meta.url),'utf8');assert.doesNotMatch(html,/images\.unsplash\.com|data:image\/(?:png|jpeg|webp);base64/);
 }
 const home=readFileSync(new URL('../index.html',import.meta.url),'utf8');assert.match(home,/id="guest-reviews"/);assert.match(home,/href="\/book\.html"[^>]*>Book Now/);assert.match(home,/id="public-review-status"[^>]*role="status"[^>]*>Loading guest reviews/);assert.match(home,/id="public-review-list"[^>]*aria-busy="true"/);assert.match(home,/href="\/stay\.html">Review a completed stay/);assert.match(home,/src="\/public-reviews\.js"/);
});
