import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const main = await readFile(new URL('../src/main.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../src/style.css', import.meta.url), 'utf8');

test('POS uses a single compact product finder row and hides the default catalogue grid', () => {
  assert.match(main, /pos-product-searchbar/);
  assert.match(main, /function matches\(q\)[\s\S]*if\(!query\)return/);
  assert.match(main, /id="cam"/);
  assert.doesNotMatch(main, /PRODUCT CATALOGUE/);
});

test('customer records show lifetime totals and a persistent transaction account', () => {
  assert.match(main, /summarizeCustomerAccount/);
  assert.match(main, /data-person-view/);
  assert.match(main, /function openPersonAccount/);
  assert.match(main, /sales\.filter\(row=>row\.customerId===personId\)/);
  assert.match(main, /saveLedgerEntryAtomic\(entry\)/);
});

test('supplier records show payables, invoices, payments and their own barcode receiving scanner', () => {
  assert.match(main, /summarizeSupplierAccount/);
  assert.match(main, /supplierPurchaseStop/);
  assert.match(main, /startSupplierPurchaseScanner/);
  assert.match(main, /supplierInvoice/);
  assert.match(main, /Record purchase/);
});

test('mobile people records use responsive account cards and compact POS controls', () => {
  assert.match(css, /\.people-cards\s*\{[^}]*display:\s*none/);
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.people-cards\s*\{\s*display:\s*grid/);
  assert.match(css, /\.people-table\s*\{\s*display:\s*none/);
  assert.match(css, /\.pos-product-searchbar/);
  assert.match(css, /\.auth-shell\s*\{/);
  assert.ok(css.includes('.people-card') && css.includes('color: var(--text)'));
});
test('edit product scanner excludes its own existing barcode from duplicate detection', () => {
  assert.match(main, /data-product-id="\$\{esc\(b\?\.id\|\|''\)\}"/);
  assert.match(main, /editingProductId[\s\S]*x\.id!==editingProductId&&x\.barcode===code/);
});

test('customer return timeline does not duplicate an automatic customer credit note', () => {
  assert.match(main, /getUnledgeredCustomerReturns\(ledgerRows,linkedReturns\)/);
  assert.match(main, /visibleLedgerRows=ledgerRows\.filter\(row=>!\(row\.automatic&&\['sale','purchase'\]\.includes\(row\.sourceType\)\)\)/);
});


test('POS offers an independent typed customer name and five-purchase auto-save policy', () => {
  assert.match(main, /id="customerName"/);
  assert.match(main, /shouldAutoSaveCustomer\(sale\.customerName,state\.sales,paymentStatus,5\)/);
  assert.match(main, /Automatically saved after five named purchases/);
  assert.match(main, /findUnlinkedNamedSales\(sale\.customerName,state\.sales\)/);
});
