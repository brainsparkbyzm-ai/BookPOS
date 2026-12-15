const root = document.documentElement;

let storedTheme = '';
try {
  storedTheme = localStorage.getItem('bookpos.theme') || '';
} catch {}

if (storedTheme === 'light' || storedTheme === 'dark') {
  root.dataset.theme = storedTheme;
}

document.addEventListener('click', (event) => {
  const toggle = event.target.closest('[data-theme-toggle]');
  if (!toggle) return;

  const followsDarkMode = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  const current = root.dataset.theme || (followsDarkMode ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';

  root.dataset.theme = next;
  try {
    localStorage.setItem('bookpos.theme', next);
  } catch {}
});
