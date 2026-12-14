import { calculateRefund, hasUnreturnedItems } from './utils.js';
import { validateLedgerEntry, ledgerBalance, toMinorUnits, calculateSettlement, validatePaymentAgainstBalance } from './ledger.js';
import { DEFAULT_ACCOUNTS, journalForSale, journalForPurchase, journalForReturn, journalForExpense, journalForLedger, validateJournal, createJournal, settleSaleAfterReturn } from './accounting.js';
const DB_NAME = 'bookpos_database';
const DB_VERSION = 4;
export const STORES = ['books', 'sales', 'expenses', 'purchases', 'customers', 'suppliers', 'settings', 'audit', 'returns', 'ledger', 'accounts', 'journalEntries', 'users', 'syncMeta'];
let connection;

export function openDB() {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of STORES) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
    req.onerror = () => { connection = null; reject(req.error || new Error('Could not open local database')); };
    req.onblocked = () => { connection = null; reject(new Error('Database upgrade is blocked. Close other BookPOS tabs and try again.')); };
  });
  return connection;
}

export async function all(store) {
  if (!STORES.includes(store)) throw new Error(`Unknown database store: ${store}`);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error || new Error(`Could not read ${store}`));
  });
}

export async function get(store, id) {
  if (!STORES.includes(store)) throw new Error(`Unknown database store: ${store}`);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(store).objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error(`Could not read ${store} record`));
  });
}

export async function put(store, value) {
  if (!STORES.includes(store)) throw new Error(`Unknown database store: ${store}`);
  if (!value || (typeof value.id !== 'string' && typeof value.id !== 'number')) throw new Error('Record must have an ID');
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(value);
    tx.oncomplete = () => resolve(value);
    tx.onerror = () => reject(tx.error || new Error(`Could not save ${store} record`));
    tx.onabort = () => reject(tx.error || new Error(`Saving ${store} record was cancelled`));
  });
}

export async function remove(store, id) {
  if (!STORES.includes(store)) throw new Error(`Unknown database store: ${store}`);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`Could not delete ${store} record`));
    tx.onabort = () => reject(tx.error || new Error(`Deleting ${store} record was cancelled`));
  });
}

// Owner-access recovery deliberately clears only local user accounts. All operational
// stores remain untouched, and an audit entry is committed in the same transaction.
export async function resetLocalUserAccountsForRecovery(auditRecord) {
  if (!auditRecord || typeof auditRecord.id !== 'string' || !auditRecord.id ||
      typeof auditRecord.date !== 'string' || typeof auditRecord.action !== 'string') {
    throw new Error('A valid access-recovery audit record is required');
  }
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['users', 'audit'], 'readwrite');
    tx.objectStore('users').clear();
    tx.objectStore('audit').add(auditRecord);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Local account recovery failed'));
    tx.onabort = () => reject(tx.error || new Error('Local account recovery was cancelled'));
  });
}

export async function bulkPut(store, values) {
  if (!STORES.includes(store) || !Array.isArray(values)) throw new Error('Invalid bulk save request');
  if (values.some(value => !value || (typeof value.id !== 'string' && typeof value.id !== 'number'))) {
    throw new Error('Every record must have an ID');
  }
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const value of values) os.put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`Could not save ${store} records`));
    tx.onabort = () => reject(tx.error || new Error(`Bulk save to ${store} was cancelled`));
  });
}

export async function exportAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const data = {};
    const tx = db.transaction(STORES, 'readonly');
    for (const store of STORES) {
      const request = tx.objectStore(store).getAll();
      request.onsuccess = () => { data[store] = request.result || []; };
      request.onerror = () => reject(request.error || new Error(`Could not back up ${store}`));
    }
    tx.oncomplete = () => resolve({ app: 'BookPOS', schema: 4, exportedAt: new Date().toISOString(), data });
    tx.onerror = () => reject(tx.error || new Error('Consistent backup could not be created'));
    tx.onabort = () => reject(tx.error || new Error('Backup was cancelled'));
  });
}

export async function clearAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const store of STORES) tx.objectStore(store).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Local data could not be erased'));
    tx.onabort = () => reject(tx.error || new Error('Data erase was cancelled'));
  });
}

export function validateBackup(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
      (payload.app !== undefined && payload.app !== 'BookPOS') ||
      ![1, 2, 3, 4].includes(payload.schema) ||
      !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) {
    throw new Error('Invalid BookPOS backup file');
  }
  for (const [store, rows] of Object.entries(payload.data)) {
    if (!STORES.includes(store)) throw new Error(`Backup contains an unknown store: ${store}`);
    if (!Array.isArray(rows)) throw new Error(`Invalid records in ${store}`);
    if (rows.some(row => !row || typeof row !== 'object' || Array.isArray(row) ||
      (typeof row.id !== 'string' && typeof row.id !== 'number'))) {
      throw new Error(`Invalid records in ${store}: every record needs an ID`);
    }
    const ids = new Set();
    for (const row of rows) {
      const key = `${typeof row.id}:${String(row.id)}`;
      if (ids.has(key)) throw new Error(`Backup contains duplicate IDs in ${store}`);
      ids.add(key);
    }
  }
  return true;
}

