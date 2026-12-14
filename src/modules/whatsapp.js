const digitsOnly = value => String(value ?? '').replace(/\D/g, '');

export function normalizeWhatsAppNumber(value) {
  const digits = digitsOnly(value);
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

export function hasWhatsAppConsent(customer, now = Date.now()) {
  if (!customer || customer.whatsappOptIn !== true) return false;
  const number = normalizeWhatsAppNumber(customer.whatsapp);
  const consentTime = Date.parse(customer.whatsappConsentAt || '');
  return Boolean(number && Number.isFinite(consentTime) && consentTime <= now + 60_000);
}

function requireConsent(customer) {
  if (!hasWhatsAppConsent(customer)) {
    throw new Error('A valid WhatsApp number and recorded customer opt-in are required before sending.');
  }
}

const defaultMoney = value => String(Number(value ?? 0).toFixed(2));

export function buildWhatsAppInvoicePayload({ sale, customer, store, formatMoney = defaultMoney }) {
  requireConsent(customer);
  if (!sale || typeof sale !== 'object') throw new Error('A valid completed invoice is required.');
  const total = Number(sale.total);
  if (!Number.isFinite(total) || total < 0) throw new Error('The invoice total is invalid.');
  const paid = Number(sale.amountPaid ?? (sale.paymentStatus === 'credit' ? 0 : total));
  const due = Number(sale.balanceDue ?? Math.max(0, total - paid));
  if (!Number.isFinite(paid) || !Number.isFinite(due) || paid < 0 || due < 0) {
    throw new Error('The invoice payment details are invalid.');
  }

  return {
    optIn: true,
    consentAt: customer.whatsappConsentAt,
    type: 'invoice',
    to: normalizeWhatsAppNumber(customer.whatsapp),
    customerName: String(customer.name || sale.customerName || '').trim(),
    invoice: String(sale.invoice || sale.id || '').trim(),
    date: String(sale.date || '').trim(),
    total: formatMoney(total),
    amountPaid: formatMoney(paid),
    balanceDue: formatMoney(due),
    businessName: String(store?.shopName || 'BookPOS').trim()
  };
}

export function buildWhatsAppReminderPayload({ customer, balanceDue, store, formatMoney = defaultMoney }) {
  requireConsent(customer);
  const due = Number(balanceDue);
  if (!Number.isFinite(due) || due <= 0) throw new Error('A customer must have an outstanding balance before a reminder can be sent.');

  return {
    optIn: true,
    consentAt: customer.whatsappConsentAt,
    type: 'reminder',
    to: normalizeWhatsAppNumber(customer.whatsapp),
    customerName: String(customer.name || '').trim(),
    balanceDue: formatMoney(due),
    businessName: String(store?.shopName || 'BookPOS').trim()
  };
}

export async function sendWhatsAppMessage({
  serverUrl,
  token,
  storeId,
  payload,
  fetchImpl = globalThis.fetch
}) {
  const base = String(serverUrl || '').trim().replace(/\/+$/, '');
  const accessToken = String(token || '').trim();
  const id = String(storeId || '').trim();

  if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)) {
    throw new Error('WhatsApp sending requires an HTTPS BookPOS sync server (HTTP is allowed only for localhost testing).');
  }
  if (accessToken.length < 32) throw new Error('The BookPOS sync access token must contain at least 32 characters.');
  if (!/^[A-Za-z0-9_-]{3,80}$/.test(id)) throw new Error('Enter a valid Store ID.');
  if (typeof fetchImpl !== 'function') throw new Error('This browser does not support network requests.');

  requirePayloadConsent(payload);
  const response = await fetchImpl(base + '/api/bookpos/whatsapp/send/' + encodeURIComponent(id), {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + accessToken,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  let result = {};
  try { result = await response.json(); } catch {}
  if (!response.ok || result.ok !== true) {
    const message = String(result.error || result.detail || 'WhatsApp message could not be sent.').slice(0, 300);
    throw new Error(message);
  }
  return { messageId: typeof result.messageId === 'string' ? result.messageId : null };
}

function requirePayloadConsent(payload) {
  const timestamp = Date.parse(payload?.consentAt || '');
  if (payload?.optIn !== true || !Number.isFinite(timestamp) || timestamp > Date.now() + 60_000) {
    throw new Error('A recorded customer WhatsApp opt-in is required before sending.');
  }
  if (!normalizeWhatsAppNumber(payload?.to)) throw new Error('Enter a valid WhatsApp number with its country code.');
}
