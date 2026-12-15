import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(join(root, 'src', 'main.js'), 'utf8');
const scanner = readFileSync(join(root, 'src', 'modules', 'scanner.js'), 'utf8');
const css = readFileSync(join(root, 'src', 'style.css'), 'utf8');

test('all scanner entry points pass through the explicit camera confirmation popup', () => {
  assert.match(main, /function mountBarcodeCamera\([\s\S]*?showCameraPermissionPrompt\(scope,/);
  assert.match(main, /startPosCameraScanner[\s\S]*?mountBarcodeCamera\(\{area,scope:'pos'/);
  assert.match(main, /startInventoryLookupScanner[\s\S]*?mountBarcodeCamera\(\{area,scope:'inventory'/);
  assert.match(main, /startInventoryEntryScanner[\s\S]*?mountBarcodeCamera\(\{area,scope:'inventory'/);
});

test('permission popup checks browser camera permission state when supported', () => {
  assert.match(main, /navigator\.permissions\.query\(\{name:'camera'\}\)/);
  assert.match(main, /CAMERA ACCESS IS ON/);
  assert.match(main, /CAMERA ACCESS NOT YET ALLOWED/);
  assert.match(main, /CAMERA ACCESS IS BLOCKED/);
});

test('permission popup provides explicit allow and keep-camera-off choices', () => {
  assert.match(main, /id="cameraPermissionAllow"/);
  assert.match(main, /Allow camera/);
  assert.match(main, /id="cameraPermissionCancel"/);
  assert.match(main, /Keep camera OFF/);
  assert.match(main, /finish\(false\)/);
  assert.match(main, /onAllow\?\.\(\)/);
});

test('permission popup explains how to unblock camera in Chrome site settings', () => {
  assert.match(main, /Site settings/);
  assert.match(main, /Camera/);
  assert.match(main, /chrome:\/\/settings\/content\/siteDetails\?site=/);
  assert.match(scanner, /site controls icon beside the address bar/);
});

test('permission popup is accessible and can be dismissed by Escape or backdrop', () => {
  assert.match(main, /role="dialog" aria-modal="true"/);
  assert.match(main, /event\.key==='Escape'/);
  assert.match(main, /event\.target===overlay/);
});

test('permission popup has a responsive high-contrast style', () => {
  assert.match(css, /\.camera-permission-overlay/);
  assert.match(css, /\.camera-permission-dialog/);
  assert.match(css, /\.camera-permission-actions/);
  assert.match(css, /@media\s*\(max-width:\s*520px\)/);
});