export async function importAll(payload) {
  validateBackup(payload);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    for (const store of STORES) {
      const os = tx.objectStore(store);
      os.clear();
      for (const row of (payload.data[store] || [])) os.put(row);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Backup restore failed'));
    tx.onabort = () => reject(tx.error || new Error('Backup restore was cancelled'));
  });
}

export function validateSaleRecord(sale) {
  if (!sale || !sale.id || !Array.isArray(sale.items) || sale.items.length === 0) {
    throw new Error('Sale must contain an ID and at least one item');
  }
  const quantities = new Map();
  let lineSubtotal = 0, lineCost = 0;
  for (const line of sale.items) {
    const qty = Number(line.qty), price = Number(line.price), cost = Number(line.cost || 0);
    if (!line.bookId || !Number.isSafeInteger(qty) || qty <= 0 || quantities.has(line.bookId)) throw new Error('Sale contains an invalid or duplicated product line');
    if (!Number.isFinite(price) || price < 0 || !Number.isFinite(cost) || cost < 0) throw new Error('Sale contains an invalid price or cost');
    quantities.set(line.bookId, qty);
    lineSubtotal += price * qty;
    lineCost += cost * qty;
  }
  for (const field of ['subtotal', 'discount', 'tax', 'total', 'cost']) {
    if (!Number.isFinite(Number(sale[field])) || Number(sale[field]) < 0) throw new Error(`Sale contains an invalid ${field}`);
  }
  const closeMoney = (a, b) => Math.abs(Math.round(a * 100) - Math.round(b * 100)) <= 1;
  if (!closeMoney(Number(sale.subtotal), lineSubtotal)) throw new Error('Sale subtotal does not match its product lines');
  if (Number(sale.discount) > Number(sale.subtotal)) throw new Error('Sale discount cannot exceed subtotal');
  if (sale.taxInclusive === true) {
  if (!closeMoney(Number(sale.total), Number(sale.subtotal) - Number(sale.discount))) throw new Error('Tax-inclusive sale total mismatch');
  if (!closeMoney(Number(sale.total), Number(sale.netSubtotal) - Number(sale.netDiscount) + Number(sale.tax))) throw new Error('Tax-inclusive sale accounting mismatch');
} else if (!closeMoney(Number(sale.total), Number(sale.subtotal) - Number(sale.discount) + Number(sale.tax))) throw new Error('Sale total does not match subtotal, discount and tax');
  if (!closeMoney(Number(sale.cost), lineCost)) throw new Error('Sale cost does not match its product lines');

  // Newer sale records keep invoice payment, physical cash tender and change
  // separate. Validate these fields when present while allowing older backups
  // that predate the settlement fields to remain restorable.
  const hasSettlementFields = ['amountPaid', 'amountTendered', 'changeDue', 'balanceDue']
    .some(field => sale[field] !== undefined);
  if (hasSettlementFields) {
    const total = Number(sale.total);
    const settlement = calculateSettlement(total, sale.paymentStatus || 'paid', sale.amountPaid);
    const amountPaid = settlement.amountPaid;
    const amountTendered = sale.amountTendered === undefined
      ? amountPaid
      : Number(sale.amountTendered);
    if (!Number.isFinite(amountTendered) || amountTendered < 0) {
      throw new Error('Sale contains an invalid cash tendered amount');
    }

    const cashPayment = (sale.paymentMethod || 'Cash') === 'Cash' && settlement.paymentStatus !== 'credit';
    if (cashPayment && amountTendered < amountPaid) {
      throw new Error('Cash tendered cannot be less than the amount paid');
    }
    const expectedChange = cashPayment ? Math.max(0, amountTendered - amountPaid) : 0;
    if (sale.changeDue !== undefined &&
        (!Number.isFinite(Number(sale.changeDue)) ||
         !closeMoney(Number(sale.changeDue), expectedChange))) {
      throw new Error('Sale change due does not match the cash settlement');
    }
    if (sale.balanceDue !== undefined &&
        (!Number.isFinite(Number(sale.balanceDue)) ||
         !closeMoney(Number(sale.balanceDue), settlement.balanceDue))) {
      throw new Error('Sale balance due does not match the amount paid');
    }
  }
  return quantities;
}

