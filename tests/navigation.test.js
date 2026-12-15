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

test('Returns & Refunds is visible in role-aware sidebar navigation', () => {
  assert.match(main, /navItem\('returns','↩','Returns & Refunds'\)/);
  assert.match(main, /'returns','Returns & Refunds'/);
});

test('route changes stop scanners, refresh records and re-check access before rendering', () => {
  const start = main.indexOf('async function go(nextView){');
  const end = main.indexOf('function card(', start);
  const route = main.slice(start, end);
  assert.ok(start >= 0 && end > start);
  assert.ok(route.indexOf('stopPosCameraScanner();') >= 0);
  assert.ok(route.indexOf('stopInventoryCameraScanner();') > route.indexOf('stopPosCameraScanner();'));
  assert.ok(route.indexOf('await refresh();') > route.indexOf('stopInventoryCameraScanner();'));
  assert.ok(route.includes('state.users.find(user=>user.id===currentUser.id&&user.active!==false)'));
  assert.ok(route.includes('if(!canAccessView(currentUser,nextView))'));
  assert.ok(route.includes('view=nextView;') && route.includes('sidebarOpen=window.innerWidth>760;') && route.includes('render();'));
});

test('service worker cache version matches the current package version', () => {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const cacheVersion = pkg.version.replaceAll('.', '');
  assert.match(sw, new RegExp('bookpos-v' + cacheVersion));
});
