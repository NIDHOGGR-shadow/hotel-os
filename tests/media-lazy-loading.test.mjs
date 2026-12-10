import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8');
function setup(network={},withObserver=true){
 const window={innerHeight:740},observers=[],connection=Object.assign(new EventTarget(),network);
 class IO{
  constructor(fn,opts){this.callback=entries=>fn(entries,this);this.options=opts;this.targets=new Set();observers.push(this);}
  observe(img){this.targets.add(img);}
  unobserve(img){this.targets.delete(img);}
  disconnect(){this.targets.clear();}
 }
 vm.runInNewContext(code,{window,URL,Intl,navigator:{connection},...(withObserver?{IntersectionObserver:IO}:{})});
 const image=()=>{
  const attrs=new Map(),listeners=new Map();
  return {isConnected:true,get src(){return attrs.get('src')},set src(v){attrs.set('src',v)},setAttribute(k,v){attrs.set(k,v)},getAttribute(k){return attrs.get(k)??null},removeAttribute(k){attrs.delete(k)},addEventListener(k,fn){listeners.set(k,fn)},removeEventListener(k,fn){if(listeners.get(k)===fn)listeners.delete(k)},fire(k){listeners.get(k)?.()}};
 };
 return {ui:window.HotelCatalogUI,observers,image,connection};
}
const intersection=(target,top=100,height=160)=>({target,isIntersecting:true,intersectionRect:{top,bottom:top+height,height}});
test('A far-away image has no request URL until the viewport observer allows it',()=>{
 const {ui,observers,image}=setup(),img=image();
 ui.loadPhoto(img,'/room.webp');
 assert.equal(img.src,undefined);assert.equal(img.getAttribute('data-hotel-photo'),'pending');
 assert.equal(observers[0].options.rootMargin,'300px 0px');
 observers[0].callback([{target:img,isIntersecting:false}]);assert.equal(img.src,undefined);
 observers[0].callback([intersection(img)]);assert.equal(img.src,'/room.webp');assert.equal(img.fetchPriority,'auto');
 assert.equal(observers[0].targets.has(img),false);
 img.fire('load');assert.equal(img.getAttribute('data-hotel-photo'),'loaded');
 ui.loadPhoto(img,'/room.webp');assert.equal(img.getAttribute('data-hotel-photo'),'loaded');
});
test('Critical covers stay eager on a constrained connection, with no offscreen prefetch',()=>{
 const {ui,observers,image}=setup({effectiveType:'3g'}),hero=image(),other=image();
 ui.loadPhoto(hero,'/cover.webp',{priority:true});assert.equal(hero.src,'/cover.webp');assert.equal(hero.fetchPriority,'high');assert.equal(observers.length,0);
 ui.loadPhoto(other,'/room.webp');assert.equal(other.src,undefined);assert.equal(observers[0].options.rootMargin,'0px 0px');
 observers[0].callback([intersection(other,740,0)]);assert.equal(other.src,undefined);
 observers[0].callback([intersection(other,739,1)]);assert.equal(other.src,'/room.webp');
});
test('Fast connections prefetch nearby photos at low priority and pending photos respond to network changes',()=>{
 const {ui,observers,image,connection}=setup({effectiveType:'4g'}),near=image(),pending=image();
 ui.loadPhoto(near,'/near.webp');ui.loadPhoto(pending,'/pending.webp');
 observers[0].callback([intersection(near,780)]);
 assert.equal(near.src,'/near.webp');assert.equal(near.fetchPriority,'low');
 connection.saveData=true;connection.dispatchEvent(new Event('change'));
 assert.equal(observers[0].targets.size,0);assert.equal(observers[1].options.rootMargin,'0px 0px');
 assert.equal(observers[1].targets.has(pending),true);assert.equal(observers[1].targets.has(near),false);
 observers[0].callback([intersection(pending,780)]);assert.equal(pending.src,undefined);
 connection.saveData=false;connection.dispatchEvent(new Event('change'));
 assert.equal(observers[2].options.rootMargin,'300px 0px');
 observers[2].callback([intersection(pending,780)]);assert.equal(pending.src,'/pending.webp');
});
test('Clear/replacement removes old pending work, and old observer entries cannot restore a cleared photo',()=>{
 const {ui,observers,image}=setup(),img=image();
 ui.loadPhoto(img,'/old.webp');ui.clearPhoto(img);observers[0].callback([intersection(img)]);
 assert.equal(img.src,undefined);assert.equal(ui.photoSource(img),null);
 ui.loadPhoto(img,'/new.webp');observers[0].callback([intersection(img)]);assert.equal(img.src,'/new.webp');
 img.fire('error');assert.equal(img.getAttribute('data-hotel-photo'),'failed');
 ui.loadPhoto(img,'/new.webp');assert.equal(img.src,undefined);
});
test('Without IntersectionObserver the existing browser-native lazy behavior remains available',()=>{
 const {ui,image}=setup({},false),img=image();ui.loadPhoto(img,'/room.webp');assert.equal(img.loading,'lazy');assert.equal(img.src,'/room.webp');
});
