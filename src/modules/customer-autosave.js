/** Normalize customer display names for safe exact-name matching at checkout. */
export function normalizeCustomerName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

export function findCustomerByName(name, customers = []) {
  const key = normalizeCustomerName(name);
  if (!key) return null;
  return (Array.isArray(customers) ? customers : []).find(row => normalizeCustomerName(row?.name) === key) || null;
}

export function findUnlinkedNamedSales(name, sales = []) {
  const key = normalizeCustomerName(name);
  if (!key) return [];
  return (Array.isArray(sales) ? sales : []).filter(row => !row.customerId && normalizeCustomerName(row.customerName) === key);
}

/** Save a named walk-in after five purchases; save immediately for any credit sale. */
export function shouldAutoSaveCustomer(name, sales = [], paymentStatus = 'paid', threshold = 5) {
  const key = normalizeCustomerName(name);
  if (!key || key === 'walk-in customer' || key === 'walk in customer') return false;
  if (paymentStatus !== 'paid') return true;
  const previousCount = (Array.isArray(sales) ? sales : []).filter(row => normalizeCustomerName(row.customerName) === key).length;
  return previousCount + 1 >= Math.max(1, Number(threshold) || 5);
}
