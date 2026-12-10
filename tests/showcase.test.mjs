import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Script, runInNewContext} from 'node:vm';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const source=readFileSync(new URL('../home.js',import.meta.url),'utf8');
const realCatalog=readFileSync(new URL('../live-room-catalog.js',import.meta.url),'utf8');

function harness({now=new Date(2030,2,9,12),checkIn='',checkOut='',guestCount='2',propertyDay=null}={}){
  const events=[];
  const make=(value='')=>({value,min:'',hidden:true,textContent:'',listeners:{},attrs:{},focused:false,
    addEventListener(name,fn){this.listeners[name]=fn;},
    setAttribute(name,value){this.attrs[name]=String(value);},
    focus(){this.focused=true;}});
  const elements={heroBooking:make(),checkIn:make(checkIn),checkOut:make(checkOut),guestCount:make(guestCount),toast:make(),mobileToggle:make(),mobileMenu:make()};
  let clock=now;
  class TestDate extends Date{constructor(...args){super(...(args.length?args:[clock.getTime()]));}}
  const document={getElementById:id=>elements[id]??null,listeners:{},addEventListener(name,fn){this.listeners[name]=fn;}};
  const window={listeners:{},addEventListener(name,fn){this.listeners[name]=fn;},...(propertyDay?{HotelPropertyUI:{today:()=>propertyDay}}:{})};
  runInNewContext(source,{document,window,Date:TestDate,URLSearchParams,location:{assign:url=>events.push(url)}});
  return {elements,events,document,window,advance:newDate=>{clock=newDate;},submit(){let prevented=false;elements.heroBooking.listeners.submit({preventDefault(){prevented=true;}});assert.equal(prevented,true);}};
}

test('Homepage uses an external public navigation script and real room catalog',()=>{
  assert.doesNotThrow(()=>new Script(source));
  assert.match(html,/<script src="\/home\.js" defer><\/script>/);
  assert.match(html,/<script src="\/live-room-catalog\.js(?:\?[^"\s]+)?" defer><\/script>/);
  assert.match(realCatalog,/fetch\('\/api\/public-catalog'/);
  assert.match(html,/id="roomGrid" aria-busy="true"/);
  assert.doesNotMatch(html+source,/id="(?:appView|appContent|navStaff|mobileStaff|footerStaff|modalBody)"|\b(?:initialState|roomInventory|renderRoomCards|availableDemoRooms|confirmReservation|activateApp|resetDemo)\s*[=(]|Sample Guest|SAMPLE DATA|New demo reservation/);
});

test('Guest links and native booking form point only to real public routes',()=>{
  for(const page of ['rooms.html','dining.html','experiences.html','events.html','services.html','gallery.html','contact.html','book.html']) assert.ok(html.includes('/'+page),'Missing route '+page);
  assert.match(html,/<form[^>]+id="heroBooking"[^>]+action="\/book\.html"[^>]+method="get"/);
  for(const name of ['checkIn','checkOut','guests']) assert.ok(html.includes(`name="${name}"`),'Missing booking input '+name);
  assert.match(html,/id="experienceCTA" href="#experiences"/);
});

test('Homepage forwards the actual selected dates and party size without a browser quote',()=>{
  const h=harness({checkIn:'2030-03-12',checkOut:'2030-03-15',guestCount:'4'});
  h.submit();
  const url=new URL(h.events[0],'https://example.invalid');
  assert.equal(h.events.length,1);
  assert.equal(url.pathname,'/book.html');
  assert.deepEqual(Object.fromEntries(url.searchParams),{checkIn:'2030-03-12',checkOut:'2030-03-15',guests:'4'});
  assert.equal(h.elements.toast.hidden,true);
});

test('Homepage calendar defaults and arrival changes require a later departure',()=>{
  const h=harness();
  const {checkIn,checkOut}=h.elements;
  assert.equal(checkIn.value,'2030-03-10');
  assert.equal(checkOut.value,'2030-03-12');
  checkIn.value='2030-03-31';checkIn.listeners.change();
  assert.equal(checkOut.min,'2030-04-01');
  assert.equal(checkOut.value,'2030-04-01');
});

test('Invalid, past, same-day and reversed booking dates never navigate',()=>{
  for(const [arrival,departure] of [['2030-02-30','2030-03-12'],['2030-03-08','2030-03-12'],['2030-03-10','2030-03-10'],['2030-03-13','2030-03-12'],['','2030-03-12']]){
    const h=harness({checkIn:'2030-03-10',checkOut:'2030-03-12'});
    h.elements.checkIn.value=arrival;h.elements.checkOut.value=departure;
    h.submit();
    assert.equal(h.events.length,0);
    assert.match(h.elements.toast.textContent,/valid check-in and check-out/);
    assert.equal(h.elements.toast.hidden,false);
    assert.ok(h.elements.checkIn.focused||h.elements.checkOut.focused);
  }
});

test('Invalid guest counts and dates made stale by midnight cannot navigate',()=>{
  for(const count of ['0','9','1.5','abc','']){
    const h=harness({guestCount:count});h.submit();
    assert.equal(h.events.length,0);assert.equal(h.elements.guestCount.focused,true);
    assert.match(h.elements.toast.textContent,/valid number of guests/);
  }
  const h=harness({now:new Date(2030,2,9,23,55),checkIn:'2030-03-09',checkOut:'2030-03-11'});
  h.advance(new Date(2030,2,10,0,1));h.submit();
  assert.equal(h.events.length,0);assert.equal(h.elements.checkIn.focused,true);
});

test('Fallback mobile navigation closes on route selection and Escape',()=>{
  const h=harness();const {mobileToggle,mobileMenu}=h.elements;
  mobileToggle.listeners.click();assert.equal(mobileMenu.hidden,false);assert.equal(mobileToggle.attrs['aria-expanded'],'true');
  mobileMenu.listeners.click({target:{closest:()=>({})}});assert.equal(mobileMenu.hidden,true);assert.equal(mobileToggle.attrs['aria-expanded'],'false');
  mobileToggle.listeners.click();h.document.listeners.keydown({key:'Escape'});
  assert.equal(mobileMenu.hidden,true);assert.equal(mobileToggle.focused,true);
});

test('Homepage accepts eight guests and rejects stays longer than the server limit',()=>{
 const h=harness({checkIn:'2030-03-10',checkOut:'2030-03-12',guestCount:'8'});h.submit();assert.equal(new URL(h.events[0],'https://example.invalid').searchParams.get('guests'),'8');
 const longer=harness({checkIn:'2030-03-10',checkOut:'2030-04-10'});longer.submit();assert.equal(longer.events.length,0);assert.match(longer.elements.toast.textContent,/up to 30 nights/);
});


test('Homepage calendar uses the current UTC booking boundary for international guests',()=>{
 const h=harness({now:new Date('2030-03-10T00:30:00+02:00'),checkIn:'2030-03-09',checkOut:'2030-03-11'});
 assert.equal(h.elements.checkIn.min,'2030-03-09');h.submit();assert.equal(h.events.length,1);
});

test('Homepage accepts the current hotel day even when UTC has advanced',()=>{
 const h=harness({now:new Date('2030-03-10T02:00:00Z'),propertyDay:'2030-03-09',checkIn:'2030-03-09',checkOut:'2030-03-11'});
 assert.equal(h.elements.checkIn.min,'2030-03-09');h.submit();assert.equal(h.events.length,1);
});
