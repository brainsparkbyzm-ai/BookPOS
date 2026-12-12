import { ledgerBalance } from './ledger.js';

function amount(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}
function latestDate(values) {
  return values.map(row => String(row.date || row.updatedAt || row.createdAt || '')).filter(Boolean).sort().at(-1) || '';
}

/** Summarise a customer without losing invoice, payment or return history. */
export function summarizeCustomerAccount(customer, sales = [], returns = [], ledger = []) {
  const linkedSales = (Array.isArray(sales) ? sales : []).filter(row => row.customerId === customer?.id);
  const saleIds = new Set(linkedSales.map(row => row.id));
  const linkedReturns = (Array.isArray(returns) ? returns : []).filter(row => saleIds.has(row.saleId));
  const entries = (Array.isArray(ledger) ? ledger : []).filter(row => row.entityType === 'customer' && row.entityId === customer?.id);
  const netSales = amount(linkedSales.reduce((total, row) => total + amount(row.total), 0) - linkedReturns.reduce((total, row) => total + amount(row.total), 0));
  const checkoutReceipts = linkedSales.reduce((total, row) => total + amount(row.amountPaid ?? ((row.paymentStatus || 'paid') === 'credit' ? 0 : row.total)), 0);
  const cashRefunds = linkedReturns.filter(row => !row.paymentStatusBeforeReturn || row.paymentStatusBeforeReturn === 'paid').reduce((total, row) => total + amount(row.total), 0);
  const manualReceipts = entries.filter(row => row.type === 'customer-payment' && row.sourceType !== 'sale').reduce((total, row) => total + amount(row.amount), 0);
  const balanceDue = amount(ledgerBalance(entries, 'customer', customer?.id));
  const independentEntries = entries.filter(row => !(row.automatic && ['sale', 'return'].includes(row.sourceType)));
  const activity = [...linkedSales, ...linkedReturns, ...entries];
  return {
    netSales,
    grossSales: amount(linkedSales.reduce((total, row) => total + amount(row.total), 0)),
    returns: amount(linkedReturns.reduce((total, row) => total + amount(row.total), 0)),
    amountReceived: amount(checkoutReceipts + manualReceipts - cashRefunds),
    balanceDue,
    transactionCount: linkedSales.length + linkedReturns.length + independentEntries.length,
    invoiceCount: linkedSales.length,
    paymentCount: entries.filter(row => row.type === 'customer-payment').length,
    lastActivity: latestDate(activity),
    linkedTransactions: linkedSales.length > 0 || linkedReturns.length > 0 || entries.length > 0
  };
}

/** Summarise supplier purchases, payments, returns and current amount payable. */
export function summarizeSupplierAccount(supplier, purchases = [], ledger = []) {
  const linkedPurchases = (Array.isArray(purchases) ? purchases : []).filter(row => row.supplierId === supplier?.id);
  const purchaseIds = new Set(linkedPurchases.map(row => row.id));
  const entries = (Array.isArray(ledger) ? ledger : []).filter(row => row.entityType === 'supplier' && row.entityId === supplier?.id);
  const bills = amount(linkedPurchases.reduce((total, row) => total + amount(row.total ?? (Number(row.qty) * Number(row.unitCost))), 0));
  const purchaseReceipts = linkedPurchases.reduce((total, row) => total + amount(row.amountPaid ?? ((row.paymentStatus || 'paid') === 'credit' ? 0 : (row.total ?? Number(row.qty) * Number(row.unitCost)))), 0);
  const manualPayments = entries.filter(row => row.type === 'supplier-payment' && row.sourceType !== 'purchase').reduce((total, row) => total + amount(row.amount), 0);
  const returns = amount(entries.filter(row => row.type === 'supplier-debit-note').reduce((total, row) => total + amount(row.amount), 0));
  const refundsReceived = amount(entries.filter(row => row.type === 'supplier-refund-received').reduce((total, row) => total + amount(row.amount), 0));
  const independentEntries = entries.filter(row => !(row.automatic && row.sourceType === 'purchase'));
  const balanceDue = amount(ledgerBalance(entries, 'supplier', supplier?.id));
  const activity = [...linkedPurchases, ...entries];
  return {
    netPurchases: amount(bills - returns),
    grossPurchases: bills,
    returns,
    refundsReceived,
    amountReceived: amount(purchaseReceipts + manualPayments),
    balanceDue,
    payable: Math.max(0, balanceDue),
    receivable: Math.max(0, -balanceDue),
    transactionCount: linkedPurchases.length + independentEntries.length,
    invoiceCount: linkedPurchases.length,
    paymentCount: entries.filter(row => row.type === 'supplier-payment').length,
    lastActivity: latestDate(activity),
    linkedTransactions: linkedPurchases.length > 0 || purchaseIds.size > 0 || entries.length > 0
  };
}

/** Keep the customer activity timeline from showing the same credit return twice. */
export function getUnledgeredCustomerReturns(ledgerRows = [], returns = []) {
  const postedReturnIds = new Set((Array.isArray(ledgerRows) ? ledgerRows : [])
    .filter(row => row.type === 'customer-credit-note' && row.sourceType === 'return' && row.sourceId)
    .map(row => row.sourceId));
  return (Array.isArray(returns) ? returns : []).filter(row => !postedReturnIds.has(row.id));
}
