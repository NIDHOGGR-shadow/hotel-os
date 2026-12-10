import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync(new URL('../site-shell.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../site-shell.css',import.meta.url),'utf8');

function renderForWidth(width,withDesktopNav=true,savedTheme=null){
 const nodes=[];let active=null,currentWidth=width;const documentEvents={};const mediaEvents=[];
 const makeNode=(tag='div')=>{
   const node={
     tag,children:[],attributes:{},dataset:{},hidden:false,className:'',textContent:'',inert:false,isConnected:true,listeners:{},
     append(...children){children.forEach(n=>n.parentElement=this);this.children.push(...children)},
     prepend(...children){children.forEach(n=>n.parentElement=this);this.children.unshift(...children)},
     before(){},focus(){active=this},getClientRects(){return this.hidden||this.visible===false?[]:[{}]},
     contains(n){return n===this||this.children.some(child=>child.contains(n))},
     querySelectorAll(){return this.children.flatMap(n=>[...(n.tag==='button'||n.tag==='a'?[n]:[]),...n.querySelectorAll()])},
     addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)},
     setAttribute(name,value){this.attributes[name]=String(value)},
     querySelector(){return null},
     classList:{add(){},remove(){}}
   };
   nodes.push(node);
   return node;
 };
 const desktopNav=withDesktopNav?makeNode('nav'):null;
 const actions=makeNode('div');
 const hamburger=makeNode('button');
 const nav=makeNode('div');const bookingAction=makeNode('a');bookingAction.href='/book.html';
 nav.append(...(desktopNav?[desktopNav]:[]),actions,bookingAction,hamburger);
 nav.querySelector=selector=>selector==='.nav-links, .navlinks'?desktopNav:
   selector==='.nav-actions'?actions:
   selector==='#mobileToggle, [data-menu]'?hamburger:selector==='a[href="/book.html"]'||selector==='a[href]'?bookingAction:null;
 const header=makeNode('header');
 header.querySelector=selector=>selector==='.nav'?nav:null;
 const host=makeNode('main');const content=makeNode('section'),preInert=makeNode('aside'),notice=makeNode('aside');preInert.inert=true;header.append(nav);host.append(header,content,preInert);
 const head=makeNode('head');
 const document={
  readyState:'complete',head,body:makeNode('body'),documentElement:{dataset:{}},
  createElement:makeNode,
  getElementById:selector=>selector==='publicView'?host:null,
  querySelector:selector=>selector==='#publicView .site-header, .masthead'?header:null,
  querySelectorAll:()=>[],
  addEventListener(k,fn){(documentEvents[k]??=[]).push(fn)},get activeElement(){return active}
 };
 document.body.append(notice,host);
 const writes=[];const localStorage={getItem:()=>savedTheme,setItem(key,value){writes.push({key,value});}};
 const window={};
 const matchMedia=query=>({matches:query.includes('1101')?currentWidth>=1101:currentWidth<=600,addEventListener(k,fn){if(k==='change')mediaEvents.push(fn)}});
 vm.runInNewContext(source,{document,window,localStorage,matchMedia,location:{pathname:'/book.html'}},{timeout:3000});
 const bar=host.children.find(c=>c.className==='hotel-bottom-nav');
 const drawer=host.children.find(c=>c.className==='hotel-mobile-drawer');
 assert.ok(bar,'The actual script must create the phone bottom navigation');
 assert.ok(drawer,'The actual script must create the More/tablet drawer');
 assert.equal(bar.children.length,6,'The shared bar supplies all six controls for wider phones');
 assert.ok(bar.children.some(link=>link.href==='/experiences.html'&&link.children[0].textContent==='Health & Wellness'));
 assert.equal(bar.children.at(-1).className,'hotel-bottom-link hotel-more');
 assert.equal(bar.children.at(-1).children[1].textContent,'More');
 assert.equal(bar.children.at(-1).children[0].textContent,'⋯','Phone More is not a hamburger');
 assert.ok(head.children.some(c=>c.tag==='link'&&c.href==='/site-shell.css'),'Navigation CSS must load');
 return {bar,drawer,desktopNav,header,content,preInert,notice,hamburger,bookingAction,actions,theme:()=>document.documentElement.dataset.hotelTheme,writes,active:()=>active,fire:(node,k,e={})=>(node.listeners[k]??[]).forEach(fn=>fn({preventDefault(){},stopImmediatePropagation(){},...e})),key:key=>(documentEvents.keydown??[]).forEach(fn=>fn({key,preventDefault(){}})),resize:w=>{currentWidth=w;mediaEvents.forEach(fn=>fn())}};
}

