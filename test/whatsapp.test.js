import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeWhatsAppNumber,
  hasWhatsAppConsent,
  buildWhatsAppInvoicePayload,
  buildWhatsAppReminderPayload,
  sendWhatsAppMessage
} from '../src/modules/whatsapp.js';

const consentedCustomer = {
  id: 'CUS-123',
  name: 'Ayesha Khan',
  whatsapp: '+92 300 123 4567',
  whatsappOptIn: true,
  whatsappConsentAt: '2026-12-14T06:00:00.000Z'
};

test('normalizes international WhatsApp numbers and rejects invalid lengths', () => {
  assert.equal(normalizeWhatsAppNumber('+92 (300) 123-4567'), '923001234567');
  assert.equal(normalizeWhatsAppNumber('12345'), '');
  assert.equal(normalizeWhatsAppNumber('1234567890123456'), '');
});

test('requires explicit opt-in, a valid number and a valid consent timestamp', () => {
  assert.equal(hasWhatsAppConsent(consentedCustomer), true);
  assert.equal(hasWhatsAppConsent({ ...consentedCustomer, whatsappOptIn: false }), false);
  assert.equal(hasWhatsAppConsent({ ...consentedCustomer, whatsapp: '' }), false);
  assert.equal(hasWhatsAppConsent({ ...consentedCustomer, whatsappConsentAt: '' }), false);
});

test('builds an invoice template payload using the recorded customer consent', () => {
  const payload = buildWhatsAppInvoicePayload({
    customer: consentedCustomer,
    sale: {
      id: 'SALE-1',
      invoice: 'INV-1001',
      date: '2026-12-14',
      total: 1250,
      amountPaid: 500,
      balanceDue: 750,
      paymentStatus: 'partial'
    },
    store: { shopName: 'My Book Store' },
    formatMoney: value => 'PKR ' + value.toFixed(2)
  });
  assert.equal(payload.optIn, true);
  assert.equal(payload.consentAt, consentedCustomer.whatsappConsentAt);
  assert.equal(payload.to, '923001234567');
  assert.equal(payload.type, 'invoice');
  assert.equal(payload.invoice, 'INV-1001');
  assert.equal(payload.total, 'PKR 1250.00');
  assert.equal(payload.amountPaid, 'PKR 500.00');
  assert.equal(payload.balanceDue, 'PKR 750.00');
  assert.equal(payload.businessName, 'My Book Store');
});

test('builds due reminders only for a positive outstanding balance', () => {
  const payload = buildWhatsAppReminderPayload({
    customer: consentedCustomer,
    balanceDue: 230,
    store: { shopName: 'My Book Store' },
    formatMoney: value => 'PKR ' + value.toFixed(2)
  });
  assert.equal(payload.type, 'reminder');
  assert.equal(payload.balanceDue, 'PKR 230.00');
  assert.throws(() => buildWhatsAppReminderPayload({
    customer: consentedCustomer,
    balanceDue: 0,
    store: { shopName: 'My Book Store' }
  }), /outstanding balance/);
});

test('sends only to the configured server and returns the provider message ID', async () => {
  let request;
  const result = await sendWhatsAppMessage({
    serverUrl: 'https://sync.example.com/',
    token: 'x'.repeat(40),
    storeId: 'STORE-123',
    payload: {
      optIn: true,
      consentAt: '2026-12-14T06:00:00.000Z',
      type: 'reminder',
      to: '923001234567'
    },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ ok: true, messageId: 'wamid.test.123' }) };
    }
  });
  assert.equal(request.url, 'https://sync.example.com/api/bookpos/whatsapp/send/STORE-123');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers.Authorization, 'Bearer ' + 'x'.repeat(40));
  assert.equal(JSON.parse(request.options.body).consentAt, '2026-12-14T06:00:00.000Z');
  assert.deepEqual(result, { messageId: 'wamid.test.123' });
});

test('blocks unconsented or insecure WhatsApp sends and reports server failures', async () => {
  const base = {
    token: 'x'.repeat(40),
    storeId: 'STORE-123',
    payload: { optIn: true, consentAt: '2026-12-14T06:00:00.000Z', type: 'reminder', to: '923001234567' }
  };
  await assert.rejects(sendWhatsAppMessage({
    ...base,
    serverUrl: 'http://not-local.example.com',
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) })
  }), /HTTPS/);
  await assert.rejects(sendWhatsAppMessage({
    ...base,
    serverUrl: 'https://sync.example.com',
    payload: { ...base.payload, optIn: false },
    fetchImpl: async () => ({ ok: true, json: async () => ({ ok: true }) })
  }), /recorded customer WhatsApp opt-in/);
  await assert.rejects(sendWhatsAppMessage({
    ...base,
    serverUrl: 'https://sync.example.com',
    fetchImpl: async () => ({ ok: false, json: async () => ({ ok: false, error: 'Meta template is not approved.' }) })
  }), /Meta template is not approved/);
});
