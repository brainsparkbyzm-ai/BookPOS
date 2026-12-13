import { readFileSync, writeFileSync } from 'node:fs';

const packageJson = JSON.parse(readFileSync('package.json', 'utf8'));
const version = String(packageJson.version || '');
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Invalid BookPOS release version: ${version}`);
}

const indexPath = 'index.html';
const indexHtml = readFileSync(indexPath, 'utf8');
const titlePattern = /<title>BookPOS v[^<]*<\/title>/g;
const titleMatches = indexHtml.match(titlePattern) || [];
if (titleMatches.length !== 1) {
  throw new Error('Expected exactly one BookPOS version title in index.html');
}
const nextIndex = indexHtml.replace(
  titlePattern,
  `<title>BookPOS v${version} — Smart Bookstore System</title>`
);

const cachePath = 'public/sw.js';
const serviceWorker = readFileSync(cachePath, 'utf8');
const cachePattern = /const CACHE = 'bookpos-[^']+';/g;
const cacheMatches = serviceWorker.match(cachePattern) || [];
if (cacheMatches.length !== 1) {
  throw new Error('Expected exactly one BookPOS service-worker cache key');
}
const cacheName = `bookpos-v${version.replaceAll('.', '')}`;
const nextServiceWorker = serviceWorker.replace(cachePattern, `const CACHE = '${cacheName}';`);

writeFileSync(indexPath, nextIndex);
writeFileSync(cachePath, nextServiceWorker);
console.log(`BookPOS release metadata synchronized: version=${version}, PWA cache=${cacheName}`);
