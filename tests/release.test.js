import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('..', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');

test('release metadata and service-worker cache agree with package.json', () => {
  const version = JSON.parse(read('package.json')).version;
  const cacheVersion = version.replaceAll('.', '');
  assert.ok(read('index.html').includes('BookPOS v' + version));
  assert.match(read('manifest.webmanifest'), /BookPOS/);
  assert.match(read('public/sw.js'), new RegExp('bookpos-v' + cacheVersion));
});

test('Vite build splits scanner and barcode libraries into separate chunks', () => {
  const config = read('vite.config.js');
  assert.match(config, /manualChunks/);
  assert.match(config, /barcode-scanner/);
  assert.match(config, /qr-code/);
  assert.match(config, /barcode-labels/);
});


test('sales history supports receipt reprints and Settings stores receipt paper width', () => {
  assert.match(read('src/main.js'), /data-print-sale/);
  assert.match(read('src/main.js'), /name="receiptWidth"/);
  assert.match(read('src/main.js'), /Number\(d\.receiptWidth\)===80\?80:58/);
});


test('session guard enforces inactivity timeout and route access rechecks the active user', () => {
  const auth = read('src/modules/auth.js');
  const main = read('src/main.js');
  assert.match(auth, /SESSION_IDLE_TIMEOUT_MS = 30 \* 60 \* 1000/);
  assert.match(auth, /lastActivityAt/);
  assert.match(main, /installSessionGuard/);
  assert.match(main, /const latestUser=state\.users\.find/);
});


test('WebUSB device chooser is restricted to USB printer-class devices', () => {
  assert.match(read('src/modules/thermal-printer.js'), /requestDevice\(\{ filters: \[\{ classCode: 7 \}\] \}\)/);
});
