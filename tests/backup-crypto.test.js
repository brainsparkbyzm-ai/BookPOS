import test from 'node:test';
import assert from 'node:assert/strict';
import { encryptBackup, decryptBackup, isEncryptedBackup } from '../src/modules/backup-crypto.js';

const sample = {
  app: 'BookPOS',
  schema: 4,
  exportedAt: '2026-12-13T00:00:00.000Z',
  data: {
    books: [{ id: 'B-1', name: 'Private Inventory Title', price: 125.5 }],
    sales: [{ id: 'S-1', total: 125.5, customerName: 'Private Customer' }],
    settings: [{ id: 'main', shopName: 'Private Book Shop' }]
  }
};

test('encrypted backup hides readable records and restores the exact snapshot', async () => {
  const password = 'Correct-Horse-BookPOS-2026';
  const encrypted = await encryptBackup(sample, password);
  assert.equal(isEncryptedBackup(encrypted), true);
  const serialized = JSON.stringify(encrypted);
  assert.equal(serialized.includes('Private Inventory Title'), false);
  assert.equal(serialized.includes('Private Customer'), false);
  assert.equal(serialized.includes('Private Book Shop'), false);
  assert.deepEqual(await decryptBackup(encrypted, password), sample);
});

test('encrypted backup uses a fresh salt and nonce for every export', async () => {
  const first = await encryptBackup(sample, 'Another-Strong-Backup-Password');
  const second = await encryptBackup(sample, 'Another-Strong-Backup-Password');
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
});

test('encrypted backup rejects wrong passwords and modified ciphertext', async () => {
  const encrypted = await encryptBackup(sample, 'Correct-Backup-Password-2026');
  await assert.rejects(
    decryptBackup(encrypted, 'Wrong-Backup-Password-2026'),
    /password is incorrect or .*modified/i
  );
  const tampered = { ...encrypted, ciphertext: encrypted.ciphertext.slice(0, -4) + 'AAAA' };
  await assert.rejects(decryptBackup(tampered, 'Correct-Backup-Password-2026'));
});

test('encrypted backup enforces password length and validates envelope parameters', async () => {
  await assert.rejects(encryptBackup(sample, 'short'), /at least 12 characters/i);
  const encrypted = await encryptBackup(sample, 'Long-Enough-Backup-Password');
  await assert.rejects(
    decryptBackup({ ...encrypted, iterations: 1 }, 'Long-Enough-Backup-Password'),
    /Unsupported or invalid/
  );
  await assert.rejects(
    decryptBackup({ ...encrypted, salt: encrypted.salt.slice(0, -4) + 'AAAA' }, 'Long-Enough-Backup-Password')
  );
});

test('Settings offers encrypted export and still decrypts old JSON backups through the existing restore flow', async () => {
  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /id="secureBackup"/);
  assert.match(main, /encryptBackup\(await exportAll\(\),password\)/);
  assert.match(main, /isEncryptedBackup\(raw\)/);
  assert.match(main, /decryptBackup\(raw,backupPassword\)/);
  assert.match(main, /JSON\.stringify\(current,null,2\)/);
  assert.match(main, /await importAll\(incoming\)/);
});
