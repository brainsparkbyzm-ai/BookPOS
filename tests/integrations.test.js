import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { formatThermalReceipt, buildEscPosRasterCommand } from '../src/modules/thermal-printer.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const main=readFileSync(join(root,'src','main.js'),'utf8');
const db=readFileSync(join(root,'src','modules','db.js'),'utf8');
const printer=readFileSync(join(root,'src','modules','thermal-printer.js'),'utf8');
const sync=readFileSync(join(root,'src','modules','sync.js'),'utf8');
const server=readFileSync(join(root,'sync-server','server.mjs'),'utf8');
const printModule=readFileSync(join(root,'src','modules','print.js'),'utf8');

test('database v4 contains chart, journals, local users and sync metadata stores',()=>{
  assert.match(db,/const DB_VERSION = 4/);
  for(const store of ['accounts','journalEntries','users','syncMeta']) assert.match(db,new RegExp(`'${store}'`));
  assert.match(db,/ensureAccountingSetup/);
});

test('sales, purchases, returns, expenses and manual ledger records post journals atomically',()=>{
  for(const fn of ['journalForSale','journalForPurchase','journalForReturn','journalForExpense','journalForLedger']) assert.ok(db.includes(fn),fn);
  assert.match(db,/db\.transaction\(\['expenses', 'audit', 'journalEntries'\], 'readwrite'\)/);
});

test('accounting workspace includes manual journal, trial balance, statements and exports',()=>{
  for(const selector of ['id="manualJournal"','id="openingBalances"','id="exportTrial"','id="exportJournals"','Trial balance','Income statement','Balance sheet']) assert.ok(main.includes(selector),selector);
  assert.match(main,/saveJournalAtomic\(journal\)/);
});

test('user access supports roles, password reset and account disable/enable',()=>{
  for(const marker of ['data-user-role','data-user-password','data-user-toggle','getLoginLockout','recordFailedLogin']) assert.ok(main.includes(marker),marker);
});

test('cloud integration uses HTTPS, optimistic revisions and never syncs the local bearer secret',()=>{
  assert.match(sync,/Cloud sync requires HTTPS/);
  assert.match(sync,/If-Match/);
  assert.match(sync,/cloudToken/);
  assert.match(sync,/sanitiseSnapshot/);
  assert.match(server,/timingSafeEqual/);
  assert.match(server,/withStoreWriteLock/);
});

test('thermal connector supports ESC/POS USB, test print and receipt output with browser fallback',()=>{
  assert.match(printer,/navigator\.usb\?\.requestDevice/);
  assert.match(printer,/0x1b,0x40/);
  assert.match(main,/printThermalReceipt/);
  assert.match(main,/prepareReceiptWindow/);
  assert.match(main,/receipt\(sale,settings\(\),receiptWindow\)/);
});


test('thermal receipt formatter supports 58mm and 80mm paper and wraps long product names', () => {
  const sale = { id: 'S1', invoice: 'INV-1', date: '2026-12-08', items: [{ name: 'A very long product title that should wrap onto more than one line for narrow paper', qty: 2, price: 100 }], subtotal: 200, discount: 0, tax: 0, total: 200, amountPaid: 200, balanceDue: 0, paymentMethod: 'Cash' };
  const narrow = new TextDecoder().decode(formatThermalReceipt(sale, { shopName: 'BookPOS', currency: 'PKR', receiptWidth: 58 }));
  const wide = new TextDecoder().decode(formatThermalReceipt(sale, { shopName: 'BookPOS', currency: 'PKR', receiptWidth: 80 }));
  assert.match(narrow, /A very long product title/);
  assert.match(wide, /A very long product title/);
  assert.ok(narrow.includes('-'.repeat(32)));
  assert.ok(wide.includes('-'.repeat(48)));
  assert.match(narrow, /TOTAL/);
  assert.match(wide, /INV-1/);
});


test('browser receipt fallback honours selected 58mm/80mm paper width', () => {
  assert.match(printModule, /Number\(settings\.receiptWidth\) === 80 \? 80 : 58/);
  assert.match(printModule, /@page\{size:\$\{width\}mm auto/);
});


test('accounting edits and opening balances are Administrator-only while Manager view stays read-only', () => {
  assert.match(main, /const canEditAccounting=currentUser\?\.role==='admin'/);
  assert.match(main, /Read-only accounting access/);
  assert.match(main, /Only an Administrator can post manual accounting journals/);
  assert.match(main, /Only an Administrator can set opening balances/);
});

test('returns update invoice settlement atomically and no longer create duplicate audit rows', () => {
  assert.match(db, /settleSaleAfterReturn\(current, refundTotal\)/);
  assert.match(db, /current\.amountPaid = settlement\.amountPaid/);
  assert.match(db, /current\.balanceDue = settlement\.balanceDue/);
  assert.match(db, /current\.returnSettlementVersion = settlement\.returnSettlementVersion/);
  assert.match(main, /saveReturnAtomic\(sale,refund,selected\);await refresh\(\)/);
  assert.doesNotMatch(main, /saveReturnAtomic\(sale,refund,selected\);await put\('audit'/);
});


test('thermal receipt supports store logo raster commands for ESC/POS printers', () => {
  const pixels = new Uint8ClampedArray([
    0,0,0,255, 255,255,255,255,
    255,255,255,255, 0,0,0,255
  ]);
  const bytes = buildEscPosRasterCommand(2, 2, pixels);
  assert.deepEqual([...bytes.slice(0, 8)], [0x1d,0x76,0x30,0x00,1,0,2,0]);
  assert.equal(bytes.length, 10);
  assert.equal(bytes[8], 0x80);
  assert.equal(bytes[9], 0x40);
  assert.match(printer, /receiptLogoRaster/);
  assert.match(printer, /settings\.storeLogoDataUrl/);
});


test('supplier purchases always post bill and payment sub-ledger entries when a supplier is selected', () => {
  assert.match(db, /purchase\.supplierId && totalMinor > 0/);
  assert.match(db, /AUTO-PURCHASE-\$\{purchase\.id\}/);
  assert.match(db, /AUTO-PURCHASE-PAYMENT-\$\{purchase\.id\}/);
  assert.match(db, /knownPurchaseLedger/);
});

test('supplier debit-note excess is booked as supplier receivable and refund receipt clears it', () => {
  const accounts = readFileSync(join(root,'src','modules','accounting.js'),'utf8');
  const ledger = readFileSync(join(root,'src','modules','ledger.js'),'utf8');
  assert.match(accounts, /Supplier Receivable/);
  assert.match(accounts, /supplierPayableBefore/);
  assert.match(accounts, /supplier-refund-received/);
  assert.match(ledger, /Refund exceeds the amount receivable/);
  assert.match(main, /Record refund received/);
});


test('startup seeds new Supplier Receivable account without replacing existing chart accounts', () => {
  assert.match(readFileSync(join(root,'src','modules','accounting.js'),'utf8'), /id: '1150', name: 'Supplier Receivable'/);
  assert.match(db, /const missingAccounts = DEFAULT_ACCOUNTS\.filter/);
  assert.match(db, /bulkPut\('accounts', missingAccounts\)/);
});

test('existing supplier-linked purchase history gets bill and payment ledger backfill once', () => {
  assert.match(db, /knownPurchaseLedger/);
  assert.match(db, /ledgerBackfill\.push/);
  assert.match(db, /ledgerEntriesBackfilled/);
});