// Stock deduction, sale creation and any credit/part-payment ledger postings
// are committed together or not at all.
export async function saveSaleAtomic(sale) {
  const quantities = validateSaleRecord(sale);
  const paymentStatus = sale.paymentStatus || 'paid';
  const settlement = calculateSettlement(sale.total, paymentStatus, sale.amountPaid);
  const { amountPaid, balanceDue } = settlement;
  const totalMinor = toMinorUnits(sale.total);
  const paidMinor = toMinorUnits(amountPaid);
  if (paymentStatus !== 'paid' && !sale.customerId) throw new Error('Select a customer for a credit or part-payment sale');
  const savedSale = { ...sale, paymentStatus, amountPaid, balanceDue };

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const stores = paymentStatus === 'paid' ? ['books', 'sales', 'audit', 'journalEntries'] : ['books', 'sales', 'ledger', 'customers', 'audit', 'journalEntries'];
    const tx = db.transaction(stores, 'readwrite');
    const books = tx.objectStore('books');
    const sales = tx.objectStore('sales');
    let failure = null;

    sales.add(savedSale);
    if (Number(savedSale.total || 0) > 0 || Number(savedSale.cost || 0) > 0 || Number(savedSale.discount || 0) > 0) tx.objectStore('journalEntries').add(journalForSale(savedSale));
    tx.objectStore('audit').add({ id: `AUDIT-SALE-${sale.id}`, date: new Date().toISOString(), action: 'Complete sale', detail: sale.invoice || sale.id });
    if (paymentStatus !== 'paid') {
      const customerRequest = tx.objectStore('customers').get(sale.customerId);
      customerRequest.onsuccess = () => {
        if (!customerRequest.result) { failure = 'Selected customer no longer exists. Sale was not saved.'; tx.abort(); }
      };
      customerRequest.onerror = () => { failure = 'Could not verify selected customer'; tx.abort(); };
      tx.objectStore('ledger').add({
        id: `AUTO-SALE-${sale.id}`, entityType: 'customer', entityId: sale.customerId,
        type: 'customer-charge', date: sale.date, amount: Number(sale.total),
        note: `Invoice ${sale.invoice || sale.id}`, sourceType: 'sale', sourceId: sale.id, automatic: true
      });
      if (paidMinor > 0) tx.objectStore('ledger').add({
        id: `AUTO-SALE-PAYMENT-${sale.id}`, entityType: 'customer', entityId: sale.customerId,
        type: 'customer-payment', date: sale.date, amount: paidMinor / 100,
        note: `Payment received for ${sale.invoice || sale.id}`, sourceType: 'sale', sourceId: sale.id, automatic: true,
        paymentMethod: sale.paymentMethod || 'Other'
      });
    }
    for (const [bookId, qty] of quantities) {
      const req = books.get(bookId);
      req.onsuccess = () => {
        const book = req.result;
        if (!book || !Number.isSafeInteger(Number(book.stock)) || Number(book.stock) < qty) {
          failure = `Insufficient stock or missing product (${bookId}). Sale was not saved.`;
          tx.abort();
          return;
        }
        book.stock = Number(book.stock) - qty;
        books.put(book);
      };
      req.onerror = () => { failure = 'Could not verify product stock'; tx.abort(); };
    }

    tx.oncomplete = () => resolve(savedSale);
    tx.onerror = () => reject(tx.error || new Error('Sale transaction failed'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Sale transaction was cancelled'));
  });
}

// Ledger writes are serialized by IndexedDB. This prevents two tabs from
// simultaneously accepting payments that exceed the same outstanding balance.
export async function saveLedgerEntryAtomic(entry) {
  validateLedgerEntry(entry);
  const store = entry.entityType === 'customer' ? 'customers' : 'suppliers';
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['ledger', store, 'audit', 'journalEntries'], 'readwrite');
    const ledger = tx.objectStore('ledger');
    const accountRequest = tx.objectStore(store).get(entry.entityId);
    const rowsRequest = ledger.getAll();
    let failure = null;
    let completed = 0;
    const check = () => {
      completed += 1;
      if (completed !== 2 || failure) return;
      if (!accountRequest.result) { failure = 'Selected account does not exist.'; tx.abort(); return; }
      const balance = ledgerBalance(rowsRequest.result, entry.entityType, entry.entityId);
      const isSettlement = ['customer-payment','supplier-payment','supplier-refund-received'].includes(entry.type);
      if (isSettlement) {
        try { validatePaymentAgainstBalance(entry, balance); }
        catch (error) { failure = error.message; tx.abort(); return; }
      }
      ledger.add(entry);
      tx.objectStore('journalEntries').add(journalForLedger(entry.type === 'supplier-debit-note' ? { ...entry, supplierPayableBefore: balance } : entry));
      tx.objectStore('audit').add({ id: `AUDIT-LEDGER-${entry.id}`, date: new Date().toISOString(), action: 'Ledger entry', detail: `${entry.entityType}:${entry.entityId} · ${entry.type} · ${Number(entry.amount).toFixed(2)}` });
    };
    accountRequest.onsuccess = check;
    rowsRequest.onsuccess = check;
    accountRequest.onerror = rowsRequest.onerror = () => { failure = 'Could not verify account balance'; tx.abort(); };
    tx.oncomplete = () => resolve(entry);
    tx.onerror = () => reject(tx.error || new Error('Ledger entry could not be saved'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Ledger entry was cancelled'));
  });
}