test('shared navigation script renders on a 360px normal Android phone',()=>{
 renderForWidth(360);
});
test('shared navigation script renders on small and large tablet and desktop',()=>{
 for(const width of [390,600,601,768,1024,1100,1101,1440])renderForWidth(width);
});
test('navigation rendering does not depend on desktopNav existing',()=>{
 renderForWidth(360,false);
});
test('CSS maps phone to bottom tabs, tablet to hamburger, desktop to full links',()=>{
 assert.match(css,/@media\(max-width:600px\)/);
 assert.match(css,/@media\(min-width:601px\) and \(max-width:1100px\)/);
 assert.match(css,/@media\(min-width:1101px\)/);
 assert.match(css,/\.hotel-bottom-nav\{display:grid/);
 assert.match(css,/\.hotel-bottom-nav\{display:none!important\}/);
 assert.match(css,/\.site-header \.mobile-toggle,\.masthead \.menu-button\{display:none!important\}/);
 assert.match(css,/\.site-header \.mobile-toggle,\.masthead \.menu-button\{display:inline-flex!important/);
 assert.match(css,/\.site-header \.nav-links,\.masthead \.navlinks\{display:flex!important\}/);
 assert.match(css,/@media\(min-width:601px\) and \(max-width:1100px\) and \(max-height:500px\) and \(orientation:landscape\) and \(pointer:coarse\)/);
 assert.match(css,/\.hotel-bottom-nav\{display:grid!important;grid-template-columns:repeat\(6,minmax\(0,1fr\)\)/);
 assert.match(css,/@media\(max-width:380px\)\{\s*\.hotel-bottom-nav\{grid-template-columns:repeat\(5,minmax\(0,1fr\)\)\}\s*\.hotel-bottom-nav>a\[href="\/stay\.html"\]\{display:none\}/);
 assert.match(css,/\.site-header \.mobile-toggle,\.masthead \.menu-button\{display:none!important\}/);
});

 test('My Stay is discoverable in the actual guest drawer and desktop navigation',()=>{
  const {drawer,desktopNav}=renderForWidth(1440);
  assert.equal(drawer.children.findIndex(n=>n.href==='/stay.html'),4);
  assert.ok(drawer.children.some(n=>n.href==='/receipts.html'));
  assert.ok(desktopNav.children.some(n=>n.href==='/stay.html'));
  assert.ok(desktopNav.children.some(n=>n.href==='/receipts.html'));
  const stay=readFileSync(new URL('../stay.html',import.meta.url),'utf8');
  assert.match(stay,/src="\/site-shell\.js"/);
  assert.match(stay,/href="\/receipts\.html"/);
  assert.match(stay,/href="\/services\.html"/);
 });


test('Phone menu makes background inert, closes the appearance palette, and restores focus on Escape',()=>{
 const h=renderForWidth(390);const more=h.bar.children.at(-1),picker=h.actions.children[0],toggle=picker.children[0],palette=picker.children[1];
 h.fire(toggle,'click');assert.equal(palette.hidden,false);
 h.fire(more,'click');assert.equal(h.drawer.hidden,false);assert.equal(palette.hidden,true);
 assert.equal(h.active(),h.drawer.children[0].children[1]);
 for(const node of [h.header,h.content,h.notice,h.bar,h.preInert])assert.equal(node.inert,true);
 h.key('Escape');assert.equal(h.drawer.hidden,true);assert.equal(h.active(),more);
 for(const node of [h.header,h.content,h.notice,h.bar])assert.equal(node.inert,false);
 assert.equal(h.preInert.inert,true);assert.equal(more.attributes['aria-expanded'],'false');
});
test('Tablet to desktop breakpoint closes the modal and focuses the visible booking action',()=>{
 const h=renderForWidth(834);h.fire(h.hamburger,'click');assert.equal(h.hamburger.attributes['aria-label'],'Close guest menu');
 h.hamburger.visible=false;h.bar.children.at(-1).visible=false;h.resize(1440);
 assert.equal(h.drawer.hidden,true);assert.equal(h.active(),h.bookingAction);assert.equal(h.header.inert,false);assert.equal(h.hamburger.attributes['aria-label'],'Open guest menu');
});

const appearanceInit=readFileSync(new URL('../appearance-init.js',import.meta.url),'utf8');
test('Guest theme defaults to Graphite without persisting an unrequested preference',()=>{
 for(const saved of [null,'unknown']){
  const h=renderForWidth(1440,true,saved);
  assert.equal(h.theme(),'graphite');
  assert.deepEqual(h.writes,[]);
 }
});
test('First paint and navigation respect every saved guest appearance',()=>{
 for(const saved of [null,'unknown','linen','graphite','pearl']){
  const document={documentElement:{dataset:{}}};
  vm.runInNewContext(appearanceInit,{document,window:{matchMedia:()=>({matches:false})},localStorage:{getItem:()=>saved}},{timeout:3000});
  const expected=['linen','graphite','pearl'].includes(saved)?saved:'graphite';
  assert.equal(document.documentElement.dataset.hotelTheme,expected);
  assert.equal(renderForWidth(390,true,saved).theme(),expected);
 }
});
test('Selecting Linen or Pearl remains available and explicitly saves the guest choice',()=>{
 const h=renderForWidth(834),palette=h.actions.children[0].children[1];
 for(const choice of ['linen','pearl','graphite']){
  const button=palette.children.find(n=>n.dataset.hotelTheme===choice);
  assert.ok(button);
  h.fire(button,'click');
  assert.equal(h.theme(),choice);
  assert.equal(h.writes.at(-1).key,'hotel-os-appearance');
  assert.equal(h.writes.at(-1).value,choice);
 }
});
