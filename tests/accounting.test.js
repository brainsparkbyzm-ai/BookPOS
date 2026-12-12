import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ACCOUNTS, createJournal, validateJournal, journalForSale,
  journalForPurchase, journalForReturn, journalForExpense,
  trialBalance, financialStatements, journalForLedger, settleSaleAfterReturn
} from '../src/modules/accounting.js';

const sale = {
  id: 'S-1', invoice: 'INV-1', date: '2026-12-07', subtotal: 100,
  discount: 10, tax: 7.2, total: 97.2, cost: 60,
  amountPaid: 97.2, balanceDue: 0, paymentMethod: 'Cash'
};

test('sales post balanced revenue, tax, discount, cash and cost-of-goods journals', () => {
  const entry = journalForSale(sale);
  assert.equal(validateJournal(entry), true);
  assert.equal(entry.debitTotal, 167.2);
  assert.equal(entry.creditTotal, 167.2);
  assert.ok(entry.lines.some(line => line.accountId === '4000' && line.credit === 100));
  assert.ok(entry.lines.some(line => line.accountId === '5000' && line.debit === 60));
});

test('credit purchases post inventory against cash and supplier payable', () => {
  const entry = journalForPurchase({ id: 'P-1', date: '2026-12-07', qty: 2, unitCost: 20, total: 40, amountPaid: 10, balanceDue: 30, paymentMethod: 'Cash' });
  assert.equal(entry.debitTotal, 40);
  assert.equal(entry.creditTotal, 40);
  assert.ok(entry.lines.some(line => line.accountId === '2000' && line.credit === 30));
});

test('returns reverse sales/tax and restore inventory/COGS with a balanced entry', () => {
  const entry = journalForReturn({ id: 'R-1', date: '2026-12-07', subtotal: 50, tax: 4, total: 54, cost: 30 }, { paymentStatus: 'paid', paymentMethod: 'Cash' });
  assert.equal(entry.debitTotal, 84);
  assert.equal(entry.creditTotal, 84);
  assert.ok(entry.lines.some(line => line.accountId === '4020' && line.debit === 50));
});

test('expenses post operating expense against the selected cash account', () => {
  const entry = journalForExpense({ id: 'E-1', date: '2026-12-07', category: 'Rent', amount: 25, paymentMethod: 'Bank transfer' });
  assert.equal(entry.debitTotal, 25);
  assert.equal(entry.creditTotal, 25);
  assert.ok(entry.lines.some(line => line.accountId === '1020' && line.credit === 25));
});

test('trial balance totals debit and credit equally and statements balance', () => {
  const journals = [
    journalForSale(sale),
    journalForPurchase({ id: 'P-2', date: '2026-12-07', qty: 2, unitCost: 20, total: 40, amountPaid: 10, balanceDue: 30, paymentMethod: 'Cash' }),
    journalForExpense({ id: 'E-2', date: '2026-12-07', category: 'Rent', amount: 5, paymentMethod: 'Cash' })
  ];
  const tb = trialBalance(journals, DEFAULT_ACCOUNTS);
  assert.equal(tb.reduce((sum, row) => sum + row.debit, 0), tb.reduce((sum, row) => sum + row.credit, 0));
  const statements = financialStatements(journals, DEFAULT_ACCOUNTS);
  assert.equal(statements.incomeStatement.netIncome, 25);
  assert.ok(Math.abs(statements.balanceSheet.difference) < 0.001);
});

test('manual journals reject missing accounts at report calculation', () => {
  const manual = createJournal({ id: 'M-1', date: '2026-12-07', memo: 'Bad mapping', lines: [{ accountId: '9999', debit: 10 }, { accountId: '1000', credit: 10 }] });
  assert.throws(() => trialBalance([manual], DEFAULT_ACCOUNTS), /missing account 9999/);
});

test('journals reject out-of-balance entries', () => {
  assert.throws(() => createJournal({ id: 'BAD', date: '2026-12-07', lines: [{ accountId: '1000', debit: 10 }, { accountId: '4000', credit: 9 }] }), /not balanced/);
});

test('opening customer receivables post against opening equity, not current sales', async () => {
  const entry = journalForLedger({ id: 'L-OPEN-C', date: '2026-12-07', type: 'customer-charge', entityType: 'customer', entityId: 'C1', amount: 125, note: 'Opening balance carried forward' });
  assert.ok(entry.lines.some(line => line.accountId === '1100' && line.debit === 125));
  assert.ok(entry.lines.some(line => line.accountId === '3090' && line.credit === 125));
  assert.ok(!entry.lines.some(line => line.accountId === '4000'));
});

