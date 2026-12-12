import { toMinorUnits } from './ledger.js';

export const DEFAULT_ACCOUNTS = [
  { id: '1000', name: 'Cash on Hand', type: 'asset', normal: 'debit' },
  { id: '1010', name: 'Card Clearing', type: 'asset', normal: 'debit' },
  { id: '1020', name: 'Bank Account', type: 'asset', normal: 'debit' },
  { id: '1100', name: 'Accounts Receivable', type: 'asset', normal: 'debit' },
  { id: '1150', name: 'Supplier Receivable', type: 'asset', normal: 'debit' },
  { id: '1200', name: 'Inventory', type: 'asset', normal: 'debit' },
  { id: '2000', name: 'Accounts Payable', type: 'liability', normal: 'credit' },
  { id: '2100', name: 'Sales Tax Payable', type: 'liability', normal: 'credit' },
  { id: '3000', name: 'Owner Capital', type: 'equity', normal: 'credit' },
  { id: '3090', name: 'Opening Balance Equity', type: 'equity', normal: 'credit' },
  { id: '4000', name: 'Sales Revenue', type: 'income', normal: 'credit' },
  { id: '4010', name: 'Sales Discounts', type: 'contra-income', normal: 'debit' },
  { id: '4020', name: 'Sales Returns', type: 'contra-income', normal: 'debit' },
  { id: '5000', name: 'Cost of Goods Sold', type: 'expense', normal: 'debit' },
  { id: '6000', name: 'Operating Expenses', type: 'expense', normal: 'debit' },
  { id: '6100', name: 'Purchase Returns', type: 'contra-asset', normal: 'credit' }
];

export function cashAccountForMethod(method = 'Cash') {
  const value = String(method).toLowerCase();
  if (value.includes('card')) return '1010';
  if (value.includes('bank') || value.includes('transfer')) return '1020';
  return '1000';
}

export function createJournal({ id, date, memo, sourceType, sourceId, lines }) {
  if (!id || !date || !Array.isArray(lines) || lines.length < 2) throw new Error('Journal needs an ID, date and at least two lines');
  const normalized = lines.map(line => {
    const debit = Number(line.debit || 0), credit = Number(line.credit || 0);
    if (!line.accountId || !Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0 || (debit > 0 && credit > 0)) {
      throw new Error('Journal lines need a valid account and either a debit or credit');
    }
    return { accountId: String(line.accountId), debit: toMinorUnits(debit) / 100, credit: toMinorUnits(credit) / 100, note: line.note || '' };
  }).filter(line => line.debit > 0 || line.credit > 0);
  const debitMinor = normalized.reduce((sum, line) => sum + toMinorUnits(line.debit), 0);
  const creditMinor = normalized.reduce((sum, line) => sum + toMinorUnits(line.credit), 0);
  if (!normalized.length || debitMinor !== creditMinor || debitMinor <= 0) throw new Error('Journal is not balanced');
  return { id: String(id), date: String(date), memo: String(memo || ''), sourceType: sourceType || 'manual', sourceId: sourceId || id, lines: normalized, debitTotal: debitMinor / 100, creditTotal: creditMinor / 100, posted: true, createdAt: new Date().toISOString() };
}

export function validateJournal(entry) {
  if (!entry || !entry.id || !Array.isArray(entry.lines) || entry.lines.length < 2) throw new Error('Invalid journal entry');
  let debit = 0, credit = 0;
  for (const line of entry.lines) {
    if (!line.accountId) throw new Error('Journal line is missing an account');
    const d = toMinorUnits(line.debit || 0), c = toMinorUnits(line.credit || 0);
    if (d < 0 || c < 0 || (d > 0 && c > 0)) throw new Error('Journal line contains invalid debit/credit values');
    debit += d; credit += c;
  }
  if (debit <= 0 || debit !== credit) throw new Error('Journal entry must have equal debit and credit totals');
  return true;
}

export function journalForSale(sale) {
  const inclusive = sale.taxInclusive === true;
  const discount = Number(inclusive ? (sale.netDiscount ?? 0) : (sale.discount || 0)), tax = Number(sale.tax || 0), cost = Number(sale.cost || 0);
  const subtotal = Number(inclusive ? (sale.netSubtotal ?? (Number(sale.subtotal || 0) - tax)) : (sale.subtotal ?? (Number(sale.total || 0) + discount - tax)));
  const paid = Number(sale.amountPaid ?? sale.total), due = Number(sale.balanceDue || 0);
  const lines = [
    { accountId: cashAccountForMethod(sale.paymentMethod), debit: paid },
    { accountId: '1100', debit: due },
    { accountId: '4010', debit: discount },
    { accountId: '4000', credit: subtotal },
    { accountId: '2100', credit: tax },
    { accountId: '5000', debit: cost },
    { accountId: '1200', credit: cost }
  ];
  return createJournal({ id: `JE-SALE-${sale.id}`, date: sale.date, memo: `Sale ${sale.invoice || sale.id}`, sourceType: 'sale', sourceId: sale.id, lines });
}

