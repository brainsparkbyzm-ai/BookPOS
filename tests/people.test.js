import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCustomerAccount, summarizeSupplierAccount } from '../src/modules/people.js';

test('customer account totals retain sales, receipts, returns and outstanding ledger balance', () => {
  const customer = { id: 'C1' };
  const sales = [
    { id: 'S1', customerId: 'C1', date: '2026-12-01', total: 100, paymentStatus: 'partial', amountPaid: 40 },
    { id: 'S2', customerId: 'C1', date: '2026-12-02', total: 60, paymentStatus: 'paid', amountPaid: 60 },
    { id: 'S3', customerId: 'C2', date: '2026-12-03', total: 900, amountPaid: 900 }
  ];
  const returns = [{ id: 'R1', saleId: 'S1', date: '2026-12-04', total: 25, paymentStatusBeforeReturn: 'partial' }];
  const ledger = [
    { entityType: 'customer', entityId: 'C1', type: 'customer-charge', amount: 100 },
    { entityType: 'customer', entityId: 'C1', type: 'customer-payment', amount: 40, sourceType: 'sale' },
    { entityType: 'customer', entityId: 'C1', type: 'customer-credit-note', amount: 25 },
    { entityType: 'customer', entityId: 'C1', type: 'customer-payment', amount: 10 }
  ];
  const summary = summarizeCustomerAccount(customer, sales, returns, ledger);
  assert.equal(summary.grossSales, 160);
  assert.equal(summary.netSales, 135);
  assert.equal(summary.returns, 25);
  assert.equal(summary.amountReceived, 110);
  assert.equal(summary.balanceDue, 25);
  assert.equal(summary.invoiceCount, 2);
  assert.equal(summary.linkedTransactions, true);
});

test('supplier account totals retain purchases, supplier payments, returns and payable balance', () => {
  const supplier = { id: 'SUP1' };
  const purchases = [
    { id: 'P1', supplierId: 'SUP1', date: '2026-12-01', total: 100, paymentStatus: 'partial', amountPaid: 40 },
    { id: 'P2', supplierId: 'SUP1', date: '2026-12-02', total: 25, paymentStatus: 'paid', amountPaid: 25 },
    { id: 'P3', supplierId: 'SUP2', date: '2026-12-03', total: 999, amountPaid: 999 }
  ];
  const ledger = [
    { entityType: 'supplier', entityId: 'SUP1', type: 'supplier-bill', amount: 100 },
    { entityType: 'supplier', entityId: 'SUP1', type: 'supplier-payment', amount: 40, sourceType: 'purchase' },
    { entityType: 'supplier', entityId: 'SUP1', type: 'supplier-payment', amount: 10 },
    { entityType: 'supplier', entityId: 'SUP1', type: 'supplier-debit-note', amount: 5 }
  ];
  const summary = summarizeSupplierAccount(supplier, purchases, ledger);
  assert.equal(summary.grossPurchases, 125);
  assert.equal(summary.netPurchases, 120);
  assert.equal(summary.amountReceived, 75);
  assert.equal(summary.balanceDue, 45);
  assert.equal(summary.invoiceCount, 2);
  assert.equal(summary.linkedTransactions, true);
});

test('people account summaries are safe with empty legacy data', () => {
  assert.equal(summarizeCustomerAccount({ id: 'C' }).balanceDue, 0);
  assert.equal(summarizeSupplierAccount({ id: 'S' }).netPurchases, 0);
});

test('customer account return history does not double count automatic invoice and credit-note ledger rows', async () => {
  const { getUnledgeredCustomerReturns, summarizeCustomerAccount } = await import('../src/modules/people.js');
  const returns = [
    { id: 'R1', saleId: 'S1', date: '2026-12-04', total: 25 },
    { id: 'R2', saleId: 'S1', date: '2026-12-05', total: 10 }
  ];
  const ledgerRows = [
    { type: 'customer-credit-note', sourceType: 'return', sourceId: 'R1' }
  ];
  assert.deepEqual(getUnledgeredCustomerReturns(ledgerRows, returns).map(row => row.id), ['R2']);
  const summary = summarizeCustomerAccount(
    { id: 'C1' },
    [{ id: 'S1', customerId: 'C1', total: 100, amountPaid: 75 }],
    returns,
    [
      { entityType: 'customer', entityId: 'C1', type: 'customer-charge', amount: 100, sourceType: 'sale', sourceId: 'S1', automatic: true },
      { entityType: 'customer', entityId: 'C1', type: 'customer-credit-note', amount: 25, sourceType: 'return', sourceId: 'R1', automatic: true }
    ]
  );
  assert.equal(summary.transactionCount, 3);
});


test('supplier credit notes beyond payable are shown as receivable from supplier', () => {
  const summary = summarizeSupplierAccount(
    { id: 'SUP-REFUND' },
    [{ id: 'P1', supplierId: 'SUP-REFUND', total: 100, amountPaid: 0, paymentStatus: 'credit' }],
    [{ entityType: 'supplier', entityId: 'SUP-REFUND', type: 'supplier-bill', amount: 100 }, { entityType: 'supplier', entityId: 'SUP-REFUND', type: 'supplier-debit-note', amount: 125 }]
  );
  assert.equal(summary.balanceDue, -25);
  assert.equal(summary.payable, 0);
  assert.equal(summary.receivable, 25);
});


test('paid customer returns reduce net receipts and stay visible as return credits', () => {
  const customer = { id: 'C-RETURN' };
  const summary = summarizeCustomerAccount(customer,
    [{ id: 'S1', customerId: 'C-RETURN', total: 100, amountPaid: 100, paymentStatus: 'paid' }],
    [{ id: 'R1', saleId: 'S1', total: 25, paymentStatusBeforeReturn: 'paid' }],
    [{ entityType: 'customer', entityId: 'C-RETURN', type: 'customer-charge', amount: 100, sourceType: 'sale', automatic: true }]
  );
  assert.equal(summary.netSales, 75);
  assert.equal(summary.amountReceived, 75);
});