// Partial item returns are atomic, validate remaining quantities, and restore stock once.
export async function saveReturnAtomic(sale, refund, selectedItems = null) {
  if (!sale?.id || !refund?.id) throw new Error('Sale and refund IDs are required');
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['books', 'sales', 'returns', 'ledger', 'audit', 'journalEntries'], 'readwrite');
    const books = tx.objectStore('books');
    const sales = tx.objectStore('sales');
    const returns = tx.objectStore('returns');
    let failure = null;
    const check = sales.get(sale.id);
    check.onsuccess = () => {
      const current = check.result;
      if (!current || !Array.isArray(current.items) || !current.items.length) {
        failure = 'Invoice could not be found or has no items.'; tx.abort(); return;
      }
      const requested = selectedItems || current.items.map(line => ({ bookId: line.bookId, qty: Number(line.qty) - Number(line.returnedQty || 0) }));
      if (!Array.isArray(requested) || !requested.length) { failure = 'Select at least one item to return.'; tx.abort(); return; }
      const byId = new Map();
      for (const item of requested) {
        const qty = Number(item.qty);
        if (!item.bookId || !Number.isSafeInteger(qty) || qty <= 0) { failure = 'Return quantities must be positive whole numbers.'; tx.abort(); return; }
        byId.set(item.bookId, (byId.get(item.bookId) || 0) + qty);
      }
      let gross = 0, cost = 0;
      const changed = [];
      for (const line of current.items) {
        const sold = Number(line.qty), already = Number(line.returnedQty || 0), qty = byId.get(line.bookId) || 0;
        if (!Number.isSafeInteger(sold) || sold <= 0 || !Number.isSafeInteger(already) || already < 0 || already > sold || qty > sold - already) {
          failure = `Return quantity exceeds remaining quantity for ${line.name || line.bookId}.`; tx.abort(); return;
        }
        if (qty) {
          gross += Number(line.price) * qty;
          cost += Number(line.cost || 0) * qty;
          line.returnedQty = already + qty;
          changed.push({ bookId: line.bookId, qty });
        }
      }
      if ([...byId.keys()].some(id => !current.items.some(line => line.bookId === id))) {
        failure = 'Return contains an item that is not on this invoice.'; tx.abort(); return;
      }
      if (!changed.length) { failure = 'Select at least one item to return.'; tx.abort(); return; }
      const subtotal = Number(current.subtotal || 0);
      const discountShare = subtotal > 0 ? Math.min(gross, gross * Number(current.discount || 0) / subtotal) : 0;
      let refundNet, refundTax, refundTotal;
      if (current.taxInclusive === true) {
        const refundTotals = calculateRefund(gross, discountShare, Number(current.taxRate || 0));
        refundNet = refundTotals.subtotal;
        refundTax = refundTotals.tax;
        refundTotal = refundTotals.total;
      } else {
        const taxable = Math.max(0, subtotal - Number(current.discount || 0));
        const taxRate = taxable > 0 ? Number(current.tax || 0) / taxable : 0;
        refundNet = Math.round((Math.max(0, gross - discountShare) + Number.EPSILON) * 100) / 100;
        refundTax = Math.round((refundNet * taxRate + Number.EPSILON) * 100) / 100;
        refundTotal = Math.round((refundNet + refundTax + Number.EPSILON) * 100) / 100;
      }
      for (const item of changed) {
        const req = books.get(item.bookId);
        req.onsuccess = () => {
          const book = req.result;
          if (!book) { failure = `Product ${item.bookId} is missing; return was not saved.`; tx.abort(); return; }
          book.stock = Number(book.stock || 0) + item.qty;
          books.put(book);
        };
        req.onerror = () => { failure = 'Could not verify product for return.'; tx.abort(); };
      }
      const paymentStatusBeforeReturn = current.paymentStatus || 'paid';
      const settlement = settleSaleAfterReturn(current, refundTotal);
      current.returned = !hasUnreturnedItems(current.items);
      current.returnedAt = new Date().toISOString();
      current.returnedAmount = Number(current.returnedAmount || 0) + refundTotal;
      current.returnedCost = Number(current.returnedCost || 0) + cost;
      current.amountPaid = settlement.amountPaid;
      current.balanceDue = settlement.balanceDue;
      current.paymentStatus = settlement.paymentStatus;
      current.returnSettlementVersion = settlement.returnSettlementVersion;
      sales.put(current);
      const savedRefund = { ...refund, saleId: current.id, invoice: current.invoice, items: changed, subtotal: refundNet, tax: refundTax, total: refundTotal, cost, partial: !current.returned, paymentStatusBeforeReturn };
      returns.add(savedRefund);
      if (refundTotal > 0 || cost > 0) tx.objectStore('journalEntries').add(journalForReturn(savedRefund, { ...current, paymentStatus: paymentStatusBeforeReturn }));
      tx.objectStore('audit').add({ id: `AUDIT-RETURN-${refund.id}`, date: new Date().toISOString(), action: 'Record return', detail: `${current.invoice || current.id} · ${refundTotal.toFixed(2)}` });
      if (['credit', 'partial'].includes(paymentStatusBeforeReturn) && current.customerId && refundTotal > 0) tx.objectStore('ledger').add({
        id: `AUTO-RETURN-${refund.id}`, entityType: 'customer', entityId: current.customerId,
        type: 'customer-credit-note', date: refund.date, amount: refundTotal,
        note: `Credit note for return ${current.invoice || current.id}`, sourceType: 'return', sourceId: refund.id, automatic: true
      });
    };
    check.onerror = () => { failure = 'Could not verify invoice.'; tx.abort(); };
    tx.oncomplete = () => resolve(refund);
    tx.onerror = () => reject(tx.error || new Error('Return transaction failed'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Return transaction was cancelled'));
  });
}

