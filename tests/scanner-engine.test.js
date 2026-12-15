import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scanner = readFileSync(join(root, 'src', 'modules', 'scanner.js'), 'utf8');
const main = readFileSync(join(root, 'src', 'main.js'), 'utf8');
const css = readFileSync(join(root, 'src', 'style.css'), 'utf8');

test('camera libraries are loaded statically before the user clicks scan', () => {
  assert.match(scanner, /import\s+\{\s*BrowserMultiFormatReader\s*\}\s+from\s+'@zxing\/browser'/);
  assert.match(scanner, /import\s+\{\s*BarcodeFormat,\s*DecodeHintType\s*\}\s+from\s+'@zxing\/library'/);
  assert.doesNotMatch(scanner, /await\s+Promise\.all\(\s*\[\s*import\(/);
});

test('camera stream has multiple compatible capture fallbacks and waits for real frames', () => {
  assert.match(scanner, /navigator\.mediaDevices\.getUserMedia\(constraint\)/);
  assert.match(scanner, /width:\s*\{\s*ideal:\s*1280\s*\}/);
  assert.match(scanner, /width:\s*\{\s*ideal:\s*640\s*\}/);
  assert.match(scanner, /video: Object\.keys\(mobileFacing\)\.length \? \{ \.\.\.mobileFacing \} : true/);
  assert.match(scanner, /video.readyState >= 2/);
});

test('ZXing reader receives the correct options object and decodes a live video element', () => {
  assert.match(scanner, /new BrowserMultiFormatReader\(buildHints\(\),\s*\{[\s\S]*delayBetweenScanAttempts:\s*80[\s\S]*delayBetweenScanSuccess:\s*100/);
  assert.match(scanner, /reader\.decodeFromVideoElement\(video,/);
});

test('scanner uses optional native BarcodeDetector and keeps ZXing as a fallback', () => {
  assert.match(scanner, /window\.BarcodeDetector/);
  assert.match(scanner, /nativeDetector\.detect\(video\)/);
  assert.match(scanner, /reader\.decodeFromVideoElement/);
});

test('camera UI shows a live scan guide and explicit ready/search/error states', () => {
  assert.match(main, /class="camera-preview"/);
  assert.match(main, /class="scan-guide"/);
  assert.match(main, /onProgress:/);
  assert.match(main, /updateStatus\(message,[\s\S]*?'error'\)/);
  assert.match(css, /\.scan-guide/);
  assert.match(css, /\.scan-status\[data-state="ready"\]/);
});

test('one-shot scanner stops decoder controls even when a barcode arrives before controls resolve', () => {
  assert.match(scanner, /let controlsStopped = false/);
  assert.match(scanner, /if \(controls && !controlsStopped\)/);
  assert.match(scanner, /if \(!active\) \{ stop\(\); return stop; \}/);
});

test('continuous billing scanner rearms after barcode leaves the frame instead of repeating held labels', () => {
  assert.match(scanner, /let scanArmed = true/);
  assert.match(scanner, /lastBarcodeSeenAt >= 900/);
  assert.match(scanner, /if \(!scanArmed\) return/);
  assert.match(scanner, /maybeRearm\(\)/);
});

test('normal no-barcode decoder misses are not shown as camera recovery errors', () => {
  assert.match(scanner, /function normalDecodeMiss\(error\)/);
  assert.match(scanner, /No MultiFormat Readers were able to detect the code/);
});

test('scanner enumerates cameras and supports selecting a specific camera device', () => {
  assert.match(scanner, /navigator\.mediaDevices\.enumerateDevices\(\)/);
  assert.match(scanner, /deviceId: \{ exact: deviceId \}/);
  assert.match(main, /id="\$\{cameraSelectId\}"/);
  assert.match(main, /cameraSelect\.onchange/);
});

test('solid-green camera output produces a diagnostic instead of a misleading decode recovery', () => {
  assert.match(scanner, /function looksLikeSolidGreen/);
  assert.match(scanner, /solid green image/);
});

test('camera preview and controls use a responsive aligned grid', () => {
  assert.match(css, /\.camera-box-enhanced\s*\{[\s\S]*?display:grid/);
  assert.match(css, /grid-template-columns:minmax\(0,1\.55fr\) minmax\(220px,\.85fr\)/);
  assert.match(css, /aspect-ratio:\\s*16\\s*\\/\\s*9/);
  assert.match(css, /@media\\s*\\(max-width:\\s*900px\\)/);
});
