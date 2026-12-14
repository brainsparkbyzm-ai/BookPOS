import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'src', 'main.js'), 'utf8');
const css = readFileSync(join(root, 'src', 'style.css'), 'utf8');

test('POS billing owns a dedicated continuous scanner area and stop handle', () => {
  assert.ok(main.includes('id="camarea"'));
  assert.ok(main.includes("document.querySelector('#cam').onclick=startPosCameraScanner"));
  assert.ok(main.includes("scope:'pos',continuous:true"));
  assert.ok(main.includes('addCart(product.id,false)'));
  assert.ok(main.includes('posScanStop=null'));
});

test('Inventory catalogue has its own one-shot scanner and workflow', () => {
  assert.ok(main.includes('id="inventoryCamArea"'));
  assert.ok(main.includes("document.querySelector('#inventoryCam').onclick"));
  assert.ok(main.includes("scope:'inventory',continuous:false"));
  assert.ok(main.includes('startInventoryLookupScanner'));
  assert.ok(main.includes('createScannedInventoryProduct'));
  assert.ok(main.includes('inventoryLookupStop=null'));
});

test('Add/Edit Product has a separate one-shot barcode field scanner', () => {
  assert.ok(main.includes("document.querySelector('#scanBookBarcode').onclick=startInventoryEntryScanner"));
  assert.ok(main.includes("scope:'entry',continuous:false"));
  assert.ok(main.includes('name="barcode"'));
  assert.ok(main.includes('inventoryEntryStop=null'));
});

test('POS and both inventory scanners have independent stop handles', () => {
  assert.ok(main.includes('function stopPosCameraScanner('));
  assert.ok(main.includes('function stopInventoryLookupScanner('));
  assert.ok(main.includes('function stopInventoryEntryScanner('));
  assert.ok(main.includes('function stopInventoryCameraScanner(){stopInventoryLookupScanner();stopInventoryEntryScanner();stopSupplierPurchaseScanner();}'));
});

test('sidebar hamburger fully hides navigation and persists its open state', () => {
  assert.ok(main.includes('id="mainSidebar"'));
  assert.ok(main.includes('id="sidebarHamburger"'));
  assert.ok(main.includes("sidebar.classList.toggle('sidebar-off',!sidebarOpen)"));
  assert.ok(main.includes("sidebar.setAttribute('aria-hidden',String(!sidebarOpen))"));
  assert.ok(main.includes("localStorage.setItem('bookpos.sidebarOpen',sidebarOpen?'1':'0')"));
  assert.ok(main.includes('sidebarOpen=window.innerWidth>760'));
  assert.ok(main.includes("menuButton.addEventListener('click',()=>syncSidebarState(!sidebarOpen))"));
  assert.ok(css.includes('#app>.sidebar.sidebar-off'));
  assert.ok(css.includes('transform:translateX(calc(-100% - 18px))'));
  assert.ok(css.includes('#app>.sidebar.sidebar-off~main'));
});

test('the same hamburger reopens the hidden sidebar from the workspace edge', () => {
  assert.ok(main.includes('id="sidebarHamburger"'));
  assert.ok(main.includes("menuButton.setAttribute('aria-label',sidebarOpen?'Close navigation':'Open navigation')"));
  assert.ok(css.includes('#app>.sidebar.sidebar-off~main .sidebar-hamburger{left:16px}'));
  assert.ok(css.includes('.sidebar-hamburger{'));
});

test('Sidebar drawer supports mobile backdrop and Escape close', () => {
  assert.ok(main.includes('id="sidebarBackdrop"'));
  assert.ok(main.includes("event.key==='Escape'"));
  assert.ok(css.includes('.sidebar-backdrop:not([hidden])'));
  assert.ok(css.includes('@media(max-width:760px)'));
});

test('Sidebar preference is persisted and restored', () => {
  assert.ok(main.includes("localStorage.getItem('bookpos.sidebarOpen')"));
  assert.ok(main.includes("localStorage.setItem('bookpos.sidebarOpen'"));
  assert.ok(main.includes('syncSidebarState(sidebarOpen)'));
});

test('Cream, Walnut and Deep Navy design tokens and premium typography are present', () => {
  assert.ok(css.includes('--bp-ink:#142C46'));
  assert.ok(css.includes('--bp-sage:#91603D'));
  assert.ok(css.includes('--bp-ivory:#F5EEE5'));
  assert.ok(css.includes('--bp-brass:#B96C3C'));
  assert.ok(css.includes("font-family:'Manrope','DM Sans',Arial,sans-serif"));
  assert.ok(css.includes('font-weight:900'));
});

test('opening balances can be posted once and later edits must use a general journal', () => {
  assert.ok(main.includes("entry.sourceType==='opening-balance'"));
  assert.ok(main.includes('Opening balances have already been posted. Use New journal for later corrections.'));
  assert.ok(main.includes('Opening balances set'));
});

test('manual ledger labels separate invoices/bills from opening balance entry', () => {
  assert.ok(main.includes('Customer invoice / charge'));
  assert.ok(main.includes('Supplier bill / invoice'));
  assert.ok(main.includes('Opening receivables/payables should be entered through Accounting'));
});