export function journalForPurchase(purchase) {
  const total = Number(purchase.total ?? Number(purchase.qty || 0) * Number(purchase.unitCost || 0));
  const paid = Number(purchase.amountPaid ?? total), due = Number(purchase.balanceDue || 0);
  return createJournal({ id: `JE-PURCHASE-${purchase.id}`, date: purchase.date, memo: `Stock purchase ${purchase.id}`, sourceType: 'purchase', sourceId: purchase.id, lines: [
    { accountId: '1200', debit: total },
    { accountId: cashAccountForMethod(purchase.paymentMethod), credit: paid },
    { accountId: '2000', credit: due }
  ] });
}

export function settleSaleAfterReturn(sale, refundAmount) {
  if (!sale || !sale.id) throw new Error('A valid sale is required to settle a return');
  const totalMinor = toMinorUnits(sale.total);
  const previouslyReturnedMinor = toMinorUnits(sale.returnedAmount || 0);
  const refundMinor = toMinorUnits(refundAmount);
  if (refundMinor < 0 || previouslyReturnedMinor + refundMinor > totalMinor) {
    throw new Error('Refund amount exceeds the remaining invoice value');
  }
  const originalStatus = ['paid', 'partial', 'credit'].includes(sale.paymentStatus) ? sale.paymentStatus : 'paid';
  const storedDue = sale.balanceDue === undefined || sale.balanceDue === null
    ? (originalStatus === 'credit' ? totalMinor : originalStatus === 'partial' ? Math.max(0, totalMinor - toMinorUnits(sale.amountPaid || 0)) : 0)
    : toMinorUnits(sale.balanceDue);
  // Older releases did not reduce invoice balances after returns. Reconcile those
  // historic returns once, then mark the sale so subsequent returns are incremental.
  const dueBefore = sale.returnSettlementVersion === 1
    ? storedDue
    : Math.max(0, storedDue - previouslyReturnedMinor);
  const remainingTotal = totalMinor - previouslyReturnedMinor - refundMinor;
  const balanceDue = Math.min(remainingTotal, Math.max(0, dueBefore - refundMinor));
  const amountPaid = remainingTotal - balanceDue;
  const paymentStatus = balanceDue === 0 ? 'paid' : amountPaid > 0 ? 'partial' : 'credit';
  return {
    amountPaid: amountPaid / 100,
    balanceDue: balanceDue / 100,
    paymentStatus,
    returnSettlementVersion: 1,
    remainingTotal: remainingTotal / 100
  };
}

export function journalForReturn(refund, sale = null) {
  const subtotal = Number(refund.subtotal ?? Number(refund.total || 0) - Number(refund.tax || 0));
  const tax = Number(refund.tax || 0), total = Number(refund.total ?? subtotal + tax), cost = Number(refund.cost || 0);
  const creditReceivable = Boolean(sale?.customerId && ['credit', 'partial'].includes(sale.paymentStatus));
  return createJournal({ id: `JE-RETURN-${refund.id}`, date: refund.date, memo: `Return ${refund.invoice || refund.saleId || refund.id}`, sourceType: 'return', sourceId: refund.id, lines: [
    { accountId: '4020', debit: subtotal },
    { accountId: '2100', debit: tax },
    { accountId: creditReceivable ? '1100' : cashAccountForMethod(refund.paymentMethod || sale?.paymentMethod), credit: total },
    { accountId: '1200', debit: cost },
    { accountId: '5000', credit: cost }
  ] });
}

export function journalForExpense(expense) {
  return createJournal({ id: `JE-EXPENSE-${expense.id}`, date: expense.date, memo: `${expense.category || 'Expense'}${expense.note ? ` · ${expense.note}` : ''}`, sourceType: 'expense', sourceId: expense.id, lines: [
    { accountId: '6000', debit: Number(expense.amount) },
    { accountId: cashAccountForMethod(expense.paymentMethod), credit: Number(expense.amount) }
  ] });
}

