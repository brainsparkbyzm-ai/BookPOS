import test from 'node:test';
import assert from 'node:assert/strict';
import { validateLedgerEntry, ledgerBalance, ledgerTotals, calculateSettlement, toMinorUnits, validatePaymentAgainstBalance } from '../src/modules/ledger.js';

test('customer ledger balance increases with charges and decreases with payments', () => {
  const rows = [
    { entityType: 'customer', entityId: 'C1', type: 'customer-charge', amount: 120 },
    { entityType: 'customer', entityId: 'C1', type: 'customer-payment', amount: 45 },
    { entityType: 'customer', entityId: 'C2', type: 'customer-charge', amount: 20 }
  ];
  assert.equal(ledgerBalance(rows, 'customer', 'C1'), 75);
});

test('supplier ledger balance increases with bills and decreases with payments', () => {
  const rows = [
    { entityType: 'supplier', entityId: 'S1', type: 'supplier-bill', amount: 300 },
    { entityType: 'supplier', entityId: 'S1', type: 'supplier-payment', amount: 100 }
  ];
  assert.equal(ledgerBalance(rows, 'supplier', 'S1'), 200);
});

test('ledger entries reject invalid amount and mismatched account type', () => {
  const base = { id: 'L1', entityType: 'customer', entityId: 'C1', type: 'customer-payment', date: '2026-12-07', amount: 10 };
  assert.equal(validateLedgerEntry(base), true);
  assert.throws(() => validateLedgerEntry({ ...base, amount: 0 }), /greater than zero/i);
  assert.throws(() => validateLedgerEntry({ ...base, type: 'supplier-payment' }), /does not match/i);
  assert.throws(() => validateLedgerEntry({ ...base, date: '2026-02-31' }), /valid YYYY-MM-DD/i);
});

test('ledger totals report net customer receivables and supplier payables', () => {
  const totals = ledgerTotals([
    { entityType: 'customer', type: 'customer-charge', amount: 80 },
    { entityType: 'customer', type: 'customer-payment', amount: 30 },
    { entityType: 'supplier', type: 'supplier-bill', amount: 120 },
    { entityType: 'supplier', type: 'supplier-payment', amount: 40 }
  ]);
  assert.deepEqual(totals, { customerDue: 50, supplierDue: 80, supplierReceivable: 0 });
});

test('credit notes reduce customer receivables after a credit-sale return', () => {
  const rows = [
    { entityType: 'customer', entityId: 'C1', type: 'customer-charge', amount: 250 },
    { entityType: 'customer', entityId: 'C1', type: 'customer-credit-note', amount: 50 }
  ];
  assert.equal(ledgerBalance(rows, 'customer', 'C1'), 200);
  assert.equal(ledgerTotals(rows).customerDue, 200);
});

test('supplier debit notes reduce supplier payables', () => {
  const rows = [
    { entityType: 'supplier', entityId: 'S1', type: 'supplier-bill', amount: 400 },
    { entityType: 'supplier', entityId: 'S1', type: 'supplier-debit-note', amount: 75 }
  ];
  assert.equal(ledgerBalance(rows, 'supplier', 'S1'), 325);
  assert.equal(ledgerTotals(rows).supplierDue, 325);
});


test('part-payment settlement splits invoice into received and outstanding balances', () => {
  assert.deepEqual(calculateSettlement(125.75, 'partial', 50.25), { paymentStatus: 'partial', amountPaid: 50.25, balanceDue: 75.5 });
});

test('paid and credit settlement normalize received and due amounts', () => {
  assert.deepEqual(calculateSettlement(80, 'paid'), { paymentStatus: 'paid', amountPaid: 80, balanceDue: 0 });
  assert.deepEqual(calculateSettlement(80, 'credit'), { paymentStatus: 'credit', amountPaid: 0, balanceDue: 80 });
});

test('settlement rejects overpayment and invalid part-payments', () => {
  assert.throws(() => calculateSettlement(100, 'partial', 100), /less than the transaction total/i);
  assert.throws(() => calculateSettlement(100, 'credit', 1), /cannot include a payment/i);
  assert.throws(() => calculateSettlement(100, 'unknown', 0), /payment status/i);
  assert.throws(() => calculateSettlement(100, 'paid', 99), /paid in full/i);
  assert.throws(() => calculateSettlement(100, 'partial', -1), /between zero/i);
});

test('money helpers use exact minor units and reject more than two decimals', () => {
  assert.equal(toMinorUnits(12.34), 1234);
  assert.throws(() => toMinorUnits(12.345), /two decimal places/i);
});

test('manual customer and supplier payments cannot exceed latest account balance', () => {
  assert.equal(validatePaymentAgainstBalance({ entityType: 'customer', type: 'customer-payment', amount: 40 }, 50), true);
  assert.equal(validatePaymentAgainstBalance({ entityType: 'supplier', type: 'supplier-payment', amount: 20 }, 20), true);
  assert.throws(() => validatePaymentAgainstBalance({ entityType: 'customer', type: 'customer-payment', amount: 50.01 }, 50), /exceeds the outstanding balance/i);
});

test('ledger arithmetic remains cent-accurate across many entries', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ entityType: 'customer', entityId: 'C-cent', type: i % 2 ? 'customer-payment' : 'customer-charge', amount: 0.1 }));
  assert.equal(ledgerBalance(rows, 'customer', 'C-cent'), 0);
});


test('supplier refund received reduces supplier receivable and cannot exceed it', () => {
  const rows = [
    { entityType: 'supplier', entityId: 'S2', type: 'supplier-debit-note', amount: 125 },
    { entityType: 'supplier', entityId: 'S2', type: 'supplier-bill', amount: 100 },
  ];
  assert.equal(ledgerBalance(rows, 'supplier', 'S2'), -25);
  assert.equal(ledgerTotals(rows).supplierReceivable, 25);
  const refund = { entityType: 'supplier', entityId: 'S2', type: 'supplier-refund-received', amount: 20 };
  assert.equal(validatePaymentAgainstBalance(refund, -25), true);
  assert.throws(() => validatePaymentAgainstBalance({ ...refund, amount: 26 }, -25), /refund exceeds/i);
  assert.equal(ledgerBalance([...rows, refund], 'supplier', 'S2'), -5);
});
