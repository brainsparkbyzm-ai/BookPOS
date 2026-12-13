const FORMAT = 'BookPOS.EncryptedBackup';
const VERSION = 1;
const ITERATIONS = 310000;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 256;
const MAX_BACKUP_BYTES = 48 * 1024 * 1024;
const MAX_CIPHERTEXT_BYTES = MAX_BACKUP_BYTES + 16; // AES-GCM authentication tag
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function cryptoApi() {
  const api = globalThis.crypto;
  if (!api?.subtle || typeof api.getRandomValues !== 'function') {
    throw new Error('Encrypted backups require a modern browser with Web Crypto on HTTPS or localhost.');
  }
  return api;
}

function toBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(value, expectedLength, label, maxBytes = MAX_CIPHERTEXT_BYTES) {
  const maxEncodedLength = Math.ceil(maxBytes / 3) * 4;
  if (typeof value !== 'string' || value.length > maxEncodedLength || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error(`Encrypted backup has an invalid ${label} field.`);
  }
  let binary;
  try { binary = atob(value); } catch { throw new Error(`Encrypted backup has an invalid ${label} field.`); }
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (bytes.length > maxBytes) throw new Error(`Encrypted backup ${label} exceeds its permitted length.`);
  if (expectedLength !== undefined && bytes.length !== expectedLength) {
    throw new Error(`Encrypted backup has an invalid ${label} length.`);
  }
  return bytes;
}

function validatePassword(password) {
  const value = String(password ?? '');
  if (value.length < MIN_PASSWORD_LENGTH) throw new Error('Backup password must be at least 12 characters long.');
  if (value.length > MAX_PASSWORD_LENGTH) throw new Error(`Backup password must be ${MAX_PASSWORD_LENGTH} characters or fewer.`);
  return value;
}

async function deriveKey(password, salt, usage) {
  const crypto = cryptoApi();
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage]
  );
}

export async function encryptBackup(payload, password) {
  const value = validatePassword(password);
  const crypto = cryptoApi();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(value, salt, 'encrypt');
  const plaintext = encoder.encode(JSON.stringify(payload));
  if (plaintext.byteLength > MAX_BACKUP_BYTES) throw new Error('Encrypted backup exceeds the 48 MB safety limit. Export a smaller data set or split the archive.');
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, plaintext);
  return {
    format: FORMAT,
    version: VERSION,
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ciphertext)),
    createdAt: new Date().toISOString()
  };
}

export function isEncryptedBackup(value) {
  return Boolean(value && typeof value === 'object' && value.format === FORMAT);
}

export async function decryptBackup(envelope, password) {
  if (!isEncryptedBackup(envelope) || envelope.version !== VERSION ||
      envelope.cipher !== 'AES-256-GCM' || envelope.kdf !== 'PBKDF2-SHA256' ||
      envelope.iterations !== ITERATIONS) {
    throw new Error('Unsupported or invalid encrypted BookPOS backup format.');
  }
  const value = validatePassword(password);
  const salt = fromBase64(envelope.salt, 16, 'salt', 16);
  const iv = fromBase64(envelope.iv, 12, 'initialization vector', 12);
  const ciphertext = fromBase64(envelope.ciphertext, undefined, 'ciphertext', MAX_CIPHERTEXT_BYTES);
  if (ciphertext.length < 16) throw new Error('Encrypted backup is incomplete or damaged.');
  if (ciphertext.length > MAX_CIPHERTEXT_BYTES) throw new Error('Encrypted backup exceeds the 48 MB safety limit.');
  const key = await deriveKey(value, salt, 'decrypt');
  let plaintext;
  try {
    plaintext = await cryptoApi().subtle.decrypt({ name: 'AES-GCM', iv, tagLength: 128 }, key, ciphertext);
  } catch {
    throw new Error('Backup password is incorrect or the encrypted backup has been modified.');
  }
  try {
    return JSON.parse(decoder.decode(plaintext));
  } catch {
    throw new Error('Decrypted backup data is not valid JSON.');
  }
}