export function journalForLedger(entry) {
  const amount = Number(entry.amount);
  const isOpeningBalance = /opening\s+(?:balance|due|payable|receivable)/i.test(String(entry.note || ''));
  if (entry.type === 'supplier-debit-note') {
    const amountMinor = toMinorUnits(amount);
    const payableBeforeMinor = Math.max(0, toMinorUnits(Math.max(0, Number(entry.supplierPayableBefore) || 0)));
    const appliedToPayable = Math.min(amountMinor, payableBeforeMinor) / 100;
    const supplierReceivable = (amountMinor - toMinorUnits(appliedToPayable)) / 100;
    const lines = [];
    if (appliedToPayable > 0) lines.push({ accountId: '2000', debit: appliedToPayable });
    if (supplierReceivable > 0) lines.push({ accountId: '1150', debit: supplierReceivable });
    lines.push({ accountId: '6100', credit: amount });
    return createJournal({ id: `JE-LEDGER-${entry.id}`, date: entry.date, memo: entry.note || 'Supplier return / credit note', sourceType: 'ledger', sourceId: entry.id, lines });
  }

  const map = {
    // Older/opening receivables and payables belong against opening equity, not current-period sales or inventory.
    'customer-charge': [{ accountId: '1100', debit: amount }, { accountId: isOpeningBalance ? '3090' : '4000', credit: amount }],
    'customer-payment': [{ accountId: cashAccountForMethod(entry.paymentMethod), debit: amount }, { accountId: '1100', credit: amount }],
    'customer-credit-note': [{ accountId: '4020', debit: amount }, { accountId: '1100', credit: amount }],
    'supplier-bill': [{ accountId: isOpeningBalance ? '3090' : '1200', debit: amount }, { accountId: '2000', credit: amount }],
    'supplier-payment': [{ accountId: '2000', debit: amount }, { accountId: cashAccountForMethod(entry.paymentMethod), credit: amount }],
    'supplier-refund-received': [{ accountId: cashAccountForMethod(entry.paymentMethod), debit: amount }, { accountId: '1150', credit: amount }]
  };
  const lines = map[entry.type];
  if (!lines) throw new Error(`No accounting mapping exists for ledger entry type ${entry.type}`);
  return createJournal({ id: `JE-LEDGER-${entry.id}`, date: entry.date, memo: entry.note || `Ledger ${entry.type}`, sourceType: 'ledger', sourceId: entry.id, lines });
}

export function trialBalance(journals, accounts) {
  const totals = new Map((accounts || []).map(account => [String(account.id), { accountId: String(account.id), name: account.name, type: account.type, debit: 0, credit: 0 }]));
  for (const journal of journals || []) {
    validateJournal(journal);
    for (const line of journal.lines) {
      const row = totals.get(String(line.accountId));
      if (!row) throw new Error(`Journal references missing account ${line.accountId}`);
      row.debit += toMinorUnits(line.debit || 0);
      row.credit += toMinorUnits(line.credit || 0);
    }
  }
  return [...totals.values()].map(row => ({ ...row, debit: row.debit / 100, credit: row.credit / 100, balance: (row.debit - row.credit) / 100 })).filter(row => row.debit || row.credit);
}

export function financialStatements(journals, accounts) {
  const tb = trialBalance(journals, accounts);
  const byType = type => tb.filter(row => row.type === type).reduce((sum, row) => sum + (row.credit - row.debit), 0);
  const revenue = byType('income');
  const contraIncome = tb.filter(row => row.type === 'contra-income').reduce((sum, row) => sum + row.debit - row.credit, 0);
  const cogs = tb.filter(row => row.accountId === '5000').reduce((sum, row) => sum + row.debit - row.credit, 0);
  const expenses = tb.filter(row => row.type === 'expense' && row.accountId !== '5000').reduce((sum, row) => sum + row.debit - row.credit, 0);
  const netIncome = revenue - contraIncome - cogs - expenses;
  const assets = tb.filter(row => row.type === 'asset' || row.type === 'contra-asset').reduce((sum, row) => sum + row.debit - row.credit, 0);
  const liabilities = tb.filter(row => row.type === 'liability').reduce((sum, row) => sum + row.credit - row.debit, 0);
  const equity = tb.filter(row => row.type === 'equity').reduce((sum, row) => sum + row.credit - row.debit, 0) + netIncome;
  return { trialBalance: tb, incomeStatement: { revenue, contraIncome, cogs, expenses, netIncome }, balanceSheet: { assets, liabilities, equity, difference: assets - liabilities - equity } };
}