// Purchase history and stock/cost updates are committed as one transaction.
export async function savePurchaseAtomic(purchase) {
  const qty = Number(purchase?.qty);
  const unitCost = Number(purchase?.unitCost);
  if (!purchase?.id || !purchase.bookId || !Number.isSafeInteger(qty) || qty <= 0 ||
      !Number.isFinite(unitCost) || unitCost < 0) {
    throw new Error('Purchase needs a valid product, quantity and unit cost');
  }
  const paymentStatus = purchase.paymentStatus || 'paid';
  const total = qty * unitCost;
  const settlement = calculateSettlement(total, paymentStatus, purchase.amountPaid);
  const { amountPaid, balanceDue } = settlement;
  const totalMinor = toMinorUnits(total);
  const paidMinor = toMinorUnits(amountPaid);
  if (paymentStatus !== 'paid' && !purchase.supplierId) throw new Error('Select a supplier for a credit or part-payment purchase');
  const savedPurchase = { ...purchase, paymentStatus, amountPaid, balanceDue, total: totalMinor / 100 };

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const stores = ['books', 'purchases', 'audit', 'journalEntries', ...(purchase.supplierId ? ['ledger', 'suppliers'] : [])];
    const tx = db.transaction(stores, 'readwrite');
    const books = tx.objectStore('books');
    const purchases = tx.objectStore('purchases');
    let failure = null;
    const req = books.get(purchase.bookId);
    req.onsuccess = () => {
      const book = req.result;
      if (!book) {
        failure = 'The selected product no longer exists. Purchase was not saved.';
        tx.abort();
        return;
      }
      if (purchase.supplierId) {
        const supplierRequest = tx.objectStore('suppliers').get(purchase.supplierId);
        supplierRequest.onsuccess = () => { if (!supplierRequest.result) { failure = 'Selected supplier no longer exists. Purchase was not saved.'; tx.abort(); } };
        supplierRequest.onerror = () => { failure = 'Could not verify selected supplier'; tx.abort(); };
      }
      const oldStock = Number(book.stock);
      const oldCost = Number(book.cost);
      if (!Number.isSafeInteger(oldStock) || oldStock < 0 || !Number.isFinite(oldCost) || oldCost < 0 || !Number.isSafeInteger(oldStock + qty)) {
        failure = 'The product has invalid or excessive stock/cost data.';
        tx.abort();
        return;
      }
      const newStock = oldStock + qty;
      book.cost = newStock > 0 ? ((oldStock * oldCost) + (qty * unitCost)) / newStock : unitCost;
      book.stock = newStock;
      books.put(book);
      const savedPurchaseRecord = { ...savedPurchase, bookName: book.name, unitCost };
      purchases.add(savedPurchaseRecord);
      if (totalMinor > 0) tx.objectStore('journalEntries').add(journalForPurchase(savedPurchaseRecord));
      tx.objectStore('audit').add({ id: `AUDIT-PURCHASE-${purchase.id}`, date: new Date().toISOString(), action: 'Record stock purchase', detail: `${purchase.id} · ${qty} × ${unitCost.toFixed(2)}` });
      if (purchase.supplierId && totalMinor > 0) {
        tx.objectStore('ledger').add({
          id: `AUTO-PURCHASE-${purchase.id}`, entityType: 'supplier', entityId: purchase.supplierId,
          type: 'supplier-bill', date: purchase.date, amount: totalMinor / 100,
          note: `Purchase ${purchase.id}`, sourceType: 'purchase', sourceId: purchase.id, automatic: true
        });
        if (paidMinor > 0) tx.objectStore('ledger').add({
          id: `AUTO-PURCHASE-PAYMENT-${purchase.id}`, entityType: 'supplier', entityId: purchase.supplierId,
          type: 'supplier-payment', date: purchase.date, amount: paidMinor / 100,
          note: `Payment for purchase ${purchase.id}`, sourceType: 'purchase', sourceId: purchase.id, automatic: true,
          paymentMethod: purchase.paymentMethod || 'Cash'
        });
      }
    };
    req.onerror = () => { failure = 'Could not verify selected product'; tx.abort(); };
    tx.oncomplete = () => resolve(savedPurchase);
    tx.onerror = () => reject(tx.error || new Error('Purchase transaction failed'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Purchase transaction was cancelled'));
  });
}


