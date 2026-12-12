const ITERATIONS = 210000;
const MIN_VERIFY_ITERATIONS = 100000;
const MAX_VERIFY_ITERATIONS = 1000000;
const MAX_PASSWORD_LENGTH = 256;
const LOGIN_ATTEMPTS_KEY = 'bookpos.loginAttempts';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
export const SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const SESSION_ABSOLUTE_TIMEOUT_MS = 12 * 60 * 60 * 1000;
const enc = new TextEncoder();
const toHex = bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join('');
const fromHex = value => new Uint8Array(String(value).match(/.{1,2}/g)?.map(part => parseInt(part, 16)) || []);

export async function hashPassword(password) {
  if (!globalThis.crypto?.subtle) throw new Error('Secure password storage requires HTTPS or localhost in a modern browser.');
  const value = String(password || '');
  if (value.length < 10) throw new Error('Password must be at least 10 characters long.');
  if (value.length > MAX_PASSWORD_LENGTH) throw new Error(`Password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(value), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, key, 256);
  return { algorithm: 'PBKDF2-SHA256', iterations: ITERATIONS, salt: toHex(salt), hash: toHex(bits) };
}

export function isValidPasswordRecord(record) {
  const iterations = Number(record?.iterations);
  return Boolean(record && record.algorithm === 'PBKDF2-SHA256' &&
    Number.isSafeInteger(iterations) && iterations >= MIN_VERIFY_ITERATIONS && iterations <= MAX_VERIFY_ITERATIONS &&
    /^[0-9a-f]{32}$/i.test(String(record.salt || '')) &&
    /^[0-9a-f]{64}$/i.test(String(record.hash || '')));
}

export async function verifyPassword(password, record) {
  if (!isValidPasswordRecord(record) || String(password || '').length > MAX_PASSWORD_LENGTH) return false;
  if (!globalThis.crypto?.subtle) throw new Error('Secure password verification requires HTTPS or localhost in a modern browser.');
  try {
    const key = await crypto.subtle.importKey('raw', enc.encode(String(password || '')), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: fromHex(record.salt), iterations: Number(record.iterations), hash: 'SHA-256' }, key, 256);
    const actual = toHex(bits), expected = String(record.hash).toLowerCase();
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0;
  } catch {
    return false;
  }
}

export const ROLE_LABELS = { admin: 'Administrator', manager: 'Manager', cashier: 'Cashier' };
const ROLE_VIEWS = {
  admin: new Set(['dashboard','pos','sales','returns','books','customers','suppliers','purchases','expenses','reports','settings','ledger','accounting','users']),
  manager: new Set(['dashboard','pos','sales','returns','books','customers','suppliers','purchases','expenses','reports','ledger','accounting']),
  cashier: new Set(['dashboard','pos','sales'])
};
export function canAccessView(user, view) { return Boolean(user?.active !== false && ROLE_VIEWS[user?.role]?.has(view)); }
function readAttempts() { try { return JSON.parse(localStorage.getItem(LOGIN_ATTEMPTS_KEY) || '{}') || {}; } catch { return {}; } }
function writeAttempts(value) { try { localStorage.setItem(LOGIN_ATTEMPTS_KEY, JSON.stringify(value)); } catch {} }
export function getLoginLockout(username, now = Date.now()) {
  const key = String(username || '').trim().toLowerCase();
  if (!key) return 0;
  const until = Number(readAttempts()[key]?.lockedUntil || 0);
  return until > now ? until : 0;
}
export function recordFailedLogin(username, now = Date.now()) {
  const key = String(username || '').trim().toLowerCase();
  if (!key) return 0;
  const records = readAttempts(), current = records[key] || { attempts: 0, lockedUntil: 0 };
  if (Number(current.lockedUntil) > now) return Number(current.lockedUntil);
  const attempts = Number(current.attempts || 0) + 1;
  if (attempts >= MAX_LOGIN_ATTEMPTS) {
    const lockedUntil = now + LOCKOUT_MS;
    records[key] = { attempts: 0, lockedUntil };
    writeAttempts(records);
    return lockedUntil;
  }
  records[key] = { attempts, lockedUntil: 0 };
  writeAttempts(records);
  return 0;
}
export function clearLoginFailures(username) {
  const key = String(username || '').trim().toLowerCase();
  if (!key) return;
  const records = readAttempts();
  delete records[key];
  writeAttempts(records);
}
export function createSession(user) {
  const safe = { id: user.id, name: user.name, role: user.role, active: user.active !== false };
  try { const now = Date.now(); sessionStorage.setItem('bookpos.session', JSON.stringify({ user: safe, createdAt: now, lastActivityAt: now })); } catch {}
  return safe;
}
function readSessionRecord() {
  try {
    const data = JSON.parse(sessionStorage.getItem('bookpos.session') || 'null');
    if (!data?.user?.id) return null;
    const now = Date.now();
    const createdAt = Number(data.createdAt || 0);
    const lastActivityAt = Number(data.lastActivityAt || createdAt);
    if (!createdAt || createdAt > now + 60_000 || now - createdAt > SESSION_ABSOLUTE_TIMEOUT_MS ||
        !lastActivityAt || lastActivityAt > now + 60_000 || now - lastActivityAt > SESSION_IDLE_TIMEOUT_MS) {
      sessionStorage.removeItem('bookpos.session');
      return null;
    }
    return data;
  } catch { return null; }
}
export function readSession() { return readSessionRecord()?.user || null; }
export function restoreSession(user) {
  try {
    const data = readSessionRecord();
    if (!data || !user?.id || data.user.id !== user.id) return null;
    const safe = { id: user.id, name: user.name, role: user.role, active: user.active !== false };
    data.user = safe;
    sessionStorage.setItem('bookpos.session', JSON.stringify(data));
    return safe;
  } catch { return null; }
}
export function touchSession(now = Date.now()) {
  try {
    const data = readSessionRecord();
    if (!data) return false;
    data.lastActivityAt = now;
    sessionStorage.setItem('bookpos.session', JSON.stringify(data));
    return true;
  } catch { return false; }
}
export function clearSession() { try { sessionStorage.removeItem('bookpos.session'); } catch {} }
