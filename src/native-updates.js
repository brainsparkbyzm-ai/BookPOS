import packageInfo from '../package.json';

const CURRENT_VERSION = packageInfo.version;
const RELEASE_API = 'https://api.github.com/repos/brainsparkbyzm-ai/BookPOS/releases/latest';
const DOWNLOAD_PAGE = 'https://brainsparkbyzm-ai.github.io/BookPOS/download.html';
const CHECK_KEY = 'bookpos.nativeUpdateCheckDate';

function compareVersions(left, right) {
  const a = String(left).replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10) || 0);
  const b = String(right).replace(/^v/i, '').split('.').map(part => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const difference = (a[index] || 0) - (b[index] || 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

function showUpdateNotice(version) {
  if (document.getElementById('bookposNativeUpdateNotice')) return;
  const notice = document.createElement('aside');
  notice.id = 'bookposNativeUpdateNotice';
  notice.setAttribute('role', 'status');
  notice.style.cssText = 'position:fixed;z-index:100001;left:14px;right:14px;bottom:14px;max-width:620px;margin:0 auto;padding:16px;border:1px solid #aac8b8;border-radius:16px;background:#fff;color:#192c2a;box-shadow:0 10px 34px rgba(0,0,0,.2);font:14px/1.45 system-ui,sans-serif;display:flex;align-items:center;justify-content:space-between;gap:14px;';
  const content = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = 'BookPOS update available';
  title.style.display = 'block';
  const detail = document.createElement('span');
  detail.textContent = 'Version ' + version + ' is ready to download.';
  content.append(title, detail);
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = 'Get update';
  button.style.cssText = 'border:0;border-radius:10px;padding:11px 14px;background:#192c2a;color:#fff;font-weight:700;white-space:nowrap;';
  button.addEventListener('click', () => { window.location.href = DOWNLOAD_PAGE; });
  notice.append(content, button);
  document.body.append(notice);
}

async function checkForNativeUpdate() {
  const today = new Date().toISOString().slice(0, 10);
  try {
    const response = await fetch(RELEASE_API, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json' }
    });
    if (!response.ok) throw new Error('Release service returned HTTP ' + response.status);
    const release = await response.json();
    if (!release || release.draft || release.prerelease || !release.tag_name) return;
    const latestVersion = release.tag_name.replace(/^v/i, '');
    if (compareVersions(latestVersion, CURRENT_VERSION) > 0) showUpdateNotice(latestVersion);
    localStorage.setItem(CHECK_KEY, today);
  } catch (error) {
    console.info('BookPOS update check skipped:', error.message);
  }
}

if (window.Capacitor?.isNativePlatform?.()) {
  const checkedToday = localStorage.getItem(CHECK_KEY) === new Date().toISOString().slice(0, 10);
  if (!checkedToday) {
    window.addEventListener('load', () => {
      window.setTimeout(checkForNativeUpdate, 2500);
    }, { once: true });
  }
}