export async function savePurchaseBatchAtomic(purchase) {
  if (!purchase?.id || !purchase?.supplierId || !purchase?.date ||
      !Array.isArray(purchase.items) || !purchase.items.length) {
    throw new Error('Supplier, date and at least one bill item are required.');
  }

  const seen = new Set();
  const lines = purchase.items.map((item, index) => {
    const newProduct = item.newProduct && typeof item.newProduct === 'object'
      ? item.newProduct : null;
    const bookId = String(item.bookId || newProduct?.id || '');
    const qty = Number(item.qty);
    const unitCost = Number(item.unitCost);
    if (!bookId || seen.has(bookId) || !Number.isSafeInteger(qty) || qty <= 0 ||
        !Number.isFinite(unitCost) || unitCost < 0) {
      throw new Error(`Invalid or repeated product on bill row ${index + 1}.`);
    }
    if (newProduct && (newProduct.id !== bookId || !String(newProduct.name || '').trim())) {
      throw new Error(`New product details are incomplete on row ${index + 1}.`);
    }
    seen.add(bookId);
    const lineTotalMinor = toMinorUnits(qty * unitCost);
    if (!Number.isSafeInteger(lineTotalMinor) || lineTotalMinor < 0) {
      throw new Error(`Invalid line total on row ${index + 1}.`);
    }
    return { bookId, qty, unitCost, lineTotalMinor, newProduct };
  });

  const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0);
  if (!Number.isSafeInteger(totalMinor)) throw new Error('Supplier bill total is too large.');

  const total = totalMinor / 100;
  const paymentStatus = purchase.paymentStatus || 'paid';
  const settlement = calculateSettlement(total, paymentStatus, purchase.amountPaid);
  const { amountPaid, balanceDue } = settlement;
  const paidMinor = toMinorUnits(amountPaid);
  const marginRate = Number(purchase.profitMarginRate ?? 15);
  if (!Number.isFinite(marginRate) || marginRate < 0 || marginRate >= 100) {
    throw new Error('Profit margin must be between 0 and 99.99%.');
  }

  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      ['books','purchases','audit','journalEntries','ledger','suppliers'],
      'readwrite'
    );
    const books = tx.objectStore('books');
    const purchases = tx.objectStore('purchases');
    let supplierReady = false, booksReady = false, committed = false, failure = null;
    let existingBooks = [];

    const abort = message => {
      if (failure) return;
      failure = message;
      try { tx.abort(); } catch {}
    };

    const supplierRequest = tx.objectStore('suppliers').get(purchase.supplierId);
    supplierRequest.onsuccess = () => {
      if (!supplierRequest.result) { abort('Selected supplier does not exist.'); return; }
      supplierReady = true;
      commit();
    };
    supplierRequest.onerror = () => abort('Could not verify supplier.');

    const booksRequest = books.getAll();
    booksRequest.onsuccess = () => {
      existingBooks = booksRequest.result || [];
      booksReady = true;
      commit();
    };
    booksRequest.onerror = () => abort('Could not verify inventory products.');

    const commit = () => {
      if (!supplierReady || !booksReady || committed || failure) return;
      committed = true;

      const byId = new Map(existingBooks.map(book => [book.id, book]));
      const existingCodes = new Set(existingBooks.map(book => String(book.code || '').toLowerCase()));
      let remainingPaid = paidMinor;
      let remainingTotal = totalMinor;
      const savedRows = [];

      for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        let book = byId.get(line.bookId);
        const isNew = Boolean(line.newProduct);

        if (isNew) {
          if (book) { abort('New product ID already exists. Nothing was saved.'); return; }
          const code = String(line.newProduct.code || line.bookId);
          if (existingCodes.has(code.toLowerCase())) {
            abort(`Product code ${code} already exists. Nothing was saved.`);
            return;
          }
          book = {
            ...line.newProduct,
            code,
            stock: 0,
            cost: 0,
            price: 0
          };
          existingCodes.add(code.toLowerCase());
        } else if (!book) {
          abort(`Product ${line.bookId} no longer exists. Nothing was saved.`);
          return;
        }

        const oldStock = Number(book.stock ?? 0);
        const oldCost = Number(book.cost ?? 0);
        if (!Number.isSafeInteger(oldStock) || oldStock < 0 ||
            !Number.isFinite(oldCost) || oldCost < 0 ||
            !Number.isSafeInteger(oldStock + line.qty)) {
          abort(`Invalid stock or cost for ${book.name}. Nothing was saved.`);
          return;
        }

        const linePaidMinor = index === lines.length - 1
          ? remainingPaid
          : totalMinor > 0
            ? Math.min(line.lineTotalMinor, Math.floor(paidMinor * line.lineTotalMinor / totalMinor))
            : 0;
        remainingPaid -= linePaidMinor;
        remainingTotal -= line.lineTotalMinor;

        const newStock = oldStock + line.qty;
        book.cost = newStock > 0
          ? ((oldStock * oldCost) + (line.qty * line.unitCost)) / newStock
          : line.unitCost;
        book.price = Math.round((book.cost / (1 - marginRate / 100) + Number.EPSILON) * 100) / 100;
        book.stock = newStock;
        book.updatedAt = new Date().toISOString();

        if (isNew) books.add(book);
        else books.put(book);

        const lineTotal = line.lineTotalMinor / 100;
        const linePaid = linePaidMinor / 100;
        const lineDue = (line.lineTotalMinor - linePaidMinor) / 100;
        const saved = {
          id: `${purchase.id}-ITEM-${index + 1}`,
          billId: purchase.id,
          supplierId: purchase.supplierId,
          supplierInvoice: purchase.supplierInvoice || '',
          billImageName: purchase.billImageName || '',
          date: purchase.date,
          bookId: book.id,
          bookName: book.name,
          qty: line.qty,
          unitCost: line.unitCost,
          total: lineTotal,
          billTotal: total,
          amountPaid: linePaid,
          balanceDue: lineDue,
          billAmountPaid: amountPaid,
          billBalanceDue: balanceDue,
          paymentStatus: lineDue <= 0 ? 'paid' : linePaid > 0 ? 'partial' : 'credit',
          paymentMethod: purchase.paymentMethod || 'Cash',
          note: purchase.note || '',
          sourceMode: purchase.billImageName ? 'photo' : 'manual'
        };

        purchases.add(saved);
        if (lineTotal > 0) tx.objectStore('journalEntries').add(journalForPurchase(saved));
        savedRows.push(saved);
      }

      if (totalMinor > 0) {
        tx.objectStore('ledger').add({
          id: `AUTO-PURCHASE-${purchase.id}`,
          entityType: 'supplier',
          entityId: purchase.supplierId,
          type: 'supplier-bill',
          date: purchase.date,
          amount: total,
          note: `Supplier bill ${purchase.supplierInvoice || purchase.id}`,
          sourceType: 'purchase',
          sourceId: purchase.id,
          automatic: true
        });
      }
      if (paidMinor > 0) {
        tx.objectStore('ledger').add({
          id: `AUTO-PURCHASE-PAYMENT-${purchase.id}`,
          entityType: 'supplier',
          entityId: purchase.supplierId,
          type: 'supplier-payment',
          date: purchase.date,
          amount: paidMinor / 100,
          note: `Payment for supplier bill ${purchase.supplierInvoice || purchase.id}`,
          sourceType: 'purchase',
          sourceId: purchase.id,
          automatic: true,
          paymentMethod: purchase.paymentMethod || 'Cash'
        });
      }
      tx.objectStore('audit').add({
        id: `AUDIT-PURCHASE-BATCH-${purchase.id}`,
        date: new Date().toISOString(),
        action: 'Record supplier bill',
        detail: `${purchase.supplierInvoice || purchase.id} · ${lines.length} products · ${total.toFixed(2)}`
      });

      tx.addEventListener('complete', () => {});
      tx._bookposResult = savedRows;
    };

    tx.oncomplete = () => resolve(tx._bookposResult || []);
    tx.onerror = () => reject(tx.error || new Error('Supplier bill transaction failed.'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Supplier bill was cancelled.'));
  });
}
// Expense, its audit trail and the balanced journal are one atomic write.
export async function saveExpenseAtomic(expense) {
  if (!expense?.id || !expense.date || !Number.isFinite(Number(expense.amount)) || Number(expense.amount) <= 0) {
    throw new Error('Expense needs a valid ID, date and positive amount');
  }
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['expenses', 'audit', 'journalEntries'], 'readwrite');
    tx.objectStore('expenses').add(expense);
    tx.objectStore('audit').add({ id: `AUDIT-EXPENSE-${expense.id}`, date: new Date().toISOString(), action: 'Record expense', detail: `${expense.category || 'Expense'} · ${Number(expense.amount).toFixed(2)}` });
    tx.objectStore('journalEntries').add(journalForExpense(expense));
    tx.oncomplete = () => resolve(expense);
    tx.onerror = () => reject(tx.error || new Error('Expense transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('Expense transaction was cancelled'));
  });
}

