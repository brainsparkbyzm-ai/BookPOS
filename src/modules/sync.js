const APP_STORES = ['books','sales','expenses','purchases','customers','suppliers','settings','audit','returns','ledger','accounts','journalEntries','users'];
const APPEND_ONLY = new Set(['sales','expenses','purchases','audit','returns','ledger','journalEntries']);
const jsonEqual = (a,b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Device-specific sync credentials are never copied to the remote snapshot.
export function sanitiseSnapshot(snapshot) {
  if (!snapshot || snapshot.app !== 'BookPOS' || !snapshot.data || typeof snapshot.data !== 'object') throw new Error('Invalid BookPOS sync snapshot');
  const clone = JSON.parse(JSON.stringify(snapshot));
  clone.schema = 4;
  delete clone.data.syncMeta;
  clone.data.settings = (clone.data.settings || []).map(row => {
    const { cloudToken, ...safe } = row;
    return safe;
  });
  return clone;
}

function isDefaultSettings(row) {
  return Boolean(row && row.id === 'main' && (row.shopName || 'My Book Store') === 'My Book Store' && !row.address && !row.phone && (row.currency || 'PKR') === 'PKR' && Number(row.taxRate || 0) === 0);
}

function rowTime(row) { return String(row?.updatedAt || row?.createdAt || row?.date || ''); }
function mergeStore(store, localRows, remoteRows, baseRows, conflicts) {
  const local = new Map((localRows || []).map(row => [String(row.id), row]));
  const remote = new Map((remoteRows || []).map(row => [String(row.id), row]));
  const base = new Map((baseRows || []).map(row => [String(row.id), row]));
  const ids = new Set([...local.keys(), ...remote.keys(), ...base.keys()]);
  const merged = [];
  for (const id of ids) {
    const l = local.get(id), r = remote.get(id), b = base.get(id);
    if (!l && !r) continue;
    if (!l) {
      if (b && !jsonEqual(r, b)) { conflicts.push(`${store}/${id}: remote changed while local deleted`); merged.push(r); }
      else if (!b) merged.push(r);
      continue;
    }
    if (!r) {
      if (b && !jsonEqual(l, b)) { conflicts.push(`${store}/${id}: local changed while remote deleted`); merged.push(l); }
      else if (!b) merged.push(l);
      continue;
    }
    if (jsonEqual(l, r)) { merged.push(l); continue; }
    if (APPEND_ONLY.has(store)) { conflicts.push(`${store}/${id}: duplicate transaction ID has different content`); merged.push(l); continue; }
    if (!b) {
      if (store === 'settings' && isDefaultSettings(l)) { merged.push(r); continue; }
      if (store === 'settings' && isDefaultSettings(r)) { merged.push(l); continue; }
      conflicts.push(`${store}/${id}: same new ID exists on both devices`); merged.push(l); continue;
    }
    const localChanged = !jsonEqual(l, b), remoteChanged = !jsonEqual(r, b);
    if (localChanged && remoteChanged) { conflicts.push(`${store}/${id}: both devices changed this record`); merged.push(l); }
    else merged.push(localChanged ? l : r);
  }
  return merged;
}

export function mergeSnapshots(localSnapshot, remoteSnapshot, baseSnapshot) {
  const local = sanitiseSnapshot(localSnapshot);
  const remote = sanitiseSnapshot(remoteSnapshot);
  const base = baseSnapshot ? sanitiseSnapshot(baseSnapshot) : null;
  const conflicts = [], data = {};
  for (const store of APP_STORES) data[store] = mergeStore(store, local?.data?.[store], remote?.data?.[store], base?.data?.[store], conflicts);
  const usernames = new Map();
  for (const user of data.users || []) {
    const username = String(user.username || '').trim().toLowerCase();
    if (!username) continue;
    const existing = usernames.get(username);
    if (existing && existing !== user.id) conflicts.push(`users/${username}: the same username exists on both devices with different user IDs`);
    else usernames.set(username, user.id);
  }
  if (conflicts.length) throw new Error(`Sync conflict: ${conflicts.slice(0, 8).join('; ')}. No changes were applied. Back up both devices and resolve the records first.`);
  return { app: 'BookPOS', schema: 4, exportedAt: new Date().toISOString(), data };
}

export async function syncWithServer({ serverUrl, token, storeId, localSnapshot, baseSnapshot, applySnapshot }) {
  if (!serverUrl || !token || !storeId) throw new Error('Enter a sync server URL, access token and store ID in Settings.');
  const base = serverUrl.replace(/\/+$/, '');
  if (!/^https:\/\//i.test(base) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base)) throw new Error('Cloud sync requires HTTPS. HTTP is allowed only for localhost testing.');
  const url = `${base}/api/bookpos/snapshot/${encodeURIComponent(storeId)}`;
  const safeLocal = sanitiseSnapshot(localSnapshot);
  const safeBase = baseSnapshot ? sanitiseSnapshot(baseSnapshot) : null;
  const headers = { Authorization: `Bearer ${token}` };
  const response = await fetch(url, { headers });
  if (response.status === 404) {
    const create = await fetch(url, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': '*' }, body: JSON.stringify({ snapshot: safeLocal }) });
    if (!create.ok) { let detail=''; try { const problem=await create.json(); detail=problem?.error || ''; } catch {} throw new Error(`Could not create cloud snapshot (${create.status})${detail ? ': '+detail : ''}`); }
    const result = await create.json();
    await applySnapshot(safeLocal);
    return { revision: result.revision, created: true };
  }
  if (!response.ok) throw new Error(`Could not read cloud snapshot (${response.status}).`);
  const remoteEnvelope = await response.json();
  const merged = mergeSnapshots(safeLocal, remoteEnvelope.snapshot, safeBase);
  const write = await fetch(url, { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': remoteEnvelope.revision }, body: JSON.stringify({ snapshot: merged }) });
  if (write.status === 409) throw new Error('Cloud data changed during sync. Retry Sync now to merge the latest snapshot.');
  if (!write.ok) throw new Error(`Could not save merged cloud snapshot (${write.status}).`);
  const result = await write.json();
  await applySnapshot(merged);
  return { revision: result.revision, created: false };
}
