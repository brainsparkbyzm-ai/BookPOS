import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'src', 'main.js'), 'utf8');
const css = readFileSync(join(root, 'src', 'style.css'), 'utf8');
const theme = readFileSync(join(root, 'src', 'theme.js'), 'utf8');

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
  assert.match(css, /#app\\s*>\\s*\\.sidebar\\.sidebar-off/);
  assert.match(css, /transform:\\s*translateX\\(calc\\(-100% - 16px\\)\\)/);
  assert.match(css, /#app\\s*>\\s*\\.sidebar\\.sidebar-off\\s*~\\s*\\.workspace-main/);
});

test('the same hamburger reopens the hidden sidebar from the workspace edge', () => {
  assert.ok(main.includes('id="sidebarHamburger"'));
  assert.ok(main.includes("menuButton.setAttribute('aria-label',sidebarOpen?'Close navigation':'Open navigation')"));
  assert.match(css, /\\.sidebar-hamburger\\s*\\{/);
  assert.ok(css.includes('.sidebar-hamburger{'));
});

test('Sidebar drawer supports mobile backdrop and Escape close', () => {
  assert.ok(main.includes('id="sidebarBackdrop"'));
  assert.ok(main.includes("event.key==='Escape'"));
  assert.match(css, /\\.sidebar-backdrop\\s*\\{/);\n  assert.match(css, /\\.sidebar-backdrop\\[hidden\\]\\s*\\{/);
  assert.match(css, /@media \\(max-width: 767px\\)/);
});

test('Sidebar preference is persisted and restored', () => {
  assert.ok(main.includes("localStorage.getItem('bookpos.sidebarOpen')"));
  assert.ok(main.includes("localStorage.setItem('bookpos.sidebarOpen'"));
  assert.ok(main.includes('syncSidebarState(sidebarOpen)'));
});

test('Cream, Walnut and Deep Navy design tokens and premium typography are present', () => {
  for (const token of ['--bg: #F4F6FA','--primary: #0D9488','--sidebar-bg: #0F172A','--accent: #F59E0B']) {
    assert.ok(css.includes(token), token);
  }
  assert.ok(css.includes('family=Inter'));
  assert.ok(css.includes('font-family: var(--font)'));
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

test('dark theme toggle persists preference without changing business data handlers', () => {
  assert.ok(main.includes('data-theme-toggle'));
  assert.ok(theme.includes("localStorage.setItem('bookpos.theme', next)"));
  assert.ok(theme.includes('root.dataset.theme = next'));
  assert.ok(theme.includes('catch {}'));
});

test('navigation is grouped into the five requested headings and preserves all destinations', () => {
  for (const group of ['MAIN','SALES','STOCK & PEOPLE','FINANCE','ADMIN']) assert.ok(main.includes('>'+group+'</div>'), group);
  for (const name of ['Overview','New Sale / POS','Sales History','Returns & Refunds','Books & Inventory','Customers','Suppliers & Purchases','Accounts Ledger','Accounting','Expenses','Reports','User Access','Settings']) assert.ok(main.includes(name),name);
});
