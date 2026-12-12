import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'src', 'main.js'), 'utf8');
const sw = readFileSync(join(root, 'public', 'sw.js'), 'utf8');

test('sidebar navigation has a real async go() route handler', () => {
  assert.match(main, /async function go\(nextView\)/);
  assert.match(main, /document\.querySelector\('#app'\)\.onclick=event=>\{const button=event\.target\.closest\('\[data-view\]'\)/);
  assert.match(main, /go\(button\.dataset\.view\)/);
});

test('navigation accepts every rendered section and rejects unknown destinations', () => {
  const match = main.match(/const allowedViews=new Set\(\[([^\]]+)\]\)/);
  assert.ok(match, 'allowed route list exists');
  const routes = [...match[1].matchAll(/'([^']+)'/g)].map(x => x[1]);
  for (const route of ['dashboard','pos','sales','returns','books','customers','suppliers','purchases','expenses','reports','settings','ledger','accounting','users']) {
    assert.ok(routes.includes(route), `missing route ${route}`);
  }
  assert.match(main, /if\(!allowedViews\.has\(nextView\)\)return/);
});

test('route changes stop active camera sessions, refresh data and render target page', () => {
  assert.match(main, /stopPosCameraScanner\(\);\s*stopInventoryCameraScanner\(\);\s*await refresh\(\);[\s\S]*?view=nextView;\s*render\(\);/);
});

test('service worker cache is bumped for the navigation repair', () => {
  assert.match(sw, /bookpos-v128/);
});
