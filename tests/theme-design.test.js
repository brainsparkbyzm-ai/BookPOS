import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const main=readFileSync(join(root,'src','main.js'),'utf8');
const css=readFileSync(join(root,'src','style.css'),'utf8');
const theme=readFileSync(join(root,'src','theme.js'),'utf8');
const index=readFileSync(join(root,'index.html'),'utf8');
const manifest=readFileSync(join(root,'manifest.webmanifest'),'utf8');

test('BookPOS uses the approved Inter, teal, navy and amber design tokens',()=>{
  for(const token of [
    '--bg: #F4F6FA','--surface: #FFFFFF','--surface-2: #F8FAFC',
    '--border: #E2E8F0','--text: #0F172A','--text-muted: #64748B',
    '--primary: #0D9488','--primary-hover: #0F766E',
    '--primary-soft: #CCFBF1','--accent: #F59E0B',
    '--sidebar-bg: #0F172A','--sidebar-active-text: #5EEAD4'
  ]) assert.ok(css.includes(token),token);
  assert.match(css,/family=Inter:wght@400;500;600;700&display=swap/);
  assert.ok(css.includes('--shadow-sm: 0 1px 2px rgba(15,23,42,.06)'));
  assert.ok(css.includes('--shadow-md: 0 4px 16px rgba(15,23,42,.08)'));
  assert.ok(css.includes('--shadow-lg: 0 20px 48px rgba(15,23,42,.18)'));
});

test('dark theme defines required surfaces and safely persists the preference',()=>{
  for(const token of ['--bg: #0B1220','--surface: #111A2E','--surface-2: #16213A','--border: #24314D','--text: #E5E7EB','--text-muted: #94A3B8']) assert.ok(css.includes(token),token);
  assert.ok(css.includes('[data-theme="dark"]'));
  assert.ok(css.includes('@media (prefers-color-scheme: dark)'));
  assert.ok(main.includes("import './theme.js';"));
  assert.ok(main.includes('data-theme-toggle'));
  assert.ok(theme.includes("localStorage.getItem('bookpos.theme')"));
  assert.ok(theme.includes("localStorage.setItem('bookpos.theme', next)"));
  assert.ok(theme.includes('root.dataset.theme = next'));
  assert.ok(theme.includes('catch {}'));
});

test('Dashboard welcome banner contains quick actions and retains its overview modules',()=>{
  const start=main.indexOf('function dashboard(){');
  const end=main.indexOf('function ',start+20);
  const page=main.slice(start,end);
  assert.ok(start>=0&&end>start);
  const welcomeStart=page.indexOf('dashboard-clean-welcome');
  const overviewStart=page.indexOf('dashboard-overview-grid');
  const welcome=page.slice(welcomeStart,overviewStart);
  for(const item of ['YOUR STORE AT A GLANCE','Start a Sale','Add Product','dashboard-start-sale','dashboard-add-product']) assert.ok(welcome.includes(item),item);
  for(const item of ['Returns & Refunds','Recent Billing Transactions','Sales overview','Low stock alerts','Financial summary','Sales today','Transactions today']) assert.ok(page.includes(item),item);
  assert.ok(page.includes('const recent=[...state.sales]'));
  assert.ok(page.includes('salesTable(recent)'));
  assert.ok(page.includes('bindOverviewReturns()'));
});

test('Global product search routes to POS or inventory search',()=>{
  assert.match(main,/id="globalSearch"/);
  assert.match(main,/globalSearch\?\.addEventListener\('keydown'/);
  assert.match(main,/dispatchEvent\(new Event\('input'/);
});

test('Inventory, checkout and Settings retain existing screens and controls',()=>{
  for(const selector of ['inventory-summary','inventory-panel','pos-intro','pos-product-searchbar','pos-cart-panel','settings-grid','settings-profile','settings-backup']) assert.ok(main.includes(selector),selector);
  for(const id of ['find','cam','finish','search','storeLogoFile','backup','secureBackup','restore','syncNow','connectPrinter']) assert.ok(main.includes('id="'+id+'"'),id);
});

test('PWA browser and installed app use the new teal light theme defaults',()=>{
  assert.match(index,/theme-color" content="#0D9488"/);
  assert.match(index,/color-scheme" content="light dark"/);
  assert.match(manifest,/"theme_color": "#0D9488"/);
  assert.match(manifest,/"background_color": "#F4F6FA"/);
});

test('All app modules use shared component styles and accessibility states',()=>{
  for(const selector of ['dashboard-overview-grid','dashboard-insights-panel','dashboard-financial-summary','pos-cart-panel','inventory-panel','people-card','supplier-workspace-panel','report-filter-panel','settings-profile','camera-permission-dialog']) assert.ok(css.includes(selector),selector);
  assert.match(css,/:focus-visible/);
  assert.match(css,/prefers-reduced-motion:\s*reduce/);
  assert.match(css,/scrollbar-width:\s*thin/);
  assert.match(css,/@media \(max-width: 767px\)/);
  assert.match(css,/@media \(max-width: 1199px\)/);
});

test('Desktop navigation stays open while mobile navigation remains a drawer',()=>{
  assert.ok(main.includes('sidebarOpen=window.innerWidth>760'));
  for(const label of ['MAIN','SALES','STOCK & PEOPLE','FINANCE','ADMIN']) assert.ok(main.includes('>'+label+'</div>'),label);
  assert.ok(main.includes('theme-toggle'));
});
