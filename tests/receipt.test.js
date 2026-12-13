import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { escPosQrCommands, formatThermalReceipt } from '../src/modules/thermal-printer.js';
import { prepareReceiptWindow, receipt, normalizeReceiptWebsite } from '../src/modules/print.js';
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

function createMockReceiptWindow() {
  const listeners = new Map();
  const document = {
    readyState: 'loading',
    html: '',
    open() { this.html = ''; this.readyState = 'loading'; },
    write(markup) { this.html += markup; },
    close() { this.readyState = 'complete'; }
  };
  const win = {
    closed: false,
    document,
    printCount: 0,
    addEventListener(name, callback) { listeners.set(name, callback); },
    focus() {},
    setTimeout(callback) { callback(); },
    print() { this.printCount += 1; this.printedHtml = document.html; }
  };
  return { win, listeners };
}

const exampleSale = {
  invoice: 'INV-TEST-100',
  date: '2026-12-13',
  time: '10:30',
  cashierName: 'Cashier A',
  customerName: 'Test Customer',
  items: [{ name: 'Fiction Book', qty: 2, price: 50 }],
  subtotal: 100,
  discount: 10,
  netSubtotal: 86.96,
  netDiscount: 8.7,
  tax: 11.74,
  taxInclusive: true,
  total: 90,
  paymentMethod: 'Cash',
  amountPaid: 90,
  amountTendered: 100,
  changeDue: 10,
  balanceDue: 0
};

test('browser receipt renders correct 58mm and 80mm widths and tax-inclusive totals before printing once', async () => {
  for (const width of [58, 80]) {
    const { win, listeners } = createMockReceiptWindow();
    const printed = await receipt(exampleSale, { shopName: 'Test Store', currency: 'PKR', receiptWidth: width }, win);
    assert.equal(printed, true);
    assert.ok(win.document.html.includes(`@page{size:${width}mm auto;margin:1mm}`));
    assert.ok(win.document.html.includes('86.96'));
    assert.ok(win.document.html.includes('8.70'));
    assert.ok(win.document.html.includes('11.74'));
    assert.ok(win.document.html.includes('90.00'));
    assert.ok(win.document.html.includes('Cash Tendered'));
    assert.ok(win.document.html.includes('Change Due'));
    assert.equal(win.document.html.includes('Fiction Book'), true);
    listeners.get('load')?.();
    assert.equal(win.printCount, 1);
    assert.equal(win.printedHtml, win.document.html);
  }
});

test('browser receipt returns false when a prepared popup has been blocked', async () => {
  assert.equal(await receipt(exampleSale, { receiptWidth: 58 }, null), false);
});

test('receipt preparation opens the popup synchronously and writes a safe placeholder', () => {
  const { win } = createMockReceiptWindow();
  const previousWindow = globalThis.window;
  let openedWith = null;
  try {
    globalThis.window = { open: (...args) => { openedWith = args; return win; } };
    const prepared = prepareReceiptWindow();
    assert.equal(prepared, win);
    assert.deepEqual(openedWith, ['', '_blank', 'popup,width=480,height=820']);
    assert.ok(win.document.html.includes('Preparing receipt'));
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('receipt website accepts HTTPS domains and rejects insecure public and credential URLs', () => {
  assert.equal(normalizeReceiptWebsite('books.example.com'), 'https://books.example.com');
  assert.equal(normalizeReceiptWebsite('https://books.example.com/shop#receipt'), 'https://books.example.com/shop');
  assert.throws(() => normalizeReceiptWebsite('http://books.example.com'), /Use an HTTPS address/);
  assert.throws(() => normalizeReceiptWebsite('https://user:pass@books.example.com'), /without embedded credentials/);
});

test('thermal receipt strips control bytes from untrusted product, payment and date fields', () => {
  const hostileSale = {
    ...exampleSale,
    date: '2026-12-13\x1dV\x00',
    time: '10:30\x1b@',
    paymentMethod: 'Cash\x1b@',
    items: [{ name: 'Novel\x1b@\x1dV\u0000Series', qty: 1, price: 10 }]
  };
  const output = new TextDecoder().decode(formatThermalReceipt(hostileSale, { currency: 'PKR', receiptWidth: 58 }));
  const lines = output.split('\n');
  assert.equal(lines.find(line => line.includes('Novel')), '1. Novel @ V Series');
  assert.equal(lines.find(line => line.startsWith('Date:')), 'Date: 2026-12-13 V');
  assert.equal(lines.find(line => line.startsWith('Time:')), 'Time: 10:30 @');
  assert.match(lines.find(line => line.startsWith('Payment method')) || '', /Cash @$/);
});

test('58mm and 80mm ESC/POS headings fit their configured printer columns', () => {
  for (const [width, expectedColumns] of [[58,32],[80,48]]) {
    const bytes = formatThermalReceipt(exampleSale, { shopName: 'Test Store', currency: 'PKR', receiptWidth: width });
    const text = new TextDecoder().decode(bytes);
    const header = text.split('\n').find(line => line.includes('ITEM / QTY x PRICE'));
    assert.ok(header);
    assert.equal(header.length, expectedColumns);
    assert.ok(text.includes('86.96'));
    assert.ok(text.includes('8.70'));
    assert.ok(text.includes('11.74'));
    assert.ok(text.includes('PKR 90.00'));
    assert.ok(text.includes('Cash tendered'));
    assert.ok(text.includes('Change due'));
  }
});
