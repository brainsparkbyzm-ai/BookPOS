import test from 'node:test';
import assert from 'node:assert/strict';
import { canAccessView, hashPassword, verifyPassword, recordFailedLogin, getLoginLockout, clearLoginFailures, createSession, readSession, restoreSession, touchSession, clearSession, SESSION_IDLE_TIMEOUT_MS, isValidPasswordRecord } from '../src/modules/auth.js';

test('administrator, manager and cashier permissions are least-privilege', () => {
  assert.equal(canAccessView({ role: 'admin', active: true }, 'users'), true);
  assert.equal(canAccessView({ role: 'manager', active: true }, 'reports'), true);
  assert.equal(canAccessView({ role: 'manager', active: true }, 'settings'), false);
  assert.equal(canAccessView({ role: 'cashier', active: true }, 'pos'), true);
  assert.equal(canAccessView({ role: 'cashier', active: true }, 'books'), false);
  assert.equal(canAccessView({ role: 'cashier', active: true }, 'accounting'), false);
  assert.equal(canAccessView({ role: 'cashier', active: false }, 'pos'), false);
});

test('passwords are salted PBKDF2 hashes and verify without storing plaintext', async () => {
  const record = await hashPassword('BookPOS-test-password');
  assert.equal(record.algorithm, 'PBKDF2-SHA256');
  assert.notEqual(record.hash, 'BookPOS-test-password');
  assert.equal(await verifyPassword('BookPOS-test-password', record), true);
  assert.equal(await verifyPassword('wrong-password', record), false);
  await assert.rejects(() => hashPassword('short'), /10 characters/);
  await assert.rejects(() => hashPassword('x'.repeat(257)), /256 characters/);
  assert.equal(isValidPasswordRecord(record), true);
  assert.equal(isValidPasswordRecord({ ...record, iterations: 999999999 }), false);
  assert.equal(isValidPasswordRecord({ ...record, salt: 'not-a-salt' }), false);
  assert.equal(await verifyPassword('password', { ...record, iterations: 999999999 }), false);
});

test('repeated failed logins trigger a 15-minute per-username lockout', () => {
  const memory = new Map();
  globalThis.localStorage = {
    getItem(key) { return memory.get(key) ?? null; },
    setItem(key, value) { memory.set(key, String(value)); }
  };
  const now = 1_800_000_000_000;
  for (let index = 0; index < 4; index++) assert.equal(recordFailedLogin('Owner', now + index), 0);
  const lockedUntil = recordFailedLogin('OWNER', now + 5);
  assert.equal(lockedUntil, now + 5 + 15 * 60 * 1000);
  assert.equal(getLoginLockout('owner', now + 100), lockedUntil);
  assert.equal(getLoginLockout('owner', lockedUntil + 1), 0);
  clearLoginFailures('owner');
  assert.equal(getLoginLockout('owner', now + 100), 0);
  delete globalThis.localStorage;
});


test('local sessions expire after inactivity and cannot be revived after expiry', () => {
  const memory = new Map();
  globalThis.sessionStorage = {
    getItem(key) { return memory.get(key) ?? null; },
    setItem(key, value) { memory.set(key, String(value)); },
    removeItem(key) { memory.delete(key); }
  };
  try {
    const user = { id: 'U1', name: 'Owner', role: 'admin', active: true };
    createSession(user);
    assert.equal(readSession().id, 'U1');
    assert.equal(touchSession(), true);
    const expiredAt = Date.now() - SESSION_IDLE_TIMEOUT_MS - 1000;
    memory.set('bookpos.session', JSON.stringify({ user, createdAt: expiredAt, lastActivityAt: expiredAt }));
    assert.equal(readSession(), null);
    assert.equal(touchSession(), false);
    assert.equal(memory.has('bookpos.session'), false);
  } finally {
    clearSession();
    delete globalThis.sessionStorage;
  }
});


test('restoring a browser session preserves its original absolute expiry', () => {
  const memory = new Map();
  globalThis.sessionStorage = {
    getItem(key) { return memory.get(key) ?? null; },
    setItem(key, value) { memory.set(key, String(value)); },
    removeItem(key) { memory.delete(key); }
  };
  try {
    const user = { id: 'U2', name: 'Owner', role: 'admin', active: true };
    createSession(user);
    const record = JSON.parse(memory.get('bookpos.session'));
    record.createdAt = Date.now() - 60 * 60 * 1000;
    record.lastActivityAt = Date.now();
    memory.set('bookpos.session', JSON.stringify(record));
    const restored = restoreSession({ ...user, name: 'Shop Owner' });
    assert.equal(restored.name, 'Shop Owner');
    const after = JSON.parse(memory.get('bookpos.session'));
    assert.equal(after.createdAt, record.createdAt);
    assert.equal(after.lastActivityAt, record.lastActivityAt);
  } finally {
    clearSession();
    delete globalThis.sessionStorage;
  }
});
