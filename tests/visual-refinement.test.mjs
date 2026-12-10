import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('room results use validated, property-matched published photos and retain the checkout total',()=>{
 const js=read('booking.js'),html=read('book.html');
 assert.match(js,/catalog\?\.propertyId===query\.propertyId/);
 assert.match(js,/ui\.photoUrl\(catalog,'room-types',room\.id,entry\.imageUrl\)/);
 assert.match(js,/money\(room\.nightlyRateMinor\*query\.nights,query\.currency\)/);
 assert.match(html,/id="payButton"/);assert.match(html,/id="amount"/);
 assert.match(html,/src="\/public-catalog-ui\.js(?:\?[^"\s]+)?"/);
});
test('direct contact actions are accessible and receipt lookup is retained',()=>{
 const js=read('site-shell.js'),html=read('receipts.html');
 assert.match(js,/https:\/\/wa\.me\//);assert.match(js,/mailto:/);assert.match(js,/tel:/);
 assert.match(js,/a\.setAttribute\('aria-label',label\)/);
 assert.match(html,/<details class="receipt-help"><summary>Receipt information<\/summary>/);
 assert.match(html,/id="recoverReceiptForm"/);
});