test('opening supplier payables post against opening equity, not new inventory', async () => {
  const entry = journalForLedger({ id: 'L-OPEN-S', date: '2026-12-07', type: 'supplier-bill', entityType: 'supplier', entityId: 'S1', amount: 80, note: 'Opening payable balance carried forward' });
  assert.ok(entry.lines.some(line => line.accountId === '3090' && line.debit === 80));
  assert.ok(entry.lines.some(line => line.accountId === '2000' && line.credit === 80));
  assert.ok(!entry.lines.some(line => line.accountId === '1200'));
});

test('legacy sale without subtotal derives it from total, discount and tax', () => {
  const entry = journalForSale({ id: 'LEGACY-SALE', date: '2026-12-07', total: 97.2, discount: 10, tax: 7.2, cost: 60, paymentStatus: 'credit', amountPaid: 0, balanceDue: 97.2 });
  assert.ok(entry.lines.some(line => line.accountId === '4000' && line.credit === 100));
  assert.ok(entry.lines.some(line => line.accountId === '1100' && line.debit === 97.2));
});


test('returns reconcile invoice amount paid and due for credit and part-paid sales', () => {
  const credit = settleSaleAfterReturn({ id: 'SC', total: 100, paymentStatus: 'credit', amountPaid: 0, balanceDue: 100, returnedAmount: 0 }, 30);
  assert.deepEqual(credit, { amountPaid: 0, balanceDue: 70, paymentStatus: 'credit', returnSettlementVersion: 1, remainingTotal: 70 });

  const partial = settleSaleAfterReturn({ id: 'SP', total: 100, paymentStatus: 'partial', amountPaid: 40, balanceDue: 60, returnedAmount: 0 }, 50);
  assert.equal(partial.amountPaid, 40);
  assert.equal(partial.balanceDue, 10);
  assert.equal(partial.paymentStatus, 'partial');

  const overDue = settleSaleAfterReturn({ id: 'SO', total: 100, paymentStatus: 'partial', amountPaid: 40, balanceDue: 60, returnedAmount: 0 }, 70);
  assert.equal(overDue.amountPaid, 30);
  assert.equal(overDue.balanceDue, 0);
  assert.equal(overDue.paymentStatus, 'paid');
  assert.equal(overDue.remainingTotal, 30);
});

test('first return after upgrade reconciles legacy returns once and later returns incrementally', () => {
  const legacy = settleSaleAfterReturn({ id: 'LEGACY', total: 100, paymentStatus: 'partial', amountPaid: 40, balanceDue: 60, returnedAmount: 20 }, 10);
  assert.equal(legacy.amountPaid, 40);
  assert.equal(legacy.balanceDue, 30);
  assert.equal(legacy.returnSettlementVersion, 1);

  const second = settleSaleAfterReturn({ id: 'LEGACY', total: 100, paymentStatus: legacy.paymentStatus, amountPaid: legacy.amountPaid, balanceDue: legacy.balanceDue, returnedAmount: 30, returnSettlementVersion: 1 }, 10);
  assert.equal(second.amountPaid, 40);
  assert.equal(second.balanceDue, 20);
  assert.equal(second.remainingTotal, 60);
});

test('return settlement rejects a refund above remaining invoice value', () => {
  assert.throws(() => settleSaleAfterReturn({ id: 'S', total: 100, returnedAmount: 90, balanceDue: 10 }, 11), /exceeds the remaining invoice value/);
});


test('supplier credit note excess is reclassified to supplier receivable and refund clears it', async () => {
  const { journalForLedger } = await import('../src/modules/accounting.js');
  const credit = journalForLedger({id:'L-CN',date:'2026-12-08',type:'supplier-debit-note',amount:125,supplierPayableBefore:100});
  assert.deepEqual(credit.lines.map(row=>[row.accountId,row.debit,row.credit]), [['2000',100,0],['1150',25,0],['6100',0,125]]);
  const refund = journalForLedger({id:'L-REF',date:'2026-12-08',type:'supplier-refund-received',amount:25,paymentMethod:'Cash'});
  assert.deepEqual(refund.lines.map(row=>[row.accountId,row.debit,row.credit]), [['1000',25,0],['1150',0,25]]);
});
