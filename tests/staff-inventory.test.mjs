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
