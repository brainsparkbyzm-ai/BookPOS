import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const main=readFileSync(join(root,'src','main.js'),'utf8');
const css=readFileSync(join(root,'src','style.css'),'utf8');
const index=readFileSync(join(root,'index.html'),'utf8');
const manifest=readFileSync(join(root,'manifest.webmanifest'),'utf8');

test('BookPOS uses the selected Deep Ink, Sage, Ivory and Brass palette',()=>{
  for(const token of ['--bp-ink:#192C2A','--bp-sage:#2F6F62','--bp-ivory:#F7F7F2','--bp-brass:#D8A85D','--bp-border:#E2E7E1']) assert.ok(css.includes(token),token);
});
test('Manrope and DM Sans are loaded for headings and UI text',()=>{
  assert.match(css,/family=Manrope/);assert.match(css,/family=DM\+Sans/);assert.match(css,/font-family:'DM Sans'/);
});
test('Dashboard overview keeps the streamlined welcome, quick actions and recent billing',()=>{
  const start=main.indexOf('function dashboard(){');
  const end=main.indexOf('\\nfunction ',start+20);
  const page=main.slice(start,end);
  assert.ok(start>=0&&end>start);
  for(const item of ['YOUR STORE AT A GLANCE','Start a Sale','Add Product','Returns & Refunds','Recent Billing Transactions']) assert.ok(page.includes(item),item);
  assert.match(page,/const recent=\\[\\.\\.\\.state\\.sales\\]/);
  assert.match(page,/salesTable\\(recent\\)/);
  assert.match(page,/bindOverviewReturns\\(\\)/);
});
test('Global product search routes to POS or inventory search',()=>{
  assert.match(main,/id="globalSearch"/);assert.match(main,/globalSearch\?\.addEventListener\('keydown'/);assert.match(main,/dispatchEvent\(new Event\('input'/);
});
test('Inventory, checkout and Settings have dedicated redesigned layouts',()=>{
  for(const selector of ['inventory-summary','inventory-panel','pos-intro','pos-product-searchbar','pos-cart-panel','settings-grid','settings-profile','settings-backup']) assert.ok(main.includes(selector),selector);
});
test('PWA browser theme matches the selected Deep Ink design',()=>{
  assert.match(index,/theme-color" content="#192C2A"/);assert.match(manifest,/"theme_color": "#192C2A"/);assert.match(manifest,/"background_color": "#F7F7F2"/);
});
