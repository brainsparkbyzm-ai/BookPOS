import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSnapshots, sanitiseSnapshot, syncWithServer } from '../src/modules/sync.js';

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


test('sync client creates the first cloud snapshot and never sends its local token', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) return new Response(JSON.stringify({ error: 'No cloud snapshot yet' }), { status: 404 });
    return new Response(JSON.stringify({ ok: true, revision: 'revision-1' }), { status: 200 });
  };

  const local = snapshot({
    books: [{ id: 'B1', name: 'Local book' }],
    settings: [{ id: 'main', shopName: 'Store', cloudToken: 'device-secret-token' }]
  });
  let applied = null;
  const result = await syncWithServer({
    serverUrl: 'https://sync.example.com/',
    token: 'device-secret-token',
    storeId: 'STORE-A',
    localSnapshot: local,
    applySnapshot: async value => { applied = value; }
  });

  assert.deepEqual(result, { revision: 'revision-1', created: true });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].options.method, 'PUT');
  assert.equal(calls[1].options.headers['If-Match'], '*');
  const request = JSON.parse(calls[1].options.body);
  assert.equal(request.snapshot.data.settings[0].cloudToken, undefined);
  assert.equal(applied.data.books[0].id, 'B1');
});

test('sync client merges the cloud snapshot using its revision before applying it locally', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  const remote = snapshot({ books: [{ id: 'B2', name: 'Cloud book' }] });
  const local = snapshot({ books: [{ id: 'B1', name: 'Local book' }] });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) {
      return new Response(JSON.stringify({ snapshot: remote, revision: 'revision-remote' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, revision: 'revision-merged' }), { status: 200 });
  };

  let applied = null;
  const result = await syncWithServer({
    serverUrl: 'https://sync.example.com',
    token: 'store-token',
    storeId: 'STORE-A',
    localSnapshot: local,
    baseSnapshot: snapshot({}),
    applySnapshot: async value => { applied = value; }
  });

  assert.deepEqual(result, { revision: 'revision-merged', created: false });
  assert.equal(calls[1].options.headers['If-Match'], 'revision-remote');
  assert.deepEqual(applied.data.books.map(row => row.id).sort(), ['B1', 'B2']);
});

test('sync client refuses to overwrite a cloud revision changed by another device', async t => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  let applied = false;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response(JSON.stringify({ snapshot: snapshot({ books: [{ id: 'B2' }] }), revision: 'revision-old' }), { status: 200 });
    }
    return new Response(JSON.stringify({ error: 'Cloud snapshot changed' }), { status: 409 });
  };

  await assert.rejects(
    syncWithServer({
      serverUrl: 'https://sync.example.com',
      token: 'store-token',
      storeId: 'STORE-A',
      localSnapshot: snapshot({ books: [{ id: 'B1' }] }),
      baseSnapshot: snapshot({}),
      applySnapshot: async () => { applied = true; }
    }),
    /Cloud data changed during sync/
  );
  assert.equal(applied, false);
});

test('sync client requires HTTPS except for localhost development', async () => {
  await assert.rejects(
    syncWithServer({
      serverUrl: 'http://sync.example.com',
      token: 'store-token',
      storeId: 'STORE-A',
      localSnapshot: snapshot({}),
      applySnapshot: async () => {}
    }),
    /Cloud sync requires HTTPS/
  );
});