// Seed the chart of accounts and backfill journals for existing v1.x history once.
export async function ensureAccountingSetup() {
  const accountRows = await all('accounts');
  const knownAccountIds = new Set(accountRows.map(row => String(row.id)));
  const missingAccounts = DEFAULT_ACCOUNTS.filter(row => !knownAccountIds.has(String(row.id)));
  if (missingAccounts.length) await bulkPut('accounts', missingAccounts);
  const existing = await all('journalEntries');
  const known = new Set(existing.map(row => row.id));
  const [sales, purchases, returns, expenses, ledger] = await Promise.all([
    all('sales'), all('purchases'), all('returns'), all('expenses'), all('ledger')
  ]);
  const saleById = new Map(sales.map(row => [row.id, row]));
  const additions = [];
  const attempt = (factory) => { try { const entry = factory(); validateJournal(entry); if (!known.has(entry.id)) { known.add(entry.id); additions.push(entry); } } catch (error) { console.warn('BookPOS accounting migration skipped an unsupported historical record:', error.message); } };
  const knownLedgerIds = new Set(ledger.map(row => row.id));
  const knownPurchaseLedger = new Set(ledger.filter(row => row.sourceType === 'purchase' && row.sourceId).map(row => `${row.sourceId}:${row.type}`));
  const ledgerBackfill = [];
  for (const sale of sales) attempt(() => journalForSale({ ...sale, amountPaid: sale.amountPaid ?? (sale.paymentStatus === 'credit' ? 0 : sale.total), balanceDue: sale.balanceDue ?? (sale.paymentStatus === 'credit' ? sale.total : 0) }));
  for (const purchase of purchases) {
    const total = Number(purchase.total ?? Number(purchase.qty || 0) * Number(purchase.unitCost || 0));
    const paid = Number(purchase.amountPaid ?? (purchase.paymentStatus === 'credit' ? 0 : total));
    const balance = Number(purchase.balanceDue ?? Math.max(0, total - paid));
    attempt(() => journalForPurchase({ ...purchase, total, amountPaid: paid, balanceDue: balance }));
    if (purchase.supplierId && total > 0) {
      const billId = `AUTO-PURCHASE-${purchase.id}`;
      if (!knownLedgerIds.has(billId) && !knownPurchaseLedger.has(`${purchase.id}:supplier-bill`)) {
        ledgerBackfill.push({ id: billId, entityType: 'supplier', entityId: purchase.supplierId, type: 'supplier-bill', date: purchase.date || new Date().toISOString().slice(0,10), amount: total, note: `Purchase ${purchase.id}`, sourceType: 'purchase', sourceId: purchase.id, automatic: true });
        knownLedgerIds.add(billId);
      }
      const paymentId = `AUTO-PURCHASE-PAYMENT-${purchase.id}`;
      if (paid > 0 && !knownLedgerIds.has(paymentId) && !knownPurchaseLedger.has(`${purchase.id}:supplier-payment`)) {
        ledgerBackfill.push({ id: paymentId, entityType: 'supplier', entityId: purchase.supplierId, type: 'supplier-payment', date: purchase.date || new Date().toISOString().slice(0,10), amount: paid, note: `Payment for purchase ${purchase.id}`, sourceType: 'purchase', sourceId: purchase.id, automatic: true, paymentMethod: purchase.paymentMethod || 'Cash' });
        knownLedgerIds.add(paymentId);
      }
    }
  }
  for (const refund of returns) attempt(() => journalForReturn(refund, saleById.get(refund.saleId)));
  for (const expense of expenses) attempt(() => journalForExpense(expense));
  for (const entry of ledger.filter(row => !row.automatic)) attempt(() => journalForLedger(entry));
  if (additions.length) await bulkPut('journalEntries', additions);
  if (ledgerBackfill.length) await bulkPut('ledger', ledgerBackfill);
  return { seededAccounts: missingAccounts.length, journalEntriesAdded: additions.length, ledgerEntriesBackfilled: ledgerBackfill.length, journalEntriesTotal: existing.length + additions.length };
}


export async function saveJournalAtomic(journal) {
  validateJournal(journal);
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['journalEntries', 'accounts', 'audit'], 'readwrite');
    const accountStore = tx.objectStore('accounts');
    let pending = journal.lines.length, failure = null;
    for (const line of journal.lines) {
      const request = accountStore.get(String(line.accountId));
      request.onsuccess = () => {
        if (!request.result) { failure = `Account ${line.accountId} does not exist in the chart of accounts.`; tx.abort(); return; }
        pending -= 1;
        if (pending === 0 && !failure) {
          tx.objectStore('journalEntries').add(journal);
          tx.objectStore('audit').add({ id: `AUDIT-${journal.id}`, date: new Date().toISOString(), action: 'Post manual journal', detail: journal.memo });
        }
      };
      request.onerror = () => { failure = 'Could not verify chart of accounts'; tx.abort(); };
    }
    tx.oncomplete = () => resolve(journal);
    tx.onerror = () => reject(tx.error || new Error('Journal could not be saved'));
    tx.onabort = () => reject(new Error(failure || tx.error?.message || 'Journal was cancelled'));
  });
}
