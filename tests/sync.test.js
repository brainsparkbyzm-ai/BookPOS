import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSnapshots, sanitiseSnapshot } from '../src/modules/sync.js';

const snapshot = data => ({ app: 'BookPOS', schema: 4, exportedAt: '2026-12-07T00:00:00.000Z', data: { books: [], sales: [], expenses: [], purchases: [], customers: [], suppliers: [], settings: [], audit: [], returns: [], ledger: [], accounts: [], journalEntries: [], users: [], ...data } });

test('sync merges independent records from both devices', () => {
  const local = snapshot({ books: [{ id: 'B1', name: 'Book A' }] });
  const remote = snapshot({ books: [{ id: 'B2', name: 'Book B' }] });
  const merged = mergeSnapshots(local, remote, snapshot({}));
  assert.deepEqual(merged.data.books.map(row => row.id).sort(), ['B1', 'B2']);
});

test('sync stops on concurrent edits to the same record instead of overwriting', () => {
  const base = snapshot({ books: [{ id: 'B1', name: 'Original', stock: 5 }] });
  const local = snapshot({ books: [{ id: 'B1', name: 'Local edit', stock: 5 }] });
  const remote = snapshot({ books: [{ id: 'B1', name: 'Remote edit', stock: 5 }] });
  assert.throws(() => mergeSnapshots(local, remote, base), /Sync conflict/);
});

test('sync never uploads the local cloud bearer token', () => {
  const local = snapshot({ settings: [{ id: 'main', shopName: 'BookPOS', cloudToken: 'secret-token', cloudServerUrl: 'https://sync.example' }] });
  const clean = sanitiseSnapshot(local);
  assert.equal(clean.data.settings[0].cloudToken, undefined);
  assert.equal(clean.data.settings[0].shopName, 'BookPOS');
});

test('sync fails closed when server snapshot records a conflicting append-only transaction', () => {
  const local = snapshot({ sales: [{ id: 'S1', total: 10 }] });
  const remote = snapshot({ sales: [{ id: 'S1', total: 11 }] });
  assert.throws(() => mergeSnapshots(local, remote, snapshot({})), /Sync conflict/);
});

test('fresh second device can adopt the cloud store defaults without overwriting business data', () => {
  const local = snapshot({ settings: [{ id: 'main', shopName: 'My Book Store', currency: 'PKR', taxRate: 0 }] });
  const remote = snapshot({ settings: [{ id: 'main', shopName: 'Main Book Shop', currency: 'PKR', taxRate: 8 }], books: [{ id: 'B1', name: 'Inventory book' }] });
  const merged = mergeSnapshots(local, remote, null);
  assert.equal(merged.data.settings[0].shopName, 'Main Book Shop');
  assert.equal(merged.data.books[0].id, 'B1');
});

test('sync rejects duplicate usernames that have different user IDs', () => {
  const local = snapshot({ users: [{ id: 'U1', username: 'admin', role: 'admin' }] });
  const remote = snapshot({ users: [{ id: 'U2', username: 'ADMIN', role: 'admin' }] });
  assert.throws(() => mergeSnapshots(local, remote, snapshot({})), /same username exists/);
});
