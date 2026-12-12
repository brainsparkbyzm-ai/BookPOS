import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const root = new URL('..', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('backup export reads every store in one readonly transaction for a consistent snapshot', () => {
  const db = read('src/modules/db.js');
  assert.match(db, /export async function exportAll\(\)[\s\S]*?db\.transaction\(STORES, 'readonly'\)/);
  assert.match(db, /export async function clearAll\(\)[\s\S]*?db\.transaction\(STORES, 'readwrite'\)/);
});

test('restore and erase trigger a pre-change backup before replacing/deleting records', () => {
  const main = read('src/main.js');
  const restoreStart = main.indexOf("document.querySelector('#restore').onchange");
  const wipeStart = main.indexOf("document.querySelector('#wipe').onclick");
  assert.ok(restoreStart >= 0 && wipeStart > restoreStart);
  const restore = main.slice(restoreStart, wipeStart);
  assert.ok(restore.indexOf('download(') < restore.indexOf('await importAll(incoming)'));
  const printerStart = main.indexOf("document.querySelector('#connectPrinter').onclick");
  const wipe = main.slice(wipeStart, printerStart);
  assert.ok(wipe.indexOf('download(') < wipe.indexOf('await clearAll()'));
  assert.match(main, /importAll,clearAll,/);
});

test('USB printer cleans up failed connections and detects short transfers', () => {
  const printer = read('src/modules/thermal-printer.js');
  assert.match(printer, /catch \(error\) \{[\s\S]*?releaseInterface\(claimedInterface\)[\s\S]*?device\.close\(\)/);
  assert.match(printer, /result\.bytesWritten !== bytes\.byteLength/);
});

test('cloud deployment includes Docker persistence and automatic HTTPS reverse proxy', () => {
  const compose = read('sync-server/docker-compose.yml');
  const caddy = read('sync-server/Caddyfile');
  const dockerfile = read('sync-server/Dockerfile');
  const deploy = read('sync-server/DEPLOYMENT.md');
  assert.match(compose, /bookpos_sync_data:\/data/);
  assert.match(compose, /443:443/);
  assert.match(compose, /BOOKPOS_SYNC_TOKENS_JSON/);
  assert.match(caddy, /reverse_proxy sync:8787/);
  assert.match(dockerfile, /USER node/);
  assert.match(deploy, /automatic HTTPS/);
});
