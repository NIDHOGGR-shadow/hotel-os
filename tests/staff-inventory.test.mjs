import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const manage=readFileSync(resolve(root,'manage.js'),'utf8');
test('Inventory staff see property-scoped balances and can record only explicit stock movements',()=>{
 assert.match(manage,/inventory:\{resource:'stock_balances'/);
 assert.match(manage,/currentRole!=='inventory'/);
 assert.match(manage,/operations\('stock_adjustment'/);
 assert.match(manage,/p_request_key:pending\.requestKey/);
 assert.match(manage,/hotel-os\.inventory-movement\.v1:/);
 assert.match(manage,/\['receipt','Received'\].*\['waste','Waste'\].*\['return','Returned to stock'\].*\['adjustment','Adjustment/);
});
test('Inventory staff can track internal suppliers, purchase orders, and partial receipts',()=>{
 const html=readFileSync(resolve(root,'manage.html'),'utf8');
 assert.match(html,/id="staffInventoryPurchasing"/);
 assert.match(html,/id="adminInventoryPurchasing"/);
 assert.match(manage,/operations\('create_supplier'/);
 assert.match(manage,/operations\('create_purchase_order'/);
 assert.match(manage,/operations\('submit_purchase_order'/);
 assert.match(manage,/operations\('receive_purchase_order'/);
 assert.match(manage,/operations\('cancel_draft_purchase_order'/);
 assert.match(manage,/hotel-os\.inventory-receipt\.v1:/);
 assert.match(manage,/Request manager approval/);
 assert.match(manage,/operations\('approve_purchase_order'/);
 assert.match(manage,/\['owner','manager'\]\.includes\(currentRole\)/);
 assert.match(html,/does not (?:message or pay a supplier|send a supplier message or make a payment)/i);
});
