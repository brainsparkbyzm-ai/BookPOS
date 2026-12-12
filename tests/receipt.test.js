import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escPosQrCommands } from '../src/modules/thermal-printer.js';
const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = path => readFileSync(join(root, path), 'utf8');

test('receipt supports official HTTPS website URL and normalizes bare domains', () => {
  const print = read('src/modules/print.js');
  assert.match(print, /export function normalizeReceiptWebsite/);
  assert.match(print, /https:\/\//);
  assert.match(print, /Use an HTTPS address for your official website/);
});

test('receipt uses exactly one official website QR and no invoice ID barcode', () => {
  const print = read('src/modules/print.js');
  assert.match(print, /QRCode\.toDataURL\(website/);
  assert.match(print, /Scan to visit our website/);
  assert.doesNotMatch(print.slice(print.indexOf('export async function receipt'), print.indexOf('export function printLabel')), /JsBarcode\(/);
  assert.match(read('src/modules/thermal-printer.js'), /escPosQrCommands\(settings\.receiptWebsite/);
});

test('receipt records cashier and customer snapshots at checkout', () => {
  const main = read('src/main.js');
  assert.match(main, /cashierName:currentUser\?\.name/);
  assert.match(main, /customerName:typedCustomerName/);
  assert.match(read('src/modules/print.js'), /sale\.cashierName/);
  assert.match(read('src/modules/print.js'), /sale\.customerName/);
  assert.match(read('src/modules/print.js'), /Amount Paid/);
});

test('store profile exposes email, official website, slogan and return policy', () => {
  const main = read('src/main.js');
  for (const field of ['storeEmail','receiptWebsite','receiptSlogan','returnPolicy','shopSubtitle','businessOwner','businessRegistration','whatsapp']) assert.match(main, new RegExp(`name="${field}"`));
  assert.match(main, /normalizeReceiptWebsite\(d\.receiptWebsite\)/);
});

test('cash tender and change are stored separately from the amount applied to the invoice', () => {
  const main = read('src/main.js');
  assert.match(main, /amountTendered/);
  assert.match(main, /changeDue/);
  assert.match(main, /cashierRole:currentUser\?\.role/);
});

test('ESC/POS thermal receipt emits a QR command containing the official website URL', () => {
  const bytes = escPosQrCommands('https://books.example.com');
  assert.ok(bytes.length > 20);
  assert.ok(bytes.includes(0x31) && bytes.includes(0x51));
  assert.equal(bytes.filter((value, index) => value === 0x31 && bytes[index + 1] === 0x51).length, 1);
  assert.equal(new TextDecoder().decode(bytes).includes('https://books.example.com'), true);
});

test('empty official website does not generate a misleading QR code', () => {
  assert.equal(escPosQrCommands('https://books.example.com').length > 0, true);
  assert.equal(escPosQrCommands('').length, 0);
});


test('receipt layout uses responsive fixed-width columns and includes the saved store logo', () => {
  const print = read('src/modules/print.js');
  assert.match(print, /storeLogoDataUrl/);
  assert.match(print, /class="store-logo"/);
  assert.match(print, /grid-template-columns:24% 3% minmax\(0,1fr\)/);
  assert.match(print, /table-layout:fixed/);
  assert.match(print, /colgroup/);
  assert.match(print, /calc\(\$\{width\}mm - 2mm\)/);
});

test('receipt separates amount applied to invoice from cash tendered and change', () => {
  const print = read('src/modules/print.js');
  assert.match(print, /Amount Paid/);
  assert.match(print, /Cash Tendered/);
  assert.match(print, /Change Due/);
  assert.match(print, /receiptMoney\(amountPaid/);
});

test('store profile accepts shop logo and complete business identity fields', () => {
  const main = read('src/main.js');
  for (const field of ['storeLogoFile','storeLogoDataUrl','shopName','shopSubtitle','businessOwner','phone','whatsapp','storeEmail','businessRegistration','address']) assert.ok(main.includes(field), field);
  assert.match(main, /900\*1024/);
  assert.match(main, /image\/png/);
});


test('customer account timeline retains automatic return credit-note rows instead of hiding them', () => {
  const main = read('src/main.js');
  assert.match(main, /visibleLedgerRows=ledgerRows\.filter\(row=>!\(row\.automatic&&\['sale','purchase'\]\.includes\(row\.sourceType\)\)\)/);
});


test('receipt print window is reserved synchronously before checkout database awaits', () => {
  const main = read('src/main.js');
  const finish = main.slice(main.indexOf('async function finishSale'), main.indexOf('function salesPage'));
  assert.match(finish, /const receiptWindow=prepareReceiptWindow\(\)/);
  assert.ok(finish.indexOf('prepareReceiptWindow()') < finish.indexOf('await put('));
  assert.match(finish, /receipt\(sale,settings\(\),receiptWindow\)/);
});

test('receipt reprint reserves its fallback popup in the click handler before async printer work', () => {
  const main = read('src/main.js');
  const sales = main.slice(main.indexOf('function salesPage'), main.indexOf('function returnsPage'));
  assert.match(sales, /const printWindow=prepareReceiptWindow\(\)/);
  assert.match(sales, /receipt\(sale,settings\(\),printWindow\)/);
});

test('receipt uses a prepared popup and invokes print after the receipt document loads', () => {
  const print = read('src/modules/print.js');
  assert.match(print, /export function prepareReceiptWindow\(\)/);
  assert.match(print, /preparedWindow === undefined \? prepareReceiptWindow\(\) : preparedWindow/);
  assert.match(print, /addEventListener\('load', triggerPrint/);
  assert.match(print, /win\.print\(\)/);
  assert.match(print, /win\.document\.open\(\)/);
});
