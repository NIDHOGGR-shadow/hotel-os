import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const routes=['about','book','contact','dining','events','experiences','gallery','offers','receipts','room-details','rooms','services','stay','support'];
for(const route of routes)test('Guest landmark and keyboard bypass: '+route,()=>{
 const html=source(route+'.html'),body=html.slice(html.indexOf('<body'));
 assert.match(body,/^<body[^>]*>\s*<a class="hotel-skip-link" href="#main-content">Skip to main content<\/a>/);
 assert.equal((html.match(/\bid="main-content"/g)||[]).length,1);
 const main=html.match(/<main\b[^>]*>/);
 assert.ok(main);
 assert.match(main[0],/\bid="main-content"/);
 assert.match(main[0],/\btabindex="-1"/);
 assert.doesNotMatch(main[0],/\bhidden\b/);
 assert.equal((html.match(/<main\b/g)||[]).length,1);
 assert.equal((html.match(/<\/main>/g)||[]).length,1);
 assert.ok(html.indexOf('<main')<html.indexOf('<h1'));
 assert.ok(html.indexOf('</main>')>html.indexOf('</h1>'));
});
test('Unavailable service stays within the landmark and does not unhide the gated controls',()=>{
 for(const [route,service] of [['dining','dining'],['events','event']]){
  const html=source(route+'.html'),main=html.slice(html.indexOf('<main'),html.indexOf('</main>'));
  assert.match(main,/<section class="section" data-property-unavailable><div class="wrap"><h1>Service information<\/h1>/);
  assert.ok(main.includes('<div data-property-required="'+service+'" hidden>'));
  assert.match(main,/<p data-property-status role="status">/);
 }
});
test('Amenity enquiries stay in the Experiences landmark and published service actions stay gated',()=>{
 const html=source('experiences.html'),main=html.slice(html.indexOf('<main'),html.indexOf('</main>'));
 assert.match(main,/<h1 id="amenity-heading">Health &amp; Wellness<\/h1>/);
 assert.match(main,/id="amenity-directory" aria-labelledby="amenity-heading"/);
 assert.match(main,/<div data-property-required="facility_appointment transport concierge" hidden>/);
});
test('Keyboard bypass is visually revealed on focus, including high contrast mode',()=>{
 const css=source('site-shell.css');
 assert.match(css,/\.hotel-skip-link:focus\{clip-path:none/);
 assert.match(css,/@media\(forced-colors:active\)\{\.hotel-skip-link:focus/);
});
