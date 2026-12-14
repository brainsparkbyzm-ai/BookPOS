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

test('native release version bump updates the visible app title and PWA cache key', () => {
  const script = read('scripts/set-release-version.mjs');
  assert.ok(script.includes('<title>BookPOS v${version} — Smart Bookstore System</title>'));
  assert.ok(script.includes("bookpos-v${version.replaceAll('.', '')}"));
  const workflow = read('.github/workflows/package-apps.yml');
  assert.equal(workflow.split('node scripts/set-release-version.mjs').length - 1, 2);
});

test('GitHub Pages tests run before the workflow rotates the service-worker cache key', () => {
  const workflow = read('.github/workflows/deploy-pages.yml');
  assert.ok(workflow.indexOf('run: npm test') < workflow.indexOf('Rotate the service-worker cache for this deployment'));
  assert.ok(workflow.indexOf('Rotate the service-worker cache for this deployment') < workflow.indexOf('Build GitHub Pages production site'));
});

test('official downloads page keeps Windows release and Android preview/signing status separate', () => {
  const page = read('public/download.html');
  const script = read('public/download.js');
  assert.ok(page.includes('<script src="./download.js" defer></script>'));
  assert.ok(page.toLowerCase().includes('debug-signed'));
  assert.ok(page.includes('Android signing setup guide'));
  assert.ok(page.includes('BookPOS-Windows-Setup.exe'));
  assert.ok(page.includes('BookPOS-Windows-Portable.exe'));
  assert.ok(script.includes('releases?per_page=20'));
  assert.ok(script.includes('actions/workflows/package-apps.yml'));
  assert.ok(script.includes('dataset.signed'));
});

test('official downloads use a moving latest-release URL and contain valid closing markup', () => {
  const page = read('public/download.html');
  const script = read('public/download.js');
  assert.ok(page.includes('/releases/latest/download/BookPOS-Windows-Setup.exe'));
  assert.ok(page.includes('/releases/latest/download/BookPOS-Windows-Portable.exe'));
  assert.equal(page.includes('v1.2.44'), false);
  assert.equal(page.includes('v1.2.55'), false);
  assert.equal(page.includes('\\nt>\\n'), false);
  assert.ok(script.includes("document.title='BookPOS '+release.tag_name"));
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
