import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeStoreSettings } from '../src/modules/settings.js';

test('saving store profile preserves existing cloud sync configuration', () => {
  const existing = {
    id: 'main', shopName: 'Old Shop', currency: 'PKR', taxRate: 0,
    cloudServerUrl: 'https://sync.example.test', cloudToken: 'secret-token',
    cloudStoreId: 'STORE-12345678', syncLastAt: '2026-12-08 10:00'
  };
  const merged = mergeStoreSettings(existing, {
    shopName: 'New Shop', phone: '03001234567', currency: 'PKR', taxRate: 5
  });
  assert.equal(merged.shopName, 'New Shop');
  assert.equal(merged.cloudServerUrl, existing.cloudServerUrl);
  assert.equal(merged.cloudToken, existing.cloudToken);
  assert.equal(merged.cloudStoreId, existing.cloudStoreId);
  assert.equal(merged.syncLastAt, existing.syncLastAt);
  assert.equal(merged.id, 'main');
});

test('submitted settings override old values without discarding unrelated future settings', () => {
  const merged = mergeStoreSettings({ id: 'main', shopName: 'Old', futureFlag: true }, { shopName: 'Updated' });
  assert.deepEqual(merged, { id: 'main', shopName: 'Updated', futureFlag: true });
});
