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

test('BookPOS uses the approved Cream, Walnut and Deep Navy palette',()=>{
  for(const token of ['--bp-ink:#142C46','--bp-sage:#91603D','--bp-ivory:#F5EEE5','--bp-brass:#B96C3C','--bp-border:#E6D7C7']) assert.ok(css.includes(token),token);
});
test('Manrope and DM Sans are loaded for headings and UI text',()=>{
  assert.match(css,/family=Manrope/);assert.match(css,/family=DM\+Sans/);assert.match(css,/font-family:'DM Sans'/);
});
test('Dashboard overview keeps the streamlined welcome, quick actions and recent billing',()=>{
  const start=main.indexOf('function dashboard(){');
  const end=main.indexOf('function ',start+20);
  const page=main.slice(start,end);
  assert.ok(start>=0&&end>start);
  for(const item of ['YOUR STORE AT A GLANCE','Start a Sale','Add Product','Returns & Refunds','Recent Billing Transactions','Sales overview','Low stock alerts','Financial summary','Sales today','Transactions today']) assert.ok(page.includes(item),item);
  assert.ok(page.includes('const recent=[...state.sales]'));
  assert.ok(page.includes('salesTable(recent)'));
  assert.ok(page.includes('bindOverviewReturns()'));
});

test('Global product search routes to POS or inventory search',()=>{
  assert.match(main,/id="globalSearch"/);assert.match(main,/globalSearch\?\.addEventListener\('keydown'/);assert.match(main,/dispatchEvent\(new Event\('input'/);
});
test('Inventory, checkout and Settings have dedicated redesigned layouts',()=>{
  for(const selector of ['inventory-summary','inventory-panel','pos-intro','pos-product-searchbar','pos-cart-panel','settings-grid','settings-profile','settings-backup']) assert.ok(main.includes(selector),selector);
});
test('PWA browser theme matches the approved Cream Walnut and Navy design',()=>{
  assert.match(index,/theme-color" content="#142C46"/);assert.match(manifest,/"theme_color": "#142C46"/);assert.match(manifest,/"background_color": "#F5EEE5"/);
});
test('Dashboard and every module share the new organized visual system',()=>{
  for(const selector of ['dashboard-overview-grid','dashboard-insights-panel','dashboard-financial-summary','pos-cart-panel','inventory-panel','people-card','supplier-workspace-panel','report-filter-panel','settings-profile']) assert.ok(css.includes(selector),selector);
  assert.ok(css.includes('BookPOS Signature Redesign'));
  assert.ok(css.includes('@media(max-width:760px)'));
});
test('Desktop navigation stays open while mobile navigation remains a drawer',()=>{
  assert.ok(main.includes('sidebarOpen=window.innerWidth>760'));
});
