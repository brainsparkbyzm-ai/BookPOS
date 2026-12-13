import test from 'node:test';
import assert from 'node:assert/strict';
import { csv, esc, num, today, month, calculateBill, calculateRefund, hasUnreturnedItems } from '../src/modules/utils.js';
import { validateBackup, validateSaleRecord } from '../src/modules/db.js';

test('CSV exports CRLF rows and escapes quotes', () => {
  const expected = ['"Name","Note"', '"Book","He said ""hi"""'].join('\r\n');
  assert.equal(csv([['Name', 'Note'], ['Book', 'He said "hi"']]), expected);
});

test('CSV export neutralises spreadsheet formula injection in untrusted text', () => {
  const output = csv([['=1+1', '  @SUM(A1:A2)', '-cmd|x', -12.5, '+text', '\t=HYPERLINK("https://bad.example")']]);
  assert.ok(output.includes("\"'=1+1\""));
  assert.ok(output.includes("\"'  @SUM(A1:A2)\""));
  assert.ok(output.includes("\"'-cmd|x\""));
  assert.ok(output.includes('"-12.5"'));
  assert.ok(output.includes("\"'+text\""));
  assert.ok(output.includes("'\t=HYPERLINK"));
});

test('tax-inclusive bill and refund amounts extract tax into minor currency units', () => {
  const bill = calculateBill(20.01, 0, 5);
  assert.equal(bill.tax, 0.95);
  assert.equal(bill.taxable, 19.06);
  assert.equal(bill.total, 20.01);

  const refund = calculateRefund(20.01, 0, 5);
  assert.deepEqual(refund, { subtotal: 19.06, tax: 0.95, total: 20.01 });
});

test('HTML escaping protects special characters', () => {
  assert.equal(esc(`<tag a="b">&'`), '&lt;tag a=&quot;b&quot;&gt;&amp;&#39;');
});

test('numeric parsing safely handles invalid values', () => {
  assert.equal(num('12.5'), 12.5);
  assert.equal(num('not-a-number'), 0);
  assert.equal(num(undefined), 0);
});

test('date helpers return local ISO date and month formats', () => {
  assert.match(today(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(month(), today().slice(0, 7));
});

test('backup validator accepts a valid BookPOS backup', () => {
  assert.equal(validateBackup({ app: 'BookPOS', schema: 2, data: { books: [{ id: 'BOOK-1' }], sales: [] } }), true);
});

test('backup validator rejects unknown stores', () => {
  assert.throws(() => validateBackup({ schema: 2, data: { adminSecrets: [{ id: 'x' }] } }), /unknown store/i);
});

test('backup validator rejects records without IDs', () => {
  assert.throws(() => validateBackup({ schema: 2, data: { books: [{ name: 'Missing ID' }] } }), /every record needs an ID/i);
});

test('backup validator rejects unsupported schemas and malformed payloads', () => {
  assert.throws(() => validateBackup({ schema: 99, data: {} }), /Invalid BookPOS backup/i);
  assert.throws(() => validateBackup({ schema: 2, data: [] }), /Invalid BookPOS backup/i);
});


test('tax-inclusive bill clamps discounts and extracts tax after the discount', () => {
  assert.deepEqual(calculateBill(100, 10, 15), {
    subtotal: 100, discount: 10, netSubtotal: 86.96, netDiscount: 8.7,
    taxable: 78.26, tax: 11.74, total: 90, revenue: 78.26, rate: 15
  });
  assert.equal(calculateBill(100, 150, 15).total, 0);
});

test('tax-inclusive refunds return the discounted gross amount and split out tax', () => {
  assert.deepEqual(calculateRefund(50, 5, 15), { subtotal: 39.13, tax: 5.87, total: 45 });
});


test('partial return status remains partial until every sold unit is returned', () => {
  assert.equal(hasUnreturnedItems([{ qty: 2, returnedQty: 1 }, { qty: 1 }]), true);
  assert.equal(hasUnreturnedItems([{ qty: 2, returnedQty: 2 }]), false);
});

test('sale validation checks line totals, discounts, tax and cost consistency', () => {
  const valid = { id: 'S1', items: [{ bookId: 'B1', qty: 2, price: 50, cost: 30 }], subtotal: 100, discount: 10, tax: 13.5, total: 103.5, cost: 60 };
  assert.equal(validateSaleRecord(valid).get('B1'), 2);
  assert.throws(() => validateSaleRecord({ ...valid, subtotal: 90 }), /subtotal does not match/i);
  assert.throws(() => validateSaleRecord({ ...valid, total: 99 }), /total does not match/i);
  assert.throws(() => validateSaleRecord({ ...valid, cost: 55 }), /cost does not match/i);
});


test('sale validation preserves over-tendered cash separately from invoice payment and change', () => {
  const sale = {
    id: 'S-CASH',
    items: [{ bookId: 'B1', qty: 2, price: 50, cost: 30 }],
    subtotal: 100, discount: 10, tax: 13.5, total: 103.5, cost: 60,
    paymentStatus: 'paid', paymentMethod: 'Cash',
    amountPaid: 103.5, amountTendered: 110, changeDue: 6.5, balanceDue: 0
  };
  assert.equal(validateSaleRecord(sale).get('B1'), 2);
});

test('sale validation rejects inconsistent tender, change and outstanding balance', () => {
  const sale = {
    id: 'S-CASH-BAD',
    items: [{ bookId: 'B1', qty: 2, price: 50, cost: 30 }],
    subtotal: 100, discount: 10, tax: 13.5, total: 103.5, cost: 60,
    paymentStatus: 'partial', paymentMethod: 'Cash',
    amountPaid: 40, amountTendered: 50, changeDue: 10, balanceDue: 63.5
  };
  assert.throws(() => validateSaleRecord({ ...sale, amountTendered: 39 }), /cash tendered cannot be less/i);
  assert.throws(() => validateSaleRecord({ ...sale, changeDue: 9 }), /change due does not match/i);
  assert.throws(() => validateSaleRecord({ ...sale, balanceDue: 60 }), /balance due does not match/i);
  assert.throws(() => validateSaleRecord({ ...sale, amountPaid: 104 }), /between zero and the transaction total/i);
  assert.throws(() => validateSaleRecord({ ...sale, paymentStatus: 'paid', amountPaid: 40 }), /paid transaction must be paid in full/i);
  assert.throws(() => validateSaleRecord({ ...sale, paymentStatus: 'credit', amountPaid: 1 }), /credit transaction cannot include a payment/i);
  assert.throws(() => validateSaleRecord({ ...sale, amountPaid: 0 }), /part-payment must be greater than zero/i);
});

test('legacy sales without cash settlement fields remain valid', () => {
  const sale = {
    id: 'S-LEGACY',
    items: [{ bookId: 'B1', qty: 2, price: 50, cost: 30 }],
    subtotal: 100, discount: 10, tax: 13.5, total: 103.5, cost: 60
  };
  assert.equal(validateSaleRecord(sale).get('B1'), 2);
});

test('backup validator rejects duplicate record IDs that would overwrite data during restore', () => {
  assert.throws(() => validateBackup({ schema: 3, data: { books: [{ id: 'B1', name: 'One' }, { id: 'B1', name: 'Two' }] } }), /duplicate IDs/i);
});
