const TYPES = new Set(['customer-charge', 'customer-payment', 'customer-credit-note', 'supplier-bill', 'supplier-payment', 'supplier-debit-note', 'supplier-refund-received']);

export function toMinorUnits(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw new Error('Ledger amount must be a valid number');
  const minor = Math.round(amount * 100);
  if (!Number.isSafeInteger(minor) || Math.abs(amount - minor / 100) > 1e-8) {
    throw new Error('Ledger amount must use no more than two decimal places');
  }
  return minor;
}

export function calculateSettlement(total, paymentStatus, amountPaid) {
  const totalMinor = toMinorUnits(total);
  if (totalMinor < 0) throw new Error('Transaction total cannot be negative');
  if (!['paid', 'credit', 'partial'].includes(paymentStatus)) throw new Error('Payment status must be paid, credit or partial');
  const paidMinor = paymentStatus === 'paid'
    ? (amountPaid === undefined || amountPaid === null || amountPaid === '' ? totalMinor : toMinorUnits(amountPaid))
    : toMinorUnits(amountPaid || 0);
  if (paidMinor < 0 || paidMinor > totalMinor) throw new Error('Amount paid must be between zero and the transaction total');
  if (paymentStatus === 'paid' && paidMinor !== totalMinor) throw new Error('A paid transaction must be paid in full');
  if (paymentStatus === 'credit' && paidMinor !== 0) throw new Error('A credit transaction cannot include a payment');
  if (paymentStatus === 'partial' && (paidMinor <= 0 || paidMinor >= totalMinor)) throw new Error('A part-payment must be greater than zero and less than the transaction total');
  return { paymentStatus, amountPaid: paidMinor / 100, balanceDue: (totalMinor - paidMinor) / 100 };
}

export function validatePaymentAgainstBalance(entry, balance) {
  const isCustomerPayment = entry?.type === 'customer-payment' && entry?.entityType === 'customer';
  const isSupplierPayment = entry?.type === 'supplier-payment' && entry?.entityType === 'supplier';
  const isSupplierRefund = entry?.type === 'supplier-refund-received' && entry?.entityType === 'supplier';
  if (!isCustomerPayment && !isSupplierPayment && !isSupplierRefund) return true;
  const available = isSupplierRefund ? Math.max(0, -Number(balance || 0)) : Math.max(0, Number(balance || 0));
  const dueMinor = toMinorUnits(available);
  const paymentMinor = toMinorUnits(entry.amount);
  if (paymentMinor > dueMinor) throw new Error(isSupplierRefund ? `Refund exceeds the amount receivable from this supplier (${(dueMinor / 100).toFixed(2)}).` : `Payment exceeds the outstanding balance (${(dueMinor / 100).toFixed(2)}).`);
  return true;
}

export function validateLedgerEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.id || !['customer', 'supplier'].includes(entry.entityType) || !entry.entityId) {
    throw new Error('Ledger entry needs an ID and a valid customer or supplier');
  }
  if (!TYPES.has(entry.type)) throw new Error('Ledger entry type is invalid');
  const expectedEntity = entry.type.startsWith('customer-') ? 'customer' : 'supplier';
  if (entry.entityType !== expectedEntity) throw new Error('Ledger entry type does not match its account');
  if (toMinorUnits(entry.amount) <= 0) throw new Error('Ledger amount must be greater than zero');
  const dateText = String(entry.date || '');
  const dateParts = dateText.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dateValue = dateParts ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3])) : null;
  if (!dateParts || dateValue.getFullYear() !== Number(dateParts[1]) || dateValue.getMonth() !== Number(dateParts[2]) - 1 || dateValue.getDate() !== Number(dateParts[3])) {
    throw new Error('Ledger date must be a valid YYYY-MM-DD date');
  }
  return true;
}

// Positive customer balance = amount owed to the shop.
// Positive supplier balance = amount the shop owes the supplier.
export function ledgerBalance(entries, entityType, entityId) {
  const minor = (Array.isArray(entries) ? entries : []).reduce((balance, entry) => {
    if (entry.entityType !== entityType || entry.entityId !== entityId) return balance;
    let amount;
    try { amount = toMinorUnits(entry.amount); } catch { return balance; }
    if (entityType === 'customer') return balance + (entry.type === 'customer-charge' ? amount : -amount);
    if (entry.type === 'supplier-bill' || entry.type === 'supplier-refund-received') return balance + amount;
    return balance - amount;
  }, 0);
  return minor / 100;
}

export function ledgerTotals(entries) {
  const rows = Array.isArray(entries) ? entries : [];
  const balances = new Map();
  for (const entry of rows) {
    if (!['customer', 'supplier'].includes(entry.entityType)) continue;
    let amount;
    try { amount = toMinorUnits(entry.amount); } catch { continue; }
    const key = `${entry.entityType}:${entry.entityId || '__legacy__'}`;
    const current = balances.get(key) || 0;
    let delta = 0;
    if (entry.entityType === 'customer') delta = entry.type === 'customer-charge' ? amount : -amount;
    else if (entry.type === 'supplier-bill' || entry.type === 'supplier-refund-received') delta = amount;
    else delta = -amount;
    balances.set(key, current + delta);
  }
  let customerDue = 0, supplierDue = 0, supplierReceivable = 0;
  for (const [key, balance] of balances) {
    if (key.startsWith('customer:')) customerDue += Math.max(0, balance);
    else {
      supplierDue += Math.max(0, balance);
      supplierReceivable += Math.max(0, -balance);
    }
  }
  return { customerDue: customerDue / 100, supplierDue: supplierDue / 100, supplierReceivable: supplierReceivable / 100 };
}
