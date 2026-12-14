import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const read = path => readFileSync(join(root, path), 'utf8');

test('mobile viewport supports safe areas without disabling user zoom', () => {
  const index = read('index.html');
  assert.match(index, /name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"/);
  assert.doesNotMatch(index, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
});

test('responsive layout covers phone, small phone, tablet and desktop widths', () => {
  const css = read('src/style.css');
  for (const breakpoint of ['max-width:1100px','max-width:900px','max-width:760px','max-width:600px','max-width:420px','max-width:360px']) {
    assert.ok(css.includes(breakpoint), breakpoint);
  }
  assert.ok(css.includes('.form,.user-create-form{grid-template-columns:minmax(0,1fr)}'));
  assert.ok(css.includes('.settings-grid,.advanced-settings-grid,.columns{grid-template-columns:minmax(0,1fr)}'));
  assert.match(css, /env\(safe-area-inset-top/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /\.table-wrap\{[^}]*overflow-x:auto/);
  assert.match(css, /min-height:44px!important/);
  assert.match(css, /font-size:16px!important/);
  assert.match(css, /\.checkout-button/);
});

test('native scrollbars remain available and do not disappear globally', () => {
  const css = read('src/style.css');
  assert.match(css, /scrollbar-width:thin/);
  assert.match(css, /::-webkit-scrollbar\{display:block/);
  assert.doesNotMatch(css, /scrollbar-width:\s*none\s*!important|::-webkit-scrollbar\s*\{\s*display:\s*none/);
});

test('PWA entry page includes a CSP fallback without weakening script policy', () => {
  const index = read('index.html');
  assert.match(index, /http-equiv="Content-Security-Policy"/);
  assert.match(index, /script-src 'self' blob: 'wasm-unsafe-eval'/);
  assert.match(index, /object-src 'none'/);
  assert.match(index, /connect-src 'self' https:/);
  const policy = index.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)?.[1] || '';
  const scriptPolicy = policy.split(';').map(value => value.trim()).find(value => value.startsWith('script-src')) || '';
  const scriptTokens = scriptPolicy.split(/\s+/).slice(1);
  assert.equal(scriptTokens.includes("'unsafe-inline'"), false);
  assert.equal(scriptTokens.includes("'unsafe-eval'"), false);
});

test('Vercel deployment applies security headers and keeps the receipt popup opener', () => {
  const config = JSON.parse(read('vercel.json'));
  const entries = config.headers.flatMap(rule => rule.headers);
  const values = new Map(entries.map(item => [item.key.toLowerCase(), item.value]));
  for (const name of ['content-security-policy','x-content-type-options','referrer-policy','x-frame-options','permissions-policy','strict-transport-security']) {
    assert.ok(values.has(name), name);
  }
  assert.match(values.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.equal(values.get('cross-origin-opener-policy'), 'same-origin-allow-popups');
  assert.match(values.get('permissions-policy'), /camera=\(self\)/);
  assert.match(values.get('permissions-policy'), /usb=\(self\)/);
});

test('Capacitor config targets the local bundled app and uses HTTPS origin scheme', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.appId, 'com.bookpos.store');
  assert.equal(config.webDir, 'dist');
  assert.equal(config.server.androidScheme, 'https');
});

test('Electron main process retains isolation, sandbox and navigation controls', () => {
  const electron = read('electron/main.cjs');
  assert.match(electron, /contextIsolation:\s*true/);
  assert.match(electron, /nodeIntegration:\s*false/);
  assert.match(electron, /sandbox:\s*true/);
  assert.match(electron, /webSecurity:\s*true/);
  assert.match(electron, /path\.relative\(DIST_DIR, filePath\)/);
  assert.match(electron, /setWindowOpenHandler/);
  assert.match(electron, /will-navigate/);
});

test('release package workflows use one permanent signing secret set and blocking tests', () => {
  const direct = read('.github/workflows/package-apps.yml');
  const play = read('.github/workflows/google-play-release.yml');
  const pages = read('.github/workflows/deploy-pages.yml');
  for (const workflow of [direct, play, pages]) {
    const testSteps = [...workflow.matchAll(/- name: Run automated tests[^\n]*\n([\s\S]*?)(?=\n      - name:|$)/g)];
    assert.ok(testSteps.length > 0, 'automated test step exists');
    for (const step of testSteps) {
      assert.doesNotMatch(step[1], /continue-on-error:\\s*true/);
      assert.match(step[1], /run: npm test/);
    }
  }
  for (const name of ['BOOKPOS_ANDROID_KEYSTORE_BASE64','BOOKPOS_ANDROID_STORE_PASSWORD','BOOKPOS_ANDROID_KEY_ALIAS','BOOKPOS_ANDROID_KEY_PASSWORD']) {
    assert.ok(direct.includes(name), 'direct APK secret: ' + name);
    assert.ok(play.includes(name), 'Play AAB secret: ' + name);
  }
  assert.match(direct, /@capacitor\/android@9\.2\.0/);
  assert.match(play, /@capacitor\/android@9\.2\.0/);
  assert.ok(play.includes('default: "1.2.61"'));
  assert.ok(play.includes('default: 1002061'));
  assert.ok(play.includes('bookpos-maven-mirror.init.gradle'));
  assert.ok(play.includes('--init-script "$RUNNER_TEMP/bookpos-maven-mirror.init.gradle" bundleRelease'));

  assert.match(direct, /electron@45\.7\.0/);
  assert.match(direct, /electron-builder@26\.18\.0/);
  const releaseStart = direct.indexOf('      - name: Publish GitHub Release');
  const signedAndroidStart = direct.indexOf('      - name: Publish signed Android direct-download APK');
  const playReleaseStart = direct.indexOf('      - name: Publish Play Store App Bundle');
  assert.ok(releaseStart >= 0 && signedAndroidStart > releaseStart && playReleaseStart > signedAndroidStart);
  const windowsRelease = direct.slice(releaseStart, signedAndroidStart);
  assert.doesNotMatch(windowsRelease, /BookPOS-Android/);
  const signedAndroid = direct.slice(signedAndroidStart, playReleaseStart);
  assert.match(signedAndroid, /if: \${{ needs\.android-apk\.outputs\.build_mode == 'signed-release' }}/);
  assert.match(direct, /Android preview APK is debug-signed and is intentionally excluded from public GitHub Releases/);
});

test('pull request CI builds Android and Windows preview packages after web quality gates', () => {
  const workflow = read('.github/workflows/verify-app-packaging.yml');
  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /web-quality:/);
  assert.match(workflow, /android-preview:[\s\S]*needs: web-quality/);
  assert.match(workflow, /windows-preview:[\s\S]*needs: web-quality/);
  assert.match(workflow, /assembleDebug/);
  assert.match(workflow, /electron-builder --win nsis portable/);
  assert.match(workflow, /upload-artifact@v4/);
});

test('repository ignores local signing secrets and generated native release outputs', () => {
  const gitignore = read('.gitignore');
  for (const entry of ['*.jks','*.keystore','*.p12','*.pfx','*.mobileprovision','local.properties','keystore.properties','key.properties','release/','android-dist/']) {
    assert.ok(gitignore.includes(entry), entry);
  }
});

test('app packaging quality gate audits locked npm dependencies before packaging', () => {
  const workflow = read('.github/workflows/verify-app-packaging.yml');
  assert.match(workflow, /npm audit --audit-level=high/);
  assert.ok(workflow.indexOf('npm ci') < workflow.indexOf('npm audit --audit-level=high'));
  assert.ok(workflow.indexOf('npm audit --audit-level=high') < workflow.indexOf('Run all automated tests'));
});
