export const id = (prefix = 'ID') =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

export const today = () => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

export const month = () => today().slice(0, 7);

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);

export const money = (value, currency = 'PKR') => {
  const amount = Number(value);
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: /^[A-Z]{3}$/.test(String(currency).toUpperCase()) ? String(currency).toUpperCase() : 'PKR',
    maximumFractionDigits: 2
  }).format(Number.isFinite(amount) ? amount : 0);
};

export const num = value => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const download = (name, content, type = 'application/json') => {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export const csv = rows => rows
  .map(row => row.map(value => {
    let text = String(value ?? '');
    // Quote and neutralise untrusted text that spreadsheet programs may treat as a formula.
    if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/u.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  }).join(','))
  .join('\r\n');


export function calculateBill(subtotal, discount, taxRate) {
  const roundMoney = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const gross = Math.max(0, Number.isFinite(Number(subtotal)) ? Number(subtotal) : 0);
  const grossDiscount = Math.min(gross, Math.max(0, Number.isFinite(Number(discount)) ? Number(discount) : 0));
  const rate = Math.min(100, Math.max(0, Number.isFinite(Number(taxRate)) ? Number(taxRate) : 0));
  const grossAfterDiscount = roundMoney(gross - grossDiscount);
  const factor = 1 + rate / 100;
  const netSubtotal = roundMoney(gross / factor);
  const netAfterDiscount = roundMoney(grossAfterDiscount / factor);
  const netDiscount = roundMoney(netSubtotal - netAfterDiscount);
  const tax = roundMoney(grossAfterDiscount - netAfterDiscount);

  return {
    subtotal: roundMoney(gross),
    discount: roundMoney(grossDiscount),
    netSubtotal,
    netDiscount,
    taxable: netAfterDiscount,
    tax,
    total: grossAfterDiscount,
    revenue: netAfterDiscount,
    rate
  };
}

export function calculateRefund(gross, discountShare, taxRate) {
  const roundMoney = value => Math.round((value + Number.EPSILON) * 100) / 100;
  const amount = Math.max(0, Number.isFinite(Number(gross)) ? Number(gross) : 0);
  const discount = Math.min(amount, Math.max(0, Number.isFinite(Number(discountShare)) ? Number(discountShare) : 0));
  const rate = Math.min(100, Math.max(0, Number.isFinite(Number(taxRate)) ? Number(taxRate) : 0));
  const grossRefund = roundMoney(amount - discount);
  const netRefund = roundMoney(grossRefund / (1 + rate / 100));
  const tax = roundMoney(grossRefund - netRefund);
  return { subtotal: netRefund, tax, total: grossRefund };
}


export function hasUnreturnedItems(items) {
  return Array.isArray(items) && items.some(line => {
    const sold = Number(line?.qty);
    const returned = Number(line?.returnedQty || 0);
    return Number.isSafeInteger(sold) && sold > 0 && Number.isSafeInteger(returned) && returned < sold;
  });
}
