
import QRCode from 'qrcode';
import { extractSupplierBillText } from './modules/ocr.js';
import {all,put,remove,exportAll,importAll,clearAll,resetLocalUserAccountsForRecovery,saveSaleAtomic,saveReturnAtomic,savePurchaseAtomic,savePurchaseBatchAtomic,saveLedgerEntryAtomic,saveExpenseAtomic,ensureAccountingSetup,saveJournalAtomic} from './modules/db.js';
import {id,today,month,esc,money,num,download,csv,calculateBill} from './modules/utils.js';
import {receipt,prepareReceiptWindow,printLabel,normalizeReceiptWebsite} from './modules/print.js';
import {scanWithCamera} from './modules/scanner.js';
import {validateLedgerEntry, ledgerBalance, ledgerTotals} from './modules/ledger.js';
import { financialStatements, DEFAULT_ACCOUNTS, createJournal } from './modules/accounting.js';
import { calculateReportSummary, filterReportRows } from './modules/reports.js';
import { calculatePaymentSettlement } from './modules/payments.js';
import { hashPassword, verifyPassword, createSession, readSession, restoreSession, touchSession, clearSession, canAccessView, ROLE_LABELS, getLoginLockout, recordFailedLogin, clearLoginFailures, SESSION_IDLE_TIMEOUT_MS } from './modules/auth.js';
import { syncWithServer } from './modules/sync.js';
import { normalizeWhatsAppNumber, hasWhatsAppConsent, buildWhatsAppInvoicePayload, buildWhatsAppReminderPayload, sendWhatsAppMessage } from './modules/whatsapp.js';
import { summarizeCustomerAccount, summarizeSupplierAccount, getUnledgeredCustomerReturns } from './modules/people.js';
import { mergeStoreSettings } from './modules/settings.js';
import { encryptBackup, decryptBackup, isEncryptedBackup } from './modules/backup-crypto.js';
import { connectThermalPrinter, thermalPrinterConnected, testThermalPrinter, printThermalReceipt, disconnectThermalPrinter, thermalPrinterSupported } from './modules/thermal-printer.js';
import './style.css';
import './theme.js';

const stores=['books','sales','expenses','purchases','customers','suppliers','settings','audit','returns','ledger','accounts','journalEntries','users','syncMeta'];
let state={},currentUser=null,view='dashboard',cart=[],posScanStop=null,inventoryLookupStop=null,inventoryEntryStop=null,supplierPurchaseStop=null,cartDiscount=0,cartPayment='Cash',cartPaymentStatus='paid',cartAmountPaid=0,cartCashTendered=0,cartCustomer='',sidebarOpen=true,sessionIdleTimer=null,sessionGuardBound=false;
let deferredPwaInstallPrompt=null;
try{const savedSidebarState=localStorage.getItem('bookpos.sidebarOpen');sidebarOpen=savedSidebarState===null?window.innerWidth>760:savedSidebarState==='1';}catch{sidebarOpen=window.innerWidth>760;}
const defaults={id:'main',shopName:'My Book Store',shopSubtitle:'BOOKSTORE',storeLogoDataUrl:'',businessOwner:'',businessRegistration:'',whatsapp:'',address:'',phone:'',storeEmail:'',receiptWebsite:'',receiptSlogan:'Books open doors to new worlds.',returnPolicy:'Items can be returned within 7 days with original receipt.',currency:'PKR',taxRate:0,receiptFooter:'Thank you for shopping with us!',receiptWidth:58};
async function refresh(){for(const s of stores)state[s]=await all(s);if(!state.settings.length){await put('settings',defaults);state.settings=[defaults];}}
const settings=()=>({...defaults,...(state.settings?.[0]||{})});
const fmt=n=>money(n,settings().currency);

function refreshPwaInstallUI(){
 const installed=window.matchMedia?.('(display-mode: standalone)').matches||navigator.standalone===true;
 const buttons=document.querySelectorAll('#installBookPOS');
 const status=document.querySelectorAll('#pwaInstallStatus');
 buttons.forEach(button=>{
  button.disabled=installed||!deferredPwaInstallPrompt;
  button.textContent=installed?'BookPOS is installed':deferredPwaInstallPrompt?'Install BookPOS':'Install BookPOS on this device';
 });
 status.forEach(node=>{
  node.textContent=installed
   ?'BookPOS is installed on this device. New website releases are picked up when the app is reopened.'
   :deferredPwaInstallPrompt
    ?'Ready to install. Chrome will add BookPOS to your home screen or app launcher.'
    :'In Chrome, open the three-dot menu and choose Install BookPOS or Add to Home screen when available.';
 });
}

async function promptPwaInstall(){
 if(!deferredPwaInstallPrompt){
  alert('Install is available from the Chrome menu: Install BookPOS or Add to Home screen.');
  return;
 }
 const promptEvent=deferredPwaInstallPrompt;
 deferredPwaInstallPrompt=null;
 try{
  await promptEvent.prompt();
  const choice=await promptEvent.userChoice;
  if(choice?.outcome==='accepted')deferredPwaInstallPrompt=null;
 }catch(error){console.warn('BookPOS install prompt was not completed:',error);}
 refreshPwaInstallUI();
}

function showPwaUpdateNotice(){
 if(document.querySelector('#bookposPwaUpdateNotice'))return;
 const notice=document.createElement('div');
 notice.id='bookposPwaUpdateNotice';
 notice.setAttribute('role','status');
 notice.style.cssText='position:fixed;z-index:100000;left:16px;right:16px;bottom:16px;max-width:620px;margin:0 auto;padding:14px 16px;border-radius:14px;background:#173D2D;color:#fff;box-shadow:0 8px 28px rgba(0,0,0,.22);display:flex;align-items:center;justify-content:space-between;gap:14px;font:14px system-ui,sans-serif';
 const message=document.createElement('span');
 message.textContent='A new BookPOS version is ready.';
 const button=document.createElement('button');
 button.type='button';
 button.textContent='Update BookPOS';
 button.style.cssText='border:0;border-radius:9px;padding:10px 14px;background:#fff;color:#173D2D;font-weight:700;white-space:nowrap;cursor:pointer';
 button.addEventListener('click',()=>window.location.reload());
 notice.append(message,button);
 document.body.append(notice);
}

function setupPwaInstallAndUpdates(){
 document.addEventListener('click',event=>{if(event.target.closest('#installBookPOS'))void promptPwaInstall();});
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();
  deferredPwaInstallPrompt=event;
  refreshPwaInstallUI();
 });
 window.addEventListener('appinstalled',()=>{
  deferredPwaInstallPrompt=null;
  refreshPwaInstallUI();
 });
 refreshPwaInstallUI();
 if('serviceWorker' in navigator && location.protocol==='https:'){
  let hadController=Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
   if(hadController)showPwaUpdateNotice();
   hadController=true;
  });
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`,{updateViaCache:'none'})
   .then(registration=>registration.update())
   .catch(error=>console.warn('BookPOS offline support could not be enabled:',error));
 }
}
function lockForInactivity(){
 clearTimeout(sessionIdleTimer);sessionIdleTimer=null;clearSession();currentUser=null;cart=[];stopPosCameraScanner();stopInventoryCameraScanner();render();
}
function resetSessionIdleTimer(){
 if(!currentUser)return;
 if(!readSession()||!touchSession()){lockForInactivity();return;}
 clearTimeout(sessionIdleTimer);
 sessionIdleTimer=setTimeout(()=>{if(!readSession())lockForInactivity();else resetSessionIdleTimer();},SESSION_IDLE_TIMEOUT_MS+1000);
}
function installSessionGuard(){
 if(!sessionGuardBound){
  const activity=()=>resetSessionIdleTimer();
  for(const eventName of ['pointerdown','keydown','touchstart','click'])document.addEventListener(eventName,activity,{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&currentUser)resetSessionIdleTimer();});
  sessionGuardBound=true;
 }
 resetSessionIdleTimer();
}
function log(action,detail){put('audit',{id:id('LOG'),date:new Date().toISOString(),action,detail});}
async function appendWhatsAppEvent({eventId,customer,messageType,status,sale,messageId,error}){
 const phoneDigits=normalizeWhatsAppNumber(customer?.whatsapp||'');
 await put('audit',{
  id:id('LOG'),date:new Date().toISOString(),action:'WhatsApp '+status,
  detail:[messageType,customer?.name,sale?.invoice].filter(Boolean).join(' · '),
  channel:'whatsapp-message',eventId,customerId:customer?.id||'',customerName:customer?.name||'',
  messageType,status,invoice:sale?.invoice||'',recipientLast4:phoneDigits.slice(-4),
  messageId:messageId||'',error:String(error||'').slice(0,240),recordedBy:currentUser?.username||''
 });
}
async function appendWhatsAppConsentEvent(customer,status){
 const phoneDigits=normalizeWhatsAppNumber(customer?.whatsapp||'');
 await put('audit',{
  id:id('LOG'),date:new Date().toISOString(),action:'WhatsApp consent '+status,detail:customer?.name||'Customer',
  channel:'whatsapp-consent',customerId:customer?.id||'',customerName:customer?.name||'',
  status,recipientLast4:phoneDigits.slice(-4),recordedBy:currentUser?.username||''
 });
}
async function sendCustomerWhatsAppMessage({customer,messageType,sale,balanceDue}){
 if(!hasWhatsAppConsent(customer)){alert("WhatsApp send blocked: record the customer's explicit permission and a valid international WhatsApp number first.");return;}
 const config=settings();
 let payload;
 try{
  payload=messageType==='invoice'
   ?buildWhatsAppInvoicePayload({sale,customer,store:config,formatMoney:fmt})
   :buildWhatsAppReminderPayload({customer,balanceDue,store:config,formatMoney:fmt});
 }catch(error){alert(error.message);return;}
 if(!config.cloudServerUrl||!config.cloudToken||!config.cloudStoreId){alert('Set the HTTPS sync server URL, Store ID and access token in Settings → Cloud sync first. Meta credentials must stay on the server.');return;}
 const eventId=id('WA');
 try{await appendWhatsAppEvent({eventId,customer,messageType,status:'pending',sale});}
 catch(error){alert('Message was not sent because its audit record could not be saved: '+error.message);return;}
 const accountWasOpen=Boolean(document.querySelector('#personAccountClose'));
 try{
  const result=await sendWhatsAppMessage({
   serverUrl:config.cloudServerUrl,token:config.cloudToken,storeId:config.cloudStoreId,payload
  });
  try{await appendWhatsAppEvent({eventId,customer,messageType,status:'accepted',sale,messageId:result.messageId});}
  catch(error){alert('Meta accepted the message, but BookPOS could not save the final audit result: '+error.message);return;}
  alert('Meta accepted the WhatsApp '+(messageType==='invoice'?'invoice':'due reminder')+' request. Message ID: '+(result.messageId||'not returned'));
 }catch(error){
  try{await appendWhatsAppEvent({eventId,customer,messageType,status:'failed',sale,error:error.message});}
  catch(auditError){alert('WhatsApp send failed: '+error.message+' The failure audit could not be saved: '+auditError.message);return;}
  alert('WhatsApp send failed: '+error.message);
 }finally{
  await refresh();
  if(view==='sales')salesPage();
  else if(view==='customers'){
   peoplePage('customers');
   if(accountWasOpen)openPersonAccount('customers',customer.id);
  }
 }
}
async function sendCustomerWhatsAppInvoice(sale){
 const customer=(state.customers||[]).find(row=>row.id===sale?.customerId)
  ||(state.customers||[]).find(row=>String(row.name||'').trim().toLowerCase()===String(sale?.customerName||'').trim().toLowerCase());
 if(!customer){alert('This invoice is not linked to a saved customer. Save the customer and record WhatsApp permission first.');return;}
 await sendCustomerWhatsAppMessage({customer,messageType:'invoice',sale});
}
async function sendCustomerWhatsAppReminder(customerId,balanceDue){
 const customer=(state.customers||[]).find(row=>row.id===customerId);
 if(!customer){alert('Customer account was not found.');return;}
 await sendCustomerWhatsAppMessage({customer,messageType:'reminder',balanceDue});
}
function sum(arr,fn){return arr.reduce((a,x)=>a+fn(x),0);}
function monthSales(){return state.sales.filter(s=>s.date.startsWith(month()));}
function metrics(){const sales=monthSales(),returned=state.returns.filter(r=>(r.date||'').startsWith(month())),revenue=sum(sales,x=>num(x.total)-num(x.tax))-sum(returned,x=>num(x.total)-num(x.tax)),cost=sum(sales,x=>num(x.cost))-sum(returned,x=>num(x.cost)),expenses=sum(state.expenses.filter(x=>(x.date||'').startsWith(month())),x=>num(x.amount));return{revenue,cost,gross:revenue-cost,expenses,net:revenue-cost-expenses,stock:sum(state.books,x=>num(x.stock)*num(x.cost))};}
const title=()=>({dashboard:'Overview',pos:'Point of Sale',sales:'Sales History',returns:'Returns & Refunds',books:'Books & Inventory',customers:'Customers',suppliers:'Suppliers & Purchases',expenses:'Expenses',reports:'Reports & Analytics',settings:'Store Settings',ledger:'Accounts Ledger',accounting:'Double-Entry Accounting',users:'User Access & Roles'})[view]||'BookPOS';
function navItem(v,icon,label){if(currentUser&&!canAccessView(currentUser,v))return '';return `<button class="nav ${view===v?'active':''}" data-view="${v}" title="${label}"><span class="nav-icon">${icon}</span><span class="nav-label">${label}</span></button>`;}
function layout(body){
 const shopName=settings().shopName||'My Book Store';
 const initials=shopName.trim().split(/\s+/).slice(0,2).map(part=>part[0]||'').join('').toUpperCase()||'BP';
 const dateLabel=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});
 document.querySelector('#app').innerHTML=`
  <aside class="sidebar ${sidebarOpen?'':'sidebar-off'}" id="mainSidebar" aria-hidden="${!sidebarOpen}">
   <div class="brand">${settings().storeLogoDataUrl?`<img class="brand-mark brand-logo" src="${esc(settings().storeLogoDataUrl)}" alt="">`:`<b class="brand-mark">▤</b>`}<span class="brand-copy">Book<span>POS</span><small>SMART BOOKSTORE SYSTEM</small></span></div>
   <div class="nav-group"><div class="nav-caption">MAIN</div>
    ${navItem('dashboard','⌂','Overview')}
   </div>
   <div class="nav-group"><div class="nav-caption">SALES</div>
    ${navItem('pos','▣','New Sale / POS')}${navItem('sales','▤','Sales History')}${navItem('returns','↩','Returns & Refunds')}
   </div>
   <div class="nav-group"><div class="nav-caption">STOCK & PEOPLE</div>
    ${navItem('books','▥','Books & Inventory')}${navItem('customers','♙','Customers')}${navItem('suppliers','♧','Suppliers & Purchases')}
   </div>
   <div class="nav-group"><div class="nav-caption">FINANCE</div>
    ${navItem('ledger','⇄','Accounts Ledger')}${navItem('accounting','∑','Accounting')}${navItem('expenses','↗','Expenses')}${navItem('reports','▤','Reports')}
   </div>
   <div class="nav-group"><div class="nav-caption">ADMIN</div>
    ${currentUser?.role==='admin'?navItem('users','♙','User Access'):''}${currentUser?.role==='admin'?navItem('settings','⚙','Settings'):''}
   </div>
   <div class="side-foot"><i></i><div class="side-foot-copy"><b>${esc(shopName)}</b><small>${esc(currentUser?.name||'Local user')} · ${esc(ROLE_LABELS[currentUser?.role]||'USER')}</small><small>BookPOS v1.2.55 · Local device</small></div></div>
  </aside>
  <div class="sidebar-backdrop" id="sidebarBackdrop" hidden></div>
  <main class="workspace-main ${view === 'dashboard' ? 'workspace-overview' : view === 'sales' ? 'workspace-sales' : 'workspace-subpage'}">
   <header class="app-header">
    <button type="button" class="sidebar-hamburger" id="sidebarHamburger" aria-label="Close navigation" aria-expanded="true" title="Toggle navigation"><span></span><span></span><span></span></button>
    <div class="header-context"><div class="header-eyebrow">BOOKPOS <span>/</span> STORE WORKSPACE</div><h1>${title()}</h1><p>Manage your bookstore with clarity and confidence.</p></div>
    <div class="header-actions">
     <label class="global-search"><span aria-hidden="true">⌕</span><input id="globalSearch" type="search" autocomplete="off" placeholder="Search products, barcodes…"><kbd>ENTER</kbd></label>
     <button type="button" class="theme-toggle" id="themeToggle" data-theme-toggle aria-label="Toggle light and dark theme" title="Toggle light and dark theme">◐</button>
     <div class="store-profile"><span class="store-avatar">${esc((currentUser?.name||initials).trim().split(/\s+/).slice(0,2).map(v=>v[0]||'').join('').toUpperCase())}</span><span><b>${esc(currentUser?.name||shopName)}</b><small>${esc(ROLE_LABELS[currentUser?.role]||'LOCAL WORKSPACE')}</small></span></div>
     <button type="button" class="secondary logout-button" id="logout">Log out</button><span class="date-pill">${esc(dateLabel)}</span>
    </div>
   </header>
   <div class="page-content">${body}</div>
  </main>`;
 document.querySelector('#app').onclick=event=>{const button=event.target.closest('[data-view]');if(button&&document.querySelector('#app').contains(button)){event.preventDefault();go(button.dataset.view).catch(error=>alert('Navigation failed: '+error.message));}};
 document.querySelector('#logout')?.addEventListener('click',()=>{clearTimeout(sessionIdleTimer);sessionIdleTimer=null;clearSession();currentUser=null;cart=[];render();});
 const globalSearch=document.querySelector('#globalSearch');
 globalSearch?.addEventListener('keydown',async event=>{
  if(event.key!=='Enter'||!globalSearch.value.trim())return;
  event.preventDefault();
  const query=globalSearch.value.trim();
  const localSearch=document.querySelector(view==='pos'?'#find':view==='books'?'#search':'#globalSearch');
  if(localSearch&&localSearch.id!=='globalSearch'){
   localSearch.value=query;localSearch.dispatchEvent(new Event('input',{bubbles:true}));localSearch.focus();return;
  }
  await go('books');
  const input=document.querySelector('#search');
  if(input){input.value=query;input.dispatchEvent(new Event('input',{bubbles:true}));input.focus();}
 });
 const sidebar=document.querySelector('#mainSidebar');
 const menuButton=document.querySelector('#sidebarHamburger');
 const backdrop=document.querySelector('#sidebarBackdrop');
 const syncSidebarState=(open)=>{
  sidebarOpen=Boolean(open);
  sidebar.classList.toggle('sidebar-off',!sidebarOpen);
  sidebar.setAttribute('aria-hidden',String(!sidebarOpen));
  if('inert' in sidebar)sidebar.inert=!sidebarOpen;
  menuButton.setAttribute('aria-expanded',String(sidebarOpen));
  menuButton.setAttribute('aria-label',sidebarOpen?'Close navigation':'Open navigation');
  menuButton.title=sidebarOpen?'Close navigation':'Open navigation';
  const mobile=window.innerWidth<=760;
  backdrop.hidden=!(sidebarOpen&&mobile);
  document.body.classList.toggle('bookpos-sidebar-drawer-open',sidebarOpen&&mobile);
  try{localStorage.setItem('bookpos.sidebarOpen',sidebarOpen?'1':'0');}catch{}
 };
 menuButton.addEventListener('click',()=>syncSidebarState(!sidebarOpen));
 backdrop.addEventListener('click',()=>syncSidebarState(false));
 document.onkeydown=(event)=>{if(event.key==='Escape'&&sidebarOpen&&window.innerWidth<=760)syncSidebarState(false);};
 window.onresize=()=>{backdrop.hidden=!(sidebarOpen&&window.innerWidth<=760);document.body.classList.toggle('bookpos-sidebar-drawer-open',sidebarOpen&&window.innerWidth<=760);};
 syncSidebarState(sidebarOpen);
}
async function go(nextView){
 if(nextView==='purchases')nextView='suppliers';
 const allowedViews=new Set(['dashboard','pos','sales','returns','books','customers','suppliers','purchases','expenses','reports','settings','ledger','accounting','users']);
 if(!allowedViews.has(nextView))return;
 if(!currentUser){render();return;}
 stopPosCameraScanner();
 stopInventoryCameraScanner();
 await refresh();
 const latestUser=state.users.find(user=>user.id===currentUser.id&&user.active!==false);
 if(!latestUser){lockForInactivity();alert('Your BookPOS account is no longer active. Sign in with an active account.');return;}
 currentUser={id:latestUser.id,name:latestUser.name,role:latestUser.role,active:true};
 if(!canAccessView(currentUser,nextView)){alert('Your account does not have permission to open this section.');return;}
 view=nextView;
 sidebarOpen=window.innerWidth>760;
 render();
}
function card(label,value,sub='This month',icon='◈',tone='sage'){
 return `<article class="metric metric-${tone}"><div class="metric-top"><small>${label}</small><span class="metric-icon" aria-hidden="true">${icon}</span></div><strong>${value}</strong><em>${sub}</em></article>`;
}
function render(){
 if(!currentUser){showAuthenticationScreen();return;}
 stopPosCameraScanner();
 stopInventoryCameraScanner();
 if(view==='dashboard')dashboard();
 else if(view==='books')booksPage();
 else if(view==='pos')posPage();
 else if(view==='sales')salesPage();
 else if(view==='returns')returnsPage();
 else if(view==='purchases'||view==='suppliers')suppliersPurchasesPage();
 else if(view==='expenses')expensesPage();
 else if(view==='customers')peoplePage('customers');
 else if(view==='reports')reportsPage();
 else if(view==='settings')settingsPage();
 else if(view==='ledger')ledgerPage();
 else if(view==='accounting')accountingPage();
 else if(view==='users')usersPage();
}
function lastSevenDaySales(){
 const base=new Date();base.setHours(12,0,0,0);
 return Array.from({length:7},(_,index)=>{
  const day=new Date(base);day.setDate(base.getDate()-(6-index));
  const key=`${day.getFullYear()}-${String(day.getMonth()+1).padStart(2,'0')}-${String(day.getDate()).padStart(2,'0')}`;
  return {key,label:day.toLocaleDateString(undefined,{weekday:'short'}),total:sum(state.sales.filter(s=>s.date===key),s=>num(s.total))};
 });
}
function salesTrendChart(){
 const points=lastSevenDaySales(),max=Math.max(1,...points.map(p=>p.total));
 const coords=points.map((point,index)=>({x:18+index*87,y:166-(point.total/max)*132}));
 const polyline=coords.map(point=>`${point.x},${point.y}`).join(' ');
 const area=`M${coords[0].x},166 L${coords.map(point=>`${point.x},${point.y}`).join(' L')} L${coords[coords.length-1].x},166 Z`;
 return `<div class="sales-chart"><div class="chart-legend"><span><i></i> Sales over the last 7 days</span><b>${fmt(sum(points,p=>p.total))}</b></div><svg viewBox="0 0 540 190" role="img" aria-label="Sales trend over the last seven days"><defs><linearGradient id="salesAreaFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#94613E" stop-opacity=".22"/><stop offset="100%" stop-color="#94613E" stop-opacity=".01"/></linearGradient></defs><path d="${area}" fill="url(#salesAreaFill)"/><polyline points="${polyline}" fill="none" stroke="#94613E" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>${coords.map(point=>`<circle cx="${point.x}" cy="${point.y}" r="4.5" fill="#F7F0E7" stroke="#94613E" stroke-width="3"/>`).join('')}</svg><div class="chart-labels">${points.map(point=>`<span>${point.label}</span>`).join('')}</div></div>`;
}
function dashboard(){
 const recent=[...state.sales]
  .sort((a,b)=>(b.date||'').localeCompare(a.date||'')||(b.time||'').localeCompare(a.time||''))
  .slice(0,5);
 const shopName=settings().shopName||'My Book Store';
 const slogan=settings().receiptSlogan||'Books open doors to new worlds.';
 const todayKey=today();
 const todaySales=state.sales.filter(s=>s.date===todayKey);
 const todayRevenue=sum(todaySales,s=>num(s.total));
 const stockUnits=sum(state.books,b=>num(b.stock));
 const lowStock=state.books.filter(book=>num(book.stock)<=5).sort((a,b)=>num(a.stock)-num(b.stock)).slice(0,5);
 const financials=metrics();

 layout(`<div class="dashboard-clean-page">

  <section class="dashboard-clean-welcome">
   <div class="dashboard-welcome-copy">
    <span class="section-eyebrow">YOUR STORE AT A GLANCE</span>
    <h2>Welcome to ${esc(shopName)}</h2>
    <p class="dashboard-clean-slogan">${esc(slogan)}</p>
    <p class="dashboard-clean-description">Your store, your business, all in one simple workspace.</p>
   </div>
   <div class="dashboard-clean-actions">
    <button type="button" class="dashboard-start-sale" data-go="pos">
     <span class="dashboard-action-icon">▣</span>
     <span class="dashboard-action-copy">
      <small>READY TO CHECK OUT?</small>
      <strong>Start a Sale</strong>
      <em>Open billing and create a new transaction</em>
     </span>
     <span class="dashboard-action-arrow">→</span>
    </button>
    <button type="button" class="dashboard-add-product" data-go="books">
     <span class="dashboard-add-icon">＋</span>
     <strong>Add Product</strong>
     <small>Add books and stationery to your inventory</small>
     <span class="dashboard-add-arrow">Open inventory →</span>
    </button>
   </div>
  </section>
  <section class="metrics dashboard-metrics">
   ${card('Sales today',fmt(todayRevenue),todaySales.length+' completed bills','↗','green')}
   ${card('Transactions today',String(todaySales.length),'Completed invoices','▤','sage')}
   ${card('Units in stock',stockUnits.toLocaleString(),'Across all products','▥','brass')}
   ${card('Customers',String(state.customers.length),'Saved customer accounts','♙','warning')}
  </section>
 <section class="dashboard-overview-grid">
  <section class="panel dashboard-sales-overview">
   <div class="panel-head"><div><span class="section-eyebrow">SALES PERFORMANCE</span><h3>Sales overview</h3><p>Recorded sales over the last seven days</p></div><span class="dashboard-panel-tag">LAST 7 DAYS</span></div>
   ${salesTrendChart()}
  </section>
  <section class="panel dashboard-insights-panel">
   <div class="panel-head"><div><span class="section-eyebrow">INVENTORY HEALTH</span><h3>Low stock alerts</h3><p>Products that need attention</p></div><span class="count">${lowStock.length} alerts</span></div>
   <div class="dashboard-stock-list">
    ${lowStock.length?lowStock.map(book=>`<div class="dashboard-stock-row"><span class="dashboard-stock-icon">▤</span><span class="dashboard-stock-copy"><b>${esc(book.name)}</b><small>${esc(book.category||'Book / product')}</small></span><strong class="dashboard-stock-level ${num(book.stock)<=0?'is-out':'is-low'}">${num(book.stock)<=0?'Out of stock':num(book.stock)+' left'}</strong></div>`).join(''):'<div class="empty">All products are above the low-stock threshold.</div>'}
   </div>
   <div class="dashboard-financial-summary">
    <div class="dashboard-financial-heading"><span class="section-eyebrow">THIS MONTH</span><b>Financial summary</b></div>
    <div class="statement-row"><span>Net sales (excluding included tax)</span><b>${fmt(financials.revenue)}</b></div>
    <div class="statement-row"><span>Operating expenses</span><b>${fmt(financials.expenses)}</b></div>
    <div class="statement-total"><div class="statement-row"><span>Net profit estimate</span><b>${fmt(financials.net)}</b></div></div>
   </div>
  </section>
 </section>
<section class="panel dashboard-return-panel">
 <div class="panel-head"><div>
  <span class="section-eyebrow">CUSTOMER SERVICE</span>
  <h3>Returns & Refunds</h3>
  <p>Find a bill by invoice number or customer name and process returns here.</p>
 </div></div>
 <input class="search" id="overviewReturnSearch" placeholder="Search invoice number or customer name">
 <div id="overviewReturnResults"><div class="empty">Search to find a completed bill.</div></div>
</section>
<section class="panel dashboard-clean-recent">
  <div class="panel-head">
   <div>
    <span class="section-eyebrow">LATEST TRANSACTIONS</span>
    <h3>Recent Billing Transactions</h3>
    <p>Your latest five completed bills</p>
   </div>
   <button type="button" class="secondary" data-go="sales">View all transactions →</button>
  </div>
  ${salesTable(recent)}
 </section>

</div>`);
 bindGo();
 bindOverviewReturns();
}
function bindOverviewReturns(){
 const input=document.querySelector('#overviewReturnSearch');
 const target=document.querySelector('#overviewReturnResults');
 if(!input||!target)return;

 const showBill=sale=>{
  const customer=state.customers.find(c=>c.id===sale.customerId);
  const items=(sale.items||[]).map(line=>{
   const qty=Number(line.qty||0);
   const returned=Number(line.returnedQty||0);
   const remaining=Math.max(0,qty-returned);
   return `<tr>
    <td>${esc(line.name||'Book')}</td>
    <td>${fmt(line.price||0)}</td>
    <td>${qty}</td><td>${returned}</td><td>${remaining}</td>
    <td>${remaining?`<input type="number" min="0" max="${remaining}" step="1" value="0" data-return-qty="${esc(line.bookId)}" style="width:75px">`:'—'}</td>
   </tr>`;
  }).join('');

  const remaining=(sale.items||[]).reduce((n,x)=>n+Math.max(0,Number(x.qty||0)-Number(x.returnedQty||0)),0);

  target.innerHTML=`
   <div class="panel">
    <div class="panel-head">
     <div><span class="section-eyebrow">ORIGINAL BILL</span>
     <h3>${esc(sale.invoice||sale.id)}</h3>
     <p>${esc(sale.customerName||customer?.name||'Walk-in Customer')} · ${esc(sale.date||'')}</p></div>
     <button type="button" class="secondary" id="returnBackToSearch">Back to results</button>
    </div>
    <div class="metrics">
     ${card('Bill total',fmt(sale.total),'Original invoice')}
     ${card('Already refunded',fmt(sale.returnedAmount||0),'Previous returns')}
     ${card('Items remaining',String(remaining),'Available for return')}
    </div>
    <div class="table-wrap"><table>
     <thead><tr><th>Book</th><th>Price</th><th>Sold</th><th>Returned</th><th>Remaining</th><th>Return qty</th></tr></thead>
     <tbody>${items}</tbody>
    </table></div>
    <div class="panel-head">
     <p>Select quantities to return. Stock and refund record will save automatically.</p>
     ${remaining?'<button type="button" class="secondary" data-save-overview-return="'+esc(sale.id)+'">Confirm return & save</button>':'<b>All items returned</b>'}
    </div>
   </div>`;
 };

 const showResults=()=>{
  const q=input.value.trim().toLowerCase();
  if(!q){target.innerHTML='<div class="empty">Enter invoice number or customer name.</div>';return;}

  const found=state.sales.filter(s=>{
   const customer=state.customers.find(c=>c.id===s.customerId);
   return [s.invoice,s.id,s.customerName,customer?.name,customer?.phone,customer?.email]
    .some(v=>String(v||'').toLowerCase().includes(q));
  }).sort((a,b)=>(b.date||'').localeCompare(a.date||''));

  if(found.length===1){showBill(found[0]);return;}

  target.innerHTML=found.length?`
   <div class="table-wrap"><table>
    <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Total</th><th>Refunded</th><th></th></tr></thead>
    <tbody>${found.map(s=>`<tr>
     <td><b>${esc(s.invoice||s.id)}</b></td>
     <td>${esc(s.customerName||state.customers.find(c=>c.id===s.customerId)?.name||'Walk-in Customer')}</td>
     <td>${esc(s.date||'')}</td><td>${fmt(s.total||0)}</td>
     <td>${fmt(s.returnedAmount||0)}</td>
     <td><button type="button" class="mini" data-open-overview-bill="${esc(s.id)}">View Bill</button></td>
    </tr>`).join('')}</tbody>
   </table></div>`:'<div class="empty">No matching bills found.</div>';
 };

 input.addEventListener('input',showResults);

 target.addEventListener('click',async e=>{
  if(e.target.closest('#returnBackToSearch')){showResults();return;}
  const open=e.target.closest('[data-open-overview-bill]');
  if(open){
   const sale=state.sales.find(s=>s.id===open.dataset.openOverviewBill);
   if(sale)showBill(sale);
   return;
  }
  const btn=e.target.closest('[data-save-overview-return]');
  if(!btn)return;

  const sale=state.sales.find(s=>s.id===btn.dataset.saveOverviewReturn);
  if(!sale)return;

  const selected=[];
  for(const el of target.querySelectorAll('[data-return-qty]')){
   const qty=Number(el.value||0),max=Number(el.max);
   if(!Number.isSafeInteger(qty)||qty<0||qty>max){
    alert('Enter a valid return quantity.');return;
   }
   if(qty)selected.push({bookId:el.dataset.returnQty,qty});
  }
  if(!selected.length){alert('Select at least one item to return.');return;}
  if(!confirm('Confirm selected items return and stock restoration?'))return;

  btn.disabled=true;
  try{
   const refund={id:id('RET'),saleId:sale.id,invoice:sale.invoice,date:today(),time:new Date().toLocaleTimeString(),paymentMethod:sale.paymentMethod};
   await saveReturnAtomic(sale,refund,selected);
   await refresh();
   const updated=state.sales.find(s=>s.id===sale.id);
   if(updated)showBill(updated);
   alert('Return saved successfully.');
  }catch(err){btn.disabled=false;alert('Return failed: '+err.message);}
 });
}
function salesTable(rows){return rows.length?`<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Items</th><th>Total</th></tr></thead><tbody>${rows.map(s=>`<tr><td><b>${esc(s.invoice)}</b></td><td>${s.date}</td><td>${sum(s.items,x=>x.qty)}</td><td><b>${fmt(s.total)}</b></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No sales yet. Your completed bills will appear here.</div>'}
function bindGo(){document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(b.dataset.go));}
function booksPage(){
 const total=state.books.length,inStock=state.books.filter(x=>num(x.stock)>5).length,low=state.books.filter(x=>num(x.stock)>0&&num(x.stock)<=5).length,out=state.books.filter(x=>num(x.stock)<=0).length;
 layout(`<section class="metrics inventory-summary">${card('Total products',String(total),'Books & stationery','▤','sage')}${card('In stock',String(inStock),'More than five units','✓','green')}${card('Low stock',String(low),'Reorder recommended','!','warning')}${card('Out of stock',String(out),'Unavailable products','×','brass')}</section>
 <section class="panel inventory-panel">
  <div class="panel-head inventory-head"><div><span class="section-eyebrow">PRODUCT CONTROL</span><h3>Inventory & products</h3><p>Manage products, barcodes, categories, pricing and stock levels.</p></div><div class="inventory-actions"><button class="secondary inventory-scan-button" id="inventoryCam">▣ Inventory scanner</button><button class="primary" id="add">＋ Add product</button></div></div>
  <div class="inventory-toolbar"><label class="search-wrap"><span>⌕</span><input class="search" id="search" placeholder="Search product, category, brand or barcode"></label><span class="catalogue-count">${total} products</span></div>
  <div class="inventory-scanner-panel" id="inventoryScannerPanel" hidden><div class="inventory-scanner-heading"><div><b>Inventory scanner</b><small>Scan once to find a product or start a new product entry. This scanner is separate from POS billing.</small></div><button type="button" class="mini" id="closeInventoryScanner" aria-label="Close inventory scanner">✕</button></div><div id="inventoryCamArea"></div><div id="inventoryScanResult" class="inventory-scan-result" aria-live="polite"></div></div>
  <div id="rows">${bookRows(state.books)}</div>
 </section><div id="modal"></div>`);
 document.querySelector('#add').onclick=()=>{stopInventoryCameraScanner();bookForm();};
 document.querySelector('#inventoryCam').onclick=()=>{const panel=document.querySelector('#inventoryScannerPanel');panel.hidden=false;startInventoryLookupScanner();};
 document.querySelector('#closeInventoryScanner').onclick=()=>{stopInventoryCameraScanner();document.querySelector('#inventoryScannerPanel').hidden=true;document.querySelector('#inventoryCamArea').innerHTML='';document.querySelector('#inventoryScanResult').textContent='';};
 document.querySelector('#search').oninput=e=>renderInventoryRows(state.books.filter(b=>(b.name+' '+b.author+' '+b.brand+' '+b.barcode+' '+b.isbn+' '+b.code+' '+(b.category||'')+' '+(b.brand||'')+' '+(b.rack||'')).toLowerCase().includes(e.target.value.toLowerCase())));
 bindBookActions();
  // Inventory page: compact toolbar, product list, clickable stock cards and categories.
  const inventoryPage = document.querySelector('.page-content');
  const inventoryRows = document.querySelector('#rows');
  const inventorySearch = document.querySelector('#search');

  if (inventoryPage && inventoryRows && inventorySearch) {
    const productPanel = inventoryRows.closest('.panel') || inventoryRows.parentElement;

    const buttons = Array.from(inventoryPage.querySelectorAll('button'));
    const scannerButton = buttons.find(button =>
      /scanner/i.test(button.textContent) ||
      /scanner|inventory.?scan/i.test(button.id || '')
    );
    const addButton = document.querySelector('#add') ||
      buttons.find(button => /add\s+product/i.test(button.textContent));

    const searchWrap =
      inventorySearch.closest('.search-wrap') ||
      inventorySearch.closest('label') ||
      inventorySearch.parentElement;

    // Remove the old summary row from above the product list.
    inventoryPage.querySelector('.metrics')?.remove();

    // Move the existing controls without replacing their click handlers.
    const toolbar = document.createElement('section');
    toolbar.className = 'inventory-control-toolbar';

    if (scannerButton) {
      scannerButton.classList.add('inventory-scan-action');
      toolbar.appendChild(scannerButton);
    }

    if (addButton && addButton !== scannerButton) {
      addButton.classList.add('inventory-add-action');
      toolbar.appendChild(addButton);
    }

    if (searchWrap && searchWrap !== toolbar) {
      searchWrap.classList.add('inventory-search-action');
      toolbar.appendChild(searchWrap);
    }

    if (productPanel) {
      productPanel.classList.add('inventory-products-panel');

      // Remove the old title/description header; controls are now above.
      productPanel.querySelector('.panel-head')?.remove();

      inventoryPage.insertBefore(toolbar, productPanel);
    } else {
      inventoryPage.insertBefore(toolbar, inventoryRows);
    }

    const inventoryBooks = Array.isArray(state.books) ? state.books : [];
    const stockState = book => {
      const stock = Number(book.stock) || 0;
      if (stock <= 0) return 'out';
      if (stock <= 5) return 'low';
      return 'in';
    };

    const statsPanel = document.createElement('section');
    statsPanel.className = 'inventory-stock-overview';
    statsPanel.innerHTML = `
      <div class="inventory-section-heading">
        <span class="section-eyebrow">STOCK OVERVIEW</span>
        <h3>Inventory status</h3>
        <p>Click a card to filter the product list.</p>
      </div>
      <div class="inventory-stat-grid">
        <button type="button" class="inventory-stat-card active" data-stock-filter="all" aria-pressed="true">
          <span>Total products</span><strong>${inventoryBooks.length}</strong><small>All books & stationery</small>
        </button>
        <button type="button" class="inventory-stat-card" data-stock-filter="in" aria-pressed="false">
          <span>In stock</span><strong>${inventoryBooks.filter(book => stockState(book) === 'in').length}</strong><small>More than five units</small>
        </button>
        <button type="button" class="inventory-stat-card" data-stock-filter="low" aria-pressed="false">
          <span>Low stock</span><strong>${inventoryBooks.filter(book => stockState(book) === 'low').length}</strong><small>1–5 units · Reorder recommended</small>
        </button>
        <button type="button" class="inventory-stat-card" data-stock-filter="out" aria-pressed="false">
          <span>Out of stock</span><strong>${inventoryBooks.filter(book => stockState(book) === 'out').length}</strong><small>Unavailable products</small>
        </button>
      </div>`;

    if (productPanel) productPanel.insertAdjacentElement('beforebegin', statsPanel);
    else inventoryRows.insertAdjacentElement('afterend', statsPanel);

    let activeStockFilter = 'all';

    const drawInventory = () => {
      const query = String(inventorySearch.value || '').trim().toLowerCase();

      const filtered = inventoryBooks.filter(book => {
        const searchable = [
          book.name, book.author, book.brand, book.barcode,
          book.isbn, book.code, book.category, book.rack
        ].join(' ').toLowerCase();

        return searchable.includes(query) &&
          (activeStockFilter === 'all' || stockState(book) === activeStockFilter);
      });

      renderInventoryRows(filtered);
    };

    inventorySearch.oninput = drawInventory;

    statsPanel.addEventListener('click', event => {
      const card = event.target.closest('[data-stock-filter]');
      if (!card) return;

      activeStockFilter = card.dataset.stockFilter;

      statsPanel.querySelectorAll('[data-stock-filter]').forEach(item => {
        const selected = item === card;
        item.classList.toggle('active', selected);
        item.setAttribute('aria-pressed', String(selected));
      });

      drawInventory();
    inventoryPage.querySelectorAll('span, small, strong, b, div, p').forEach(node => {
      if (!node.children.length && /^\d+\s+products?$/i.test(node.textContent.trim())) {
        node.remove();
      }
    });
    });



    drawInventory();
    inventoryPage.querySelectorAll('span, small, strong, b, div, p').forEach(node => {
      if (!node.children.length && /^\d+\s+products?$/i.test(node.textContent.trim())) {
        node.remove();
      }
    });
  }
}
function renderInventoryRows(rows){const target=document.querySelector('#rows');if(!target)return;target.innerHTML=bookRows(rows);bindBookActions();}
function bookRows(rows){return rows.length?`<div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Product code</th><th>Cost</th><th>Price</th><th>Stock</th><th>Actions</th></tr></thead><tbody>${rows.map(b=>`<tr><td><div class="catalogue-product"><span class="catalogue-icon">${String(b.category||'Books').toLowerCase().includes('stationery')?'✎':'▤'}</span><span><b>${esc(b.name)}</b><small>${esc(b.brand||b.author||'Product')}</small></span></div></td><td><span class="category-pill">${esc(b.category||'Books')}</span></td><td><code>${esc(b.barcode||b.code)}</code><small>${esc(b.rack||'')}</small></td><td>${fmt(b.cost)}</td><td><b class="price-cell">${fmt(b.price)}</b></td><td><span class="stock-badge ${b.stock<=5?'warn':''}">${b.stock<=0?'Out of stock':b.stock}</span></td><td><div class="table-actions"><button class="mini" data-label="${b.id}">Label</button><button class="mini" data-edit="${b.id}">Edit</button><button class="mini danger" data-del="${b.id}">Delete</button></div></td></tr>`).join('')}</tbody></table></div>`:''}
function bindBookActions(){document.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>bookForm(state.books.find(x=>x.id===b.dataset.edit)));document.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{const x=state.books.find(x=>x.id===b.dataset.del);if(state.sales.some(s=>(s.items||[]).some(line=>line.bookId===x.id)) || state.purchases.some(p=>p.bookId===x.id)){
 alert('This product is linked to sales or purchase history. Keep it in the catalogue to preserve records; set its stock to zero instead.');
 return;
 }if(confirm(`Delete ${x.name}?`)){await remove('books',x.id);log('Delete book',x.name);await go('books');}});document.querySelectorAll('[data-label]').forEach(b=>b.onclick=async()=>{const x=state.books.find(x=>x.id===b.dataset.label),qr=await QRCode.toDataURL(x.barcode||x.code,{width:180,margin:1});printLabel({...x,code:x.barcode||x.code},qr);});}
function modal(html){document.querySelector('#modal').innerHTML=`<div class="shade"><div class="modal">${html}</div></div>`;}
function bookForm(b,initialBarcode='',options={}){stopInventoryCameraScanner();modal(`<div class="panel-head"><div><h3>${b?'Edit book':'Add new book'}</h3><p>Required details are marked with *</p></div><button class="mini" id="x">✕</button></div><form id="form" class="form" data-product-id="${esc(b?.id||'')}"><label class="wide">Product name *<input name="name" required value="${esc(b?.name||'')}"></label><label>Category<select name="category">${['Books','Stationery','Pens & Pencils','Notebooks & Paper','Art Supplies','Office Supplies','School Supplies','Accessories','Other'].map(v=>`<option ${((b?.category||'Books')===v)?'selected':''}>${v}</option>`).join('')}</select></label><label>Brand / Author<input name="brand" value="${esc(b?.brand||b?.author||'')}"></label><label>ISBN / Model<input name="isbn" value="${esc(b?.isbn||'')}"></label><label>Barcode<input name="barcode" value="${esc(b?.barcode||initialBarcode||'')}"></label><div class="scan-product-action"><button type="button" class="secondary" id="scanBookBarcode">◎ Inventory entry scanner</button></div><div class="wide" id="bookScanArea"></div><label>Unit<input name="unit" value="${esc(b?.unit||'piece')}" placeholder="piece, pack, box"></label><label>Rack / Shelf<input name="rack" value="${esc(b?.rack||'')}"></label><label>Purchase cost *<input name="cost" type="number" min="0" step=".01" required value="${b?.cost??''}"></label><label>Selling price *<input name="price" type="number" min="0" step=".01" required value="${b?.price??''}"></label><label>Opening stock *<input name="stock" type="number" min="0" step="1" required value="${b?.stock??0}"></label><label>Unique code *<input name="code" required value="${esc(b?.code||id('BK'))}" ${b?'readonly':''}></label><div class="wide actions"><button type="button" class="secondary" id="cancel">Cancel</button><button class="primary">Save book</button></div></form>`);document.querySelector('#x').onclick=document.querySelector('#cancel').onclick=()=>{stopInventoryCameraScanner();document.querySelector('#modal').innerHTML='';};document.querySelector('#scanBookBarcode').onclick=startInventoryEntryScanner;
 const costField=document.querySelector('#form [name="cost"]');
 const priceField=document.querySelector('#form [name="price"]');
 let priceManuallyEdited=Boolean(b);
 priceField.addEventListener('input',()=>{priceManuallyEdited=true;});
 costField.addEventListener('input',()=>{
  if(priceManuallyEdited)return;
  const cost=num(costField.value),margin=num(settings().profitMarginRate??15);
  if(Number.isFinite(cost)&&cost>=0&&margin>=0&&margin<100){
   priceField.value=(cost/(1-margin/100)).toFixed(2);
  }
 });document.querySelector('#form').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target)),item={id:b?.id||id('BOOK'),name:d.name.trim(),category:d.category||'Books',brand:d.brand.trim(),author:d.brand.trim(),isbn:d.isbn.trim(),barcode:d.barcode.trim(),unit:(d.unit||'piece').trim(),rack:d.rack.trim(),cost:num(d.cost),price:num(d.price),stock:num(d.stock),code:d.code.trim(),updatedAt:new Date().toISOString()};if(state.books.some(x=>x.id!==item.id&&(x.code===item.code||(item.barcode&&x.barcode===item.barcode)))){alert('This product code already exists.');return;}await put('books',item);log(b?'Update book':'Add book',item.name);if(options.supplierId){await refresh();openPurchaseForm({bookId:item.id,supplierId:options.supplierId});}else await go('books');};}
function posPage(){
 layout(`<section class="pos-intro"><div><span class="section-eyebrow">FAST CHECKOUT</span><h2>New sale</h2><p>Search a product or scan its barcode to add it directly to the bill.</p></div><span class="pos-live"><i></i> POS workspace</span></section>
 <section class="pos-grid"><div class="pos-products-column"><div class="pos-product-searchbar"><div class="pos-find-heading"><span class="section-eyebrow">PRODUCT FINDER</span><h3>Find product</h3></div><label class="search-wrap"><span>⌕</span><input class="search" id="find" placeholder="Product name, ISBN or barcode" autocomplete="off"></label><button class="secondary billing-scan-button" id="cam">▣ Scan barcode</button></div><div id="camarea"></div><div id="matches">${matches('')}</div></div>
 <div class="panel pos-cart-panel"><div class="panel-head"><div><span class="section-eyebrow">CURRENT TRANSACTION</span><h3>Current bill</h3><div class="bill-header-meta"><span><small>INVOICE NUMBER</small><b>${esc('INV-'+today().replaceAll('-','')+'-'+(state.sales.length+1))}</b></span><span><small>DATE</small><b>${esc(new Date().toLocaleDateString(undefined,{day:'2-digit',month:'short',year:'numeric'}))}</b></span><span><small>TIME</small><b>${esc(new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}))}</b></span></div></div><button class="link" id="clear">Clear cart</button></div><div id="cart">${cartRows()}</div><div class="checkout"><div class="checkout-customer-fields checkout-customer-single">
<label class="customer-name-field">Customer name
<input id="customerName" list="knownCustomers" maxlength="100" autocomplete="name" value="${esc(state.customers.find(c=>c.id===cartCustomer)?.name||'')}" placeholder="Enter customer name (optional)">
<datalist id="knownCustomers">${state.customers.map(c=>`<option value="${esc(c.name)}"></option>`).join('')}</datalist>
</label>
</div><div class="bill-line"><span>Subtotal (tax included)</span><b id="subtotal">${fmt(subtotal())}</b></div><label class="discount">Discount (%)<input id="discount" type="number" min="0" max="100" step=".01" value="${cartDiscount}"></label><div class="bill-line"><span>Discount amount</span><b id="discountAmount">${fmt(0)}</b></div><div class="bill-line"><span>Included tax</span><b id="tax">${fmt(calculateBill(subtotal(),0,settings().taxRate).tax)}</b></div><label>Payment status<select id="paymentStatus"><option value="paid" ${cartPaymentStatus==='paid'?'selected':''}>Paid in full</option><option value="partial" ${cartPaymentStatus==='partial'?'selected':''}>Part payment</option><option value="credit" ${cartPaymentStatus==='credit'?'selected':''}>Credit sale (pay later)</option></select></label><label id="partialPaymentWrap" ${cartPaymentStatus==='partial'?'':'hidden'}>Amount received now<input id="amountPaid" type="number" min="0.01" step="0.01" value="${cartAmountPaid||''}" placeholder="Amount received"></label><label>Payment method<select id="payment"><option ${cartPayment==='Cash'?'selected':''}>Cash</option><option ${cartPayment==='Card'?'selected':''}>Card</option><option ${cartPayment==='Bank transfer'?'selected':''}>Bank transfer</option><option ${cartPayment==='Other'?'selected':''}>Other</option></select></label><label id="cashTenderWrap" ${cartPayment==='Cash'&&cartPaymentStatus!=='credit'?'':'hidden'}>Cash tendered<input id="cashTendered" type="number" min="0.01" step="0.01" value="${cartCashTendered||''}" placeholder="Leave blank for exact amount"></label><div class="bill-line" id="changeDueRow" ${cartPayment==='Cash'&&cartPaymentStatus!=='credit'?'':'hidden'}><span>Change due</span><b id="changeDuePreview">${fmt(0)}</b></div><div class="bill-line total"><span>Total payable</span><strong id="total">${fmt(subtotal())}</strong></div><button class="primary full checkout-button" id="finish">Complete sale & print receipt <span>→</span></button></div></div></section>`);
 const f=document.querySelector('#find');f.oninput=()=>document.querySelector('#matches').innerHTML=matches(f.value);document.querySelector('#matches').onclick=e=>{const b=e.target.closest('[data-add]');if(b)addCart(b.dataset.add);};document.querySelector('#clear').onclick=()=>{cart=[];cartDiscount=0;cartPayment='Cash';cartPaymentStatus='paid';cartAmountPaid=0;cartCashTendered=0;cartCustomer='';render();};document.querySelector('#discount').oninput=e=>{cartDiscount=num(e.target.value);updateBill();};document.querySelector('#payment').onchange=e=>{cartPayment=e.target.value;if(cartPayment!=='Cash'){cartCashTendered=0;document.querySelector('#cashTendered').value='';}updateBill();};document.querySelector('#paymentStatus').onchange=e=>{cartPaymentStatus=e.target.value;document.querySelector('#partialPaymentWrap').hidden=cartPaymentStatus!=='partial';if(cartPaymentStatus==='credit'){cartCashTendered=0;document.querySelector('#cashTendered').value='';}updateBill();};document.querySelector('#amountPaid')?.addEventListener('input',e=>{cartAmountPaid=num(e.target.value);updateBill();});document.querySelector('#cashTendered')?.addEventListener('input',e=>{cartCashTendered=e.target.value===''?0:num(e.target.value);updateBill();});document.querySelector('#customerName').oninput=e=>{const match=findCustomerByName(e.target.value,state.customers);cartCustomer=match?.id||'';};document.querySelector('#finish').onclick=finishSale;document.querySelector('#cam').onclick=startPosCameraScanner;updateBill();document.querySelector('#cart').onclick=e=>{const q=e.target.closest('[data-q]'),r=e.target.closest('[data-rm]');if(q){const x=cart.find(x=>x.bookId===q.dataset.q),book=state.books.find(b=>b.id===q.dataset.q);const next=x.qty+num(q.dataset.delta);if(next>book.stock){alert('Not enough stock.');return;}x.qty=Math.max(1,next);render();}if(r){cart=cart.filter(x=>x.bookId!==r.dataset.rm);render();}};
}
function findCustomerByName(name, customers=[]){
 const normalized=String(name??'').trim().toLowerCase();
 if(!normalized)return null;
 return (Array.isArray(customers)?customers:[]).find(customer=>String(customer?.name??'').trim().toLowerCase()===normalized)||null;
}function shouldAutoSaveCustomer(name, sales=[], paymentStatus='paid', threshold=5){
 const normalized=String(name??'').trim().toLowerCase();
 if(!normalized||normalized==='walk-in customer')return false;
 if(paymentStatus!=='paid')return true;
 const required=Math.max(1,Number(threshold)||5);
 const previousPurchases=(Array.isArray(sales)?sales:[]).filter(sale=>String(sale?.customerName??'').trim().toLowerCase()===normalized).length;
 return previousPurchases+1>=required;
}function findUnlinkedNamedSales(name, sales=[]){
 const normalized=String(name??'').trim().toLowerCase();
 if(!normalized||normalized==='walk-in customer')return [];
 return (Array.isArray(sales)?sales:[]).filter(sale=>
  !sale?.customerId&&String(sale?.customerName??'').trim().toLowerCase()===normalized
 );
}function matches(q){
 const query=String(q||'').trim();
 if(!query)return '';
 const list=state.books.filter(b=>b.stock>0&&(b.name+' '+b.author+' '+b.brand+' '+b.category+' '+b.code+' '+b.isbn+' '+b.barcode).toLowerCase().includes(query.toLowerCase())).slice(0,35);
 return list.length?`<div class="product-picker-grid">${list.map(b=>`<button class="match" data-add="${b.id}"><span class="product-tile-icon">${String(b.category||'Books').toLowerCase().includes('stationery')?'✎':'▤'}</span><span class="match-copy"><b>${esc(b.name)}</b><small>${esc(b.category||'Books')} · ${b.stock} in stock</small></span><strong>${fmt(b.price)}</strong><em>Add +</em></button>`).join('')}</div>`:'<div class="empty">No matching in-stock product. Check the barcode or add this item in Inventory.</div>';
}
function addCart(bookId,shouldRender=true){const b=state.books.find(x=>x.id===bookId),line=cart.find(x=>x.bookId===bookId);if(!b)return;if(line){if(line.qty>=b.stock){alert('Not enough stock.');return;}line.qty++;}else cart.push({bookId,name:b.name,code:b.code,price:b.price,cost:b.cost,qty:1});if(shouldRender)render();else updatePOSCartDisplay();}
function updatePOSCartDisplay(){const cartArea=document.querySelector('#cart');if(cartArea)cartArea.innerHTML=cartRows();updateBill();}
function subtotal(){return sum(cart,x=>x.qty*x.price)}
function cartRows(){return cart.length?cart.map(x=>`<div class="cart-line"><div><b>${esc(x.name)}</b><small>${fmt(x.price)} each</small><div class="qty"><button data-q="${x.bookId}" data-delta="-1">−</button>${x.qty}<button data-q="${x.bookId}" data-delta="1">＋</button></div></div><strong>${fmt(x.price*x.qty)}</strong><button class="remove" data-rm="${x.bookId}">×</button></div>`).join(''):'<div class="empty">Bill is empty. Add a book to begin.</div>'}
function updateBill(){
 const sub=subtotal();
 const discountRate=Math.min(100,Math.max(0,num(document.querySelector('#discount')?.value)));
 const discountAmount=Math.round((sub*discountRate/100+Number.EPSILON)*100)/100;
 const totals=calculateBill(sub,discountAmount,settings().taxRate);
 document.querySelector('#subtotal').textContent=fmt(sub);
 document.querySelector('#discountAmount').textContent=fmt(totals.discount);
 document.querySelector('#tax').textContent=fmt(totals.tax);
 document.querySelector('#total').textContent=fmt(totals.total);
 const paymentStatus=document.querySelector('#paymentStatus')?.value||cartPaymentStatus;
 const paymentMethod=document.querySelector('#payment')?.value||cartPayment;
 const isCash=paymentMethod==='Cash'&&paymentStatus!=='credit';
 const cashWrap=document.querySelector('#cashTenderWrap');
 const changeRow=document.querySelector('#changeDueRow');
 if(cashWrap)cashWrap.hidden=!isCash;
 if(changeRow)changeRow.hidden=!isCash;
 const changePreview=document.querySelector('#changeDuePreview');
 if(changePreview){
  const amountApplied=paymentStatus==='paid'?totals.total:paymentStatus==='credit'?0:num(document.querySelector('#amountPaid')?.value);
  const tenderInput=document.querySelector('#cashTendered');
  const tenderText=tenderInput?.value?.trim()||'';
  const tendered=tenderText===''?amountApplied:Number(tenderText);
  const change=Number.isFinite(tendered)?Math.round((Math.max(0,tendered-amountApplied)+Number.EPSILON)*100)/100:0;
  changePreview.textContent=fmt(change);
 }
}
async function finishSale(){
 if(!cart.length){alert('Add a book first.');return;}
 for(const x of cart){const b=state.books.find(y=>y.id===x.bookId);if(!b||b.stock<x.qty){alert(`Insufficient stock for ${x.name}`);return;}}
 const sub=subtotal(),discountRate=num(document.querySelector('#discount').value);cartDiscount=discountRate;cartPayment=document.querySelector('#payment').value;cartCustomer=findCustomerByName(document.querySelector('#customerName')?.value,state.customers)?.id||'';
 if(discountRate<0||discountRate>100){alert('Discount must be between 0 and 100 percent.');return;}
 const discountAmount=Math.round((sub*discountRate/100+Number.EPSILON)*100)/100;const totals=calculateBill(sub,discountAmount,settings().taxRate),discount=totals.discount,tax=totals.tax,total=totals.total,cost=sum(cart,x=>x.cost*x.qty);
 if(!Number.isFinite(total)||total<0){alert('Please check discount and totals.');return;}
 const paymentStatus=document.querySelector('#paymentStatus').value;const paymentMethod=document.querySelector('#payment').value;cartPaymentStatus=paymentStatus;
 const selectedCustomer=state.customers.find(customer=>customer.id===cartCustomer)||findCustomerByName(document.querySelector('#customerName')?.value,state.customers);
 const typedCustomerName=(document.querySelector('#customerName')?.value||selectedCustomer?.name||'').trim();
 if(paymentStatus!=='paid'&&!typedCustomerName){alert('Enter a customer name for credit or part-payment sales.');return;}
 let settlement;
 try{
  settlement=calculatePaymentSettlement({
   total,paymentStatus,paymentMethod,
   amountPaidInput:document.querySelector('#amountPaid')?.value,
   cashTenderedInput:document.querySelector('#cashTendered')?.value
  });
 }catch(paymentError){alert(paymentError.message);return;}
 const {amountPaid,amountTendered,changeDue,balanceDue}=settlement;
 cartAmountPaid=amountPaid;
 cartCashTendered=paymentMethod==='Cash'&&paymentStatus!=='credit'?amountTendered:0;
 const sale={id:id('SALE'),invoice:'INV-'+Date.now().toString().slice(-9),date:today(),time:new Date().toLocaleTimeString(),cashierId:currentUser?.id||'',cashierName:currentUser?.name||currentUser?.username||'Not recorded',cashierUsername:currentUser?.username||'',cashierRole:currentUser?.role||'',customerId:selectedCustomer?.id||'',customerName:typedCustomerName||'Walk-in Customer',items:cart.map(x=>({...x})),subtotal:sub,discount,discountRate,tax,total,netSubtotal:totals.netSubtotal,netDiscount:totals.netDiscount,taxRate:totals.rate,taxInclusive:true,cost,profit:totals.revenue-cost,paymentMethod,paymentStatus,amountPaid,amountTendered,changeDue,balanceDue,returned:false};
 // Open the browser print window before any IndexedDB await so Chrome does not
 // block it as a popup after checkout has completed.
 const receiptWindow=prepareReceiptWindow();
 const thermalAtCheckout=thermalPrinterConnected();
 let createdCustomerId='';let saleSaved=false;
 try{
  let account=findCustomerByName(sale.customerName,state.customers);
  if(account){sale.customerId=account.id;cartCustomer=account.id;}
  else if(sale.customerName!=='Walk-in Customer'&&shouldAutoSaveCustomer(sale.customerName,state.sales,paymentStatus,5)){
   account={id:id('CUS'),name:sale.customerName,phone:'',email:'',address:'',notes:paymentStatus==='paid'?'Automatically saved after five named purchases':'Automatically saved for credit account tracking',source:'auto-repeat-customer',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
   await put('customers',account);createdCustomerId=account.id;sale.customerId=account.id;cartCustomer=account.id;
  }
  if(paymentStatus!=='paid'&&!sale.customerId)throw new Error('Customer account could not be created for this credit sale. Please save the customer first.');
  await saveSaleAtomic(sale);saleSaved=true;
  if(sale.customerId){
   const prior=findUnlinkedNamedSales(sale.customerName,state.sales);
   for(const oldSale of prior)await put('sales',{...oldSale,customerId:sale.customerId});
   if(createdCustomerId)await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Auto-save repeat customer',detail:`${sale.customerName} · ${prior.length+1} purchases`});
  }
  cart=[];cartDiscount=0;cartPayment='Cash';cartPaymentStatus='paid';cartAmountPaid=0;cartCashTendered=0;cartCustomer='';await refresh();
  let printStarted=false;
  if(thermalAtCheckout){
   try{await printThermalReceipt(sale,settings());printStarted=true;if(receiptWindow&&!receiptWindow.closed)receiptWindow.close();}
   catch(printerError){if(receiptWindow&&!receiptWindow.closed){alert('Thermal printer failed: '+printerError.message+'\nOpening browser print dialog instead.');printStarted=await receipt(sale,settings(),receiptWindow);}else{alert('Sale saved, but printing failed: '+printerError.message+'. Allow pop-ups and use Sales History → Reprint.');}}
  }else if(receiptWindow&&!receiptWindow.closed){printStarted=await receipt(sale,settings(),receiptWindow);}
  if(!printStarted)alert('Sale saved successfully, but the receipt window was blocked. Allow pop-ups for localhost, then open Sales History and press Reprint.');
  go('pos');
 }catch(e){if(receiptWindow&&!receiptWindow.closed){try{receiptWindow.close();}catch{}}if(createdCustomerId&&!saleSaved){try{await remove('customers',createdCustomerId);}catch{}}alert(saleSaved?'Sale was saved, but a follow-up action needs attention: '+e.message:'Sale was not completed: '+e.message);await refresh();}
}
function salesPage(){
 const rows=state.sales.slice().sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
 layout(`<section class="panel sales-history-panel"><div class="panel-head"><div><h3>Sales history</h3><p>Completed invoices and payment details.</p></div><div class="actions"><button class="secondary" id="exportSales">Export CSV</button><button class="secondary" id="exportSalesTxt">Readable Report</button></div></div><input class="search" id="saleSearch" placeholder="Search invoice number, customer or date"><div id="saleRows"></div></section>`);
 const renderRows=q=>{
  const filtered=rows.filter(x=>(x.invoice+' '+x.date+' '+(x.customerName||'')).toLowerCase().includes(q.toLowerCase()));
  document.querySelector('#saleRows').innerHTML=filtered.length?`<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Items</th><th>Settlement</th><th>Balance due</th><th>Status</th><th>Total</th><th>Actions</th></tr></thead><tbody>${filtered.map(x=>{
   const customer=(state.customers||[]).find(row=>row.id===x.customerId)||(state.customers||[]).find(row=>String(row.name||'').trim().toLowerCase()===String(x.customerName||'').trim().toLowerCase());
   const canSend=hasWhatsAppConsent(customer);
   return `<tr><td><b>${esc(x.invoice)}</b></td><td>${esc(x.date)}</td><td>${esc(x.customerName||'Walk-in Customer')}</td><td>${sum(x.items||[],i=>i.qty)}</td><td>${(x.paymentStatus||'paid')==='credit'?'<span class="stock-badge warn">Credit</span>':(x.paymentStatus==='partial'?'<span class="stock-badge warn">Part paid</span>':'Paid')}</td><td>${fmt(x.balanceDue??((x.paymentStatus||'paid')==='credit'?x.total:0))}</td><td>${x.returned?'<span class="stock-badge warn">Returned</span>':x.returnedAmount?'<span class="stock-badge warn">Partially returned</span>':'<span class="stock-badge">Completed</span>'}</td><td><b>${fmt(x.total)}</b></td><td><div class="people-actions"><button type="button" class="mini" data-send-whatsapp-invoice="${esc(x.id)}" ${canSend?'':'disabled title="Customer WhatsApp opt-in and number required"'}>Send invoice</button><button type="button" class="mini" data-print-sale="${esc(x.id)}">Reprint</button></div></td></tr>`;
  }).join('')}</tbody></table></div>`:'<div class="empty">No matching sales.</div>';
 };
 document.querySelector('#saleSearch').oninput=e=>renderRows(e.target.value);
 document.querySelector('#saleRows').addEventListener('click',async event=>{const sendButton=event.target.closest('[data-send-whatsapp-invoice]');if(sendButton){const sale=rows.find(row=>row.id===sendButton.dataset.sendWhatsappInvoice);if(sale)await sendCustomerWhatsAppInvoice(sale);return;}const button=event.target.closest('[data-print-sale]');if(!button)return;const sale=rows.find(row=>row.id===button.dataset.printSale);if(!sale)return;const printWindow=prepareReceiptWindow();const useThermal=thermalPrinterConnected();try{if(useThermal){await printThermalReceipt(sale,settings());if(printWindow&&!printWindow.closed)printWindow.close();}else if(printWindow){await receipt(sale,settings(),printWindow);}else{alert('Receipt window was blocked. Allow pop-ups for BookPOS and try Reprint again.');}}catch(error){if(printWindow&&!printWindow.closed){alert('Thermal reprint failed: '+error.message+'\nUsing browser print instead.');await receipt(sale,settings(),printWindow);}else alert('Receipt could not be printed: '+error.message+'. Allow pop-ups for BookPOS and try again.');}});
 renderRows('');
 document.querySelector('#exportSales').onclick=()=>{
  const paid=x=>Number(x.amountPaid??((x.paymentStatus||'paid')==='credit'?0:x.total||0));
  const due=x=>Number(x.balanceDue??((x.paymentStatus||'paid')==='credit'?x.total||0:0));
  const headings=['Invoice','Date','Time','Customer','Items','Subtotal','Discount','Tax','Grand Total','Amount Paid','Balance Due','Cost','Profit','Payment Method','Settlement','Refunded','Return Status'];
  const data=rows.map(x=>[
   x.invoice||x.id,x.date,x.time||'',x.customerName||'Walk-in Customer',
   (x.items||[]).map(i=>`${i.name||'Item'} x${i.qty} @ ${fmt(i.price)}`).join(' | '),
   x.subtotal,x.discount,x.tax,x.total,paid(x),due(x),x.cost,x.profit,
   x.paymentMethod,x.paymentStatus||'paid',x.returnedAmount||0,
   x.returned?'Fully returned':x.returnedAmount?'Partially returned':'Not returned'
  ]);
  download(`bookpos-sales-${today()}.csv`,'\uFEFF'+csv([headings,...data]),'text/csv;charset=utf-8');
 };

 document.querySelector('#exportSalesTxt').onclick=()=>{
  const clean=value=>String(value??'').replace(/\s+/g,' ').trim();
  const paid=x=>Number(x.amountPaid??((x.paymentStatus||'paid')==='credit'?0:x.total||0));
  const due=x=>Number(x.balanceDue??((x.paymentStatus||'paid')==='credit'?x.total||0:0));
  const lines=[
   'BOOKPOS - SALES HISTORY REPORT',
   `Generated: ${today()}`,
   `Total invoices: ${rows.length}`,
   '='.repeat(78)
  ];

  rows.forEach((x,index)=>{
   lines.push(
    '',
    `INVOICE ${index+1}: ${clean(x.invoice||x.id)}`,
    '-'.repeat(78),
    `Date: ${clean(x.date)}    Time: ${clean(x.time)}`,
    `Customer: ${clean(x.customerName||'Walk-in Customer')}`,
    `Payment method: ${clean(x.paymentMethod)}`,
    `Settlement: ${clean(x.paymentStatus||'paid')}`,
    '',
    'ITEM DETAILS'
   );

   (x.items||[]).forEach((item,i)=>{
    lines.push(`  ${i+1}. ${clean(item.name||'Item')}`);
    lines.push(`     Code: ${clean(item.code)} | Qty: ${item.qty} | Unit price: ${fmt(item.price)}`);
    lines.push(`     Line total: ${fmt(num(item.price)*num(item.qty))} | Returned qty: ${num(item.returnedQty)}`);
   });

   lines.push(
    '',
    'BILL SUMMARY',
    `Subtotal: ${fmt(x.subtotal)}`,
    `Discount: ${fmt(x.discount)}`,
    `Tax: ${fmt(x.tax)}`,
    `Grand total: ${fmt(x.total)}`,
    `Amount paid: ${fmt(paid(x))}`,
    `Balance due: ${fmt(due(x))}`,
    `Refunded: ${fmt(x.returnedAmount||0)}`,
    `Return status: ${x.returned?'Fully returned':x.returnedAmount?'Partially returned':'Not returned'}`,
    `Cost: ${fmt(x.cost)}`,
    `Profit: ${fmt(x.profit)}`,
    '='.repeat(78)
   );
  });

  lines.push(
   '',
   'OVERALL TOTALS',
   `Total sales: ${fmt(sum(rows,x=>num(x.total)))}`,
   `Total tax: ${fmt(sum(rows,x=>num(x.tax)))}`,
   `Total discounts: ${fmt(sum(rows,x=>num(x.discount)))}`,
   `Total paid: ${fmt(sum(rows,paid))}`,
   `Total outstanding: ${fmt(sum(rows,due))}`,
   `Total refunds: ${fmt(sum(rows,x=>num(x.returnedAmount)))}`,
   `Total profit: ${fmt(sum(rows,x=>num(x.profit)))}`
  );

  download(`bookpos-sales-readable-${today()}.txt`,'\uFEFF'+lines.join('\r\n'),'text/plain;charset=utf-8');
 };
}
function returnsPage(){
 const rows=state.sales.slice().sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
 layout(`<section class="panel"><div class="panel-head"><div><h3>Returns & refunds</h3><p>Return all items or selected quantities; returned stock is restored automatically.</p></div></div><input class="search" id="returnSearch" placeholder="Search invoice number"><div id="returnRows"></div></section>`);
 const draw=q=>{const found=rows.filter(x=>x.invoice.toLowerCase().includes(q.toLowerCase()));document.querySelector('#returnRows').innerHTML=found.length?`<div class="table-wrap"><table><thead><tr><th>Invoice</th><th>Date</th><th>Items</th><th>Total</th><th>Refunded</th><th>Status</th><th>Action</th></tr></thead><tbody>${found.map(x=>{const remaining=(x.items||[]).reduce((n,i)=>n+Math.max(0,Number(i.qty)-Number(i.returnedQty||0)),0);return `<tr><td><b>${esc(x.invoice)}</b></td><td>${esc(x.date)}</td><td>${sum(x.items||[],i=>i.qty)}</td><td>${fmt(x.total)}</td><td>${fmt(x.returnedAmount||0)}</td><td>${remaining===0?'<span class="stock-badge warn">Fully returned</span>':'<span class="stock-badge">'+remaining+' remaining</span>'}</td><td>${remaining===0?'—':`<button class="mini danger" data-return="${x.id}">Return items</button>`}</td></tr>`;}).join('')}</tbody></table></div>`:'<div class="empty">No matching invoices.</div>';};
 draw('');document.querySelector('#returnSearch').oninput=e=>draw(e.target.value);
 document.querySelector('#returnRows').onclick=async e=>{const btn=e.target.closest('[data-return]');if(!btn)return;const sale=state.sales.find(x=>x.id===btn.dataset.return);if(!sale)return;
 const selected=[];for(const line of sale.items||[]){const remaining=Number(line.qty)-Number(line.returnedQty||0);if(remaining<=0)continue;const raw=prompt(`Return quantity for ${line.name} (0-${remaining}). Enter 0 to skip:`,String(remaining));if(raw===null)return;const qty=Number(raw);if(!Number.isSafeInteger(qty)||qty<0||qty>remaining){alert(`Enter a whole number from 0 to ${remaining}.`);return;}if(qty)selected.push({bookId:line.bookId,qty});}
 if(!selected.length){alert('No items selected for return.');return;}
 const refund={id:id('RET'),saleId:sale.id,invoice:sale.invoice,date:today(),time:new Date().toLocaleTimeString(),paymentMethod:sale.paymentMethod};
 try{await saveReturnAtomic(sale,refund,selected);await refresh();go('returns');alert('Selected items returned and stock restored.');}catch(err){alert('Return failed: '+err.message);}
 };
}
function stopPosCameraScanner(){const stop=posScanStop;posScanStop=null;try{stop?.();}catch{}}
function stopInventoryLookupScanner(){const stop=inventoryLookupStop;inventoryLookupStop=null;try{stop?.();}catch{}}
function stopInventoryEntryScanner(){const stop=inventoryEntryStop;inventoryEntryStop=null;try{stop?.();}catch{}}
function stopSupplierPurchaseScanner(){const stop=supplierPurchaseStop;supplierPurchaseStop=null;try{stop?.();}catch{}}
function stopInventoryCameraScanner(){stopInventoryLookupScanner();stopInventoryEntryScanner();stopSupplierPurchaseScanner();}
function showCameraPermissionPrompt(scope,onAllow){
 const existing=document.querySelector('#bookposCameraPermission');
 existing?.remove();
 const overlay=document.createElement('div');
 overlay.id='bookposCameraPermission';
 overlay.className='camera-permission-overlay';
 overlay.innerHTML=`<section class="camera-permission-dialog" role="dialog" aria-modal="true" aria-labelledby="cameraPermissionTitle" aria-describedby="cameraPermissionDescription" tabindex="-1"><div class="camera-permission-symbol" aria-hidden="true">▣</div><div class="camera-permission-eyebrow">BOOKPOS CAMERA SECURITY</div><h2 id="cameraPermissionTitle">Allow camera access?</h2><p id="cameraPermissionDescription">${scope==='pos'?'POS Billing needs camera permission to scan items into the current bill.':scope==='supplier'?'Supplier receiving needs camera permission to scan a product barcode into a purchase.':'Inventory needs camera permission to find or register a product barcode.'} Your camera will only start after you press Allow.</p><div class="camera-permission-current"><span class="camera-permission-dot" id="cameraPermissionDot"></span><div><b id="cameraPermissionState">Checking camera access…</b><small id="cameraPermissionDetail">Checking whether this site is already allowed to use the camera.</small></div></div><div class="camera-permission-help" id="cameraPermissionHelp" hidden><b>How to turn camera access ON in Chrome</b><ol><li>Click the site controls icon beside the address bar.</li><li>Open <b>Site settings</b> and find <b>Camera</b>.</li><li>Select <b>Allow</b>, return to BookPOS and retry.</li></ol><a id="cameraPermissionSettings" target="_blank" rel="noopener">Open Chrome camera settings</a></div><div class="camera-permission-actions"><button type="button" class="secondary" id="cameraPermissionCancel">Keep camera OFF</button><button type="button" class="primary" id="cameraPermissionAllow">Allow camera</button></div><small class="camera-permission-footnote">BookPOS does not record or upload video. Camera access is used for barcode scanning only.</small></section>`;
 document.body.append(overlay);
 const stateEl=overlay.querySelector('#cameraPermissionState');
 const detailEl=overlay.querySelector('#cameraPermissionDetail');
 const dot=overlay.querySelector('#cameraPermissionDot');
 const help=overlay.querySelector('#cameraPermissionHelp');
 const allow=overlay.querySelector('#cameraPermissionAllow');
 const cancel=overlay.querySelector('#cameraPermissionCancel');
 const settingsLink=overlay.querySelector('#cameraPermissionSettings');
 let finished=false,permissionStatus=null;
 const cleanup=()=>{
  if(finished)return;
  finished=true;
  document.removeEventListener('keydown',onKeyDown);
  if(permissionStatus)permissionStatus.onchange=null;
  overlay.remove();
 };
 const finish=allowed=>{
  if(finished)return;
  cleanup();
  if(allowed){
   // Start from the explicit Allow click so the browser prompt follows the user's action.
   try{onAllow?.();}catch(error){console.error('BookPOS camera start failed',error);}
  }
 };
 const onKeyDown=event=>{if(event.key==='Escape')finish(false);};
 allow.addEventListener('click',()=>finish(true));
 cancel.addEventListener('click',()=>finish(false));
 overlay.addEventListener('click',event=>{if(event.target===overlay)finish(false);});
 document.addEventListener('keydown',onKeyDown);
 const secure=window.isSecureContext===true;
 const available=Boolean(navigator.mediaDevices?.getUserMedia);
 if(!secure||!available){
  const reason=!secure?'Camera access requires HTTPS or localhost. Open BookPOS on this PC at http://localhost:5173, or use HTTPS on another device.':'This browser does not provide camera access. Use an updated Chrome or Edge browser.';
  stateEl.textContent='CAMERA UNAVAILABLE';detailEl.textContent=reason;dot.dataset.state='denied';allow.disabled=true;allow.textContent='Camera unavailable';
 }else{
  const showState=state=>{
   dot.dataset.state=state;
   if(state==='granted'){
    stateEl.textContent='CAMERA ACCESS IS ON';detailEl.textContent='Chrome already allows camera access for this BookPOS site.';allow.textContent='Start camera';help.hidden=true;
   }else if(state==='denied'){
    stateEl.textContent='CAMERA ACCESS IS BLOCKED';detailEl.textContent='Chrome has blocked camera access. Change this site permission to Allow, then retry.';allow.textContent='I enabled it — retry';help.hidden=false;
   }else if(state==='prompt'){
    stateEl.textContent='CAMERA ACCESS NOT YET ALLOWED';detailEl.textContent='Press Allow camera. Chrome should show its permission prompt; choose Allow.';allow.textContent='Allow camera';help.hidden=true;
   }else{
    stateEl.textContent='CAMERA PERMISSION STATUS UNKNOWN';detailEl.textContent='This browser does not report permission status. Press Allow and respond to the browser prompt if it appears.';allow.textContent='Allow camera';help.hidden=true;
   }
  };
  showState('unknown');
  const settingsBase=/Edg\//.test(navigator.userAgent)?'edge://settings/content/siteDetails?site=':'chrome://settings/content/siteDetails?site=';
  settingsLink.href=settingsBase+encodeURIComponent(location.origin);
  settingsLink.addEventListener('click',()=>{detailEl.textContent='Camera settings opened in a new tab if supported. Set Camera to Allow, then return and press retry.';});
  if(navigator.permissions?.query){
   navigator.permissions.query({name:'camera'}).then(permission=>{
    permissionStatus=permission;
    if(!finished)showState(permission.state);
    permission.onchange=()=>{if(!finished)showState(permission.state);};
   }).catch(()=>{if(!finished)showState('unknown');});
  }
 }
 allow.focus();
}
function mountBarcodeCamera({area,scope,continuous,onCode,getStop,setStop}){
 if(!area)return;
 const previous=getStop();if(previous){previous();setStop(null);}
 showCameraPermissionPrompt(scope,()=>startBarcodeCamera({area,scope,continuous,onCode,getStop,setStop}));
}
async function startBarcodeCamera({area,scope,continuous,onCode,getStop,setStop}){
 const videoId=scope+'ScanVideo',zoomWrapId=scope+'ZoomWrap',zoomId=scope+'Zoom',torchId=scope+'Torch',stopId=scope+'Stop',statusId=scope+'Status',cameraSelectId=scope+'CameraSelect',compatId=scope+'Compat';
 area.innerHTML=`<div class="camera-box camera-box-enhanced"><div class="camera-preview"><video id="${videoId}" autoplay muted playsinline></video><div class="scan-guide" aria-hidden="true"><span></span></div></div><div class="scan-tools"><label class="camera-select-wrap" id="${cameraSelectId}Wrap">Choose camera<select id="${cameraSelectId}" aria-label="Choose camera"><option value="">Default camera</option></select></label><label id="${zoomWrapId}" hidden>Camera zoom <input id="${zoomId}" type="range" min="1" max="2" step="0.1" value="2"></label><button type="button" class="secondary" id="${torchId}" hidden>Turn on light</button><button type="button" class="secondary camera-compat-button" id="${compatId}">Try compatibility mode (640×480)</button><button type="button" class="secondary" id="${stopId}">Stop ${scope==='pos'?'billing':scope==='supplier'?'supplier purchase':'inventory'} scanner</button><small class="scan-status" id="${statusId}" data-state="starting">Starting camera…</small><small class="scan-tip">Keep the complete barcode inside the guide. Avoid glare and hold steady while the camera focuses.</small></div></div>`;
 let stop=()=>{},cancelled=false,session=0;
 const halt=()=>{if(cancelled)return;cancelled=true;session++;try{stop();}catch{}if(getStop()===halt)setStop(null);};
 setStop(halt);
 const video=area.querySelector('#'+videoId),zoomWrap=area.querySelector('#'+zoomWrapId),zoom=area.querySelector('#'+zoomId),torch=area.querySelector('#'+torchId),status=area.querySelector('#'+statusId),cameraSelect=area.querySelector('#'+cameraSelectId),cameraSelectWrap=area.querySelector('#'+cameraSelectId+'Wrap'),compatButton=area.querySelector('#'+compatId);
 area.querySelector('#'+stopId).onclick=()=>{halt();area.innerHTML='<div class="muted">Camera scanner stopped.</div>';};
 const updateStatus=(message,state='searching')=>{if(status){status.dataset.state=state;status.textContent=message;}};
 const launch=async (deviceId,lowResolution=false)=>{
  if(cancelled)return;
  const token=++session;
  const previous=stop;stop=()=>{};try{previous();}catch{}
  updateStatus(lowResolution?'Retrying camera in compatibility mode…':(deviceId?'Switching camera…':'Requesting camera access…'),'starting');
  let nextStop=()=>{};
  nextStop=await scanWithCamera(video,code=>{
   if(cancelled||token!==session)return;
   if(!continuous&&getStop()===halt)setStop(null);
   updateStatus('Barcode detected: '+code,'detected');
   onCode(code,status);
  },message=>{
   if(cancelled||token!==session)return;
   updateStatus(message,/solid green|scanner warning|camera is busy|not decoded|no barcode/i.test(message)?'warning':'error');
  },{deviceId,lowResolution,continuous,onProgress:message=>{
   if(cancelled||token!==session)return;
   const warning=/solid green|scanner warning|no barcode has been read|camera is live, but no barcode/i.test(message);
   updateStatus(message,warning?'warning':'searching');
  },onReady:features=>{
   if(cancelled||token!==session)return;
   const cameras=Array.isArray(features.cameras)?features.cameras:[];
   if(cameras.length>1){
    const current=features.selectedDeviceId||'';
    cameraSelect.innerHTML=cameras.map((camera,index)=>`<option value="${esc(camera.deviceId)}">${esc(camera.label||'Camera '+(index+1))}</option>`).join('');
    cameraSelect.value=current&&cameras.some(camera=>camera.deviceId===current)?current:cameras[0].deviceId;
    cameraSelectWrap.hidden=false;
   }else{
    cameraSelectWrap.hidden=true;
    cameraSelect.innerHTML='<option value="">Default camera</option>';
   }
   if(features.canZoom){zoomWrap.hidden=false;zoom.min=String(features.minZoom);zoom.max=String(features.maxZoom);zoom.step=String(Math.max(0.1,Number(((features.maxZoom-features.minZoom)/30).toFixed(2))));zoom.value=String(features.currentZoom);zoom.oninput=()=>features.setZoom(zoom.value).catch(()=>updateStatus('This camera does not support zoom right now.','warning'));}else zoomWrap.hidden=true;
   if(features.canTorch){torch.hidden=false;torch.onclick=async()=>{try{const enabled=await features.toggleTorch();torch.textContent=enabled?'Turn off light':'Turn on light';}catch{updateStatus('Torch is not supported by this camera.','warning');}};}else torch.hidden=true;
   updateStatus(`Camera active · ${features.resolution} · ${features.cameraLabel}${features.lowResolution?' · compatibility mode':''}`,'ready');
   if(compatButton)compatButton.onclick=()=>launch(features.selectedDeviceId||deviceId||'',true);
  }});
  if(cancelled||token!==session){try{nextStop();}catch{}}else stop=nextStop;
 };
 cameraSelect.onchange=()=>{const selected=cameraSelect.value;if(selected)launch(selected,false);};
 if(compatButton)compatButton.onclick=()=>launch(cameraSelect.value||'',true);
 await launch('',false);
 if(cancelled)try{stop();}catch{}
}
async function startPosCameraScanner(){
 const area=document.querySelector('#camarea');
 await mountBarcodeCamera({area,scope:'pos',continuous:true,getStop:()=>posScanStop,setStop:v=>{posScanStop=v;},onCode:(code,status)=>{const product=state.books.find(x=>x.code===code||x.isbn===code||x.barcode===code);if(!product){const find=document.querySelector('#find'),matchesArea=document.querySelector('#matches');if(find)find.value=code;if(matchesArea)matchesArea.innerHTML=matches(code);if(status)status.textContent='Barcode '+code+' scanned, but no in-stock product matched. Add it in Inventory or check the product code.';return;}const existing=cart.find(x=>x.bookId===product.id);if(existing&&existing.qty>=product.stock){if(status)status.textContent='No more stock available for '+product.name+'.';return;}addCart(product.id,false);if(status)status.textContent='Added '+product.name+'. Scan the next item or stop the billing scanner.';}});
}
async function startInventoryLookupScanner(){
 stopInventoryEntryScanner();
 const area=document.querySelector('#inventoryCamArea');
 const result=document.querySelector('#inventoryScanResult');
 if(result)result.textContent='Point the camera at one product barcode.';
 await mountBarcodeCamera({area,scope:'inventory',continuous:false,getStop:()=>inventoryLookupStop,setStop:v=>{inventoryLookupStop=v;},onCode:(code,status)=>{
  const found=state.books.find(x=>x.barcode===code||x.code===code||x.isbn===code);
  if(found){
   const search=document.querySelector('#search');if(search)search.value=code;
   renderInventoryRows([found]);
   if(result)result.innerHTML=`<div class="scan-result-card"><span class="scan-result-status">PRODUCT FOUND</span><div><b>${esc(found.name)}</b><small>${esc(found.category||'Books')} · ${esc(found.code)} · Stock: ${num(found.stock)}</small></div><button type="button" class="primary" id="editScannedInventoryProduct">Edit product</button></div>`;
   document.querySelector('#editScannedInventoryProduct')?.addEventListener('click',()=>bookForm(found));
   if(status)status.textContent='Product found. Open Edit product to update its details or stock.';
  }else{
   if(result)result.innerHTML=`<div class="scan-result-card"><span class="scan-result-status new">NEW BARCODE</span><div><b>No matching product found</b><small>Barcode ${esc(code)} is ready to use in a new product record.</small></div><button type="button" class="primary" id="createScannedInventoryProduct">Add this product</button></div>`;
   document.querySelector('#createScannedInventoryProduct')?.addEventListener('click',()=>bookForm(null,code));
   if(status)status.textContent='New barcode captured. Choose Add this product to create its inventory record.';
  }
 }});
}
async function startInventoryEntryScanner(){
 stopInventoryLookupScanner();
 const area=document.querySelector('#bookScanArea');
 await mountBarcodeCamera({area,scope:'entry',continuous:false,getStop:()=>inventoryEntryStop,setStop:v=>{inventoryEntryStop=v;},onCode:(code,status)=>{const field=document.querySelector('#form [name="barcode"]');if(!field)return;const editingProductId=document.querySelector('#form')?.dataset.productId||'';const duplicate=state.books.find(x=>x.id!==editingProductId&&x.barcode===code);if(duplicate){if(status)status.textContent='This barcode already belongs to '+duplicate.name+'. Use a different barcode.';alert('This barcode already belongs to '+duplicate.name+'.');return;}field.value=code;if(status)status.textContent='Barcode captured: '+code+'. Check the field and save the product.';}});
}
function suppliersPurchasesPage(){
 const suppliers=Array.isArray(state.suppliers)?state.suppliers:[];
 const requestedId=String(window.bookposSupplierWorkspaceSelection||'');
 const supplier=suppliers.find(row=>row.id===requestedId)||suppliers[0]||null;

 if(supplier)window.bookposSupplierWorkspaceSelection=supplier.id;

 const purchases=supplier
  ?state.purchases.filter(row=>row.supplierId===supplier.id).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''))
  :[];

 const summary=supplier?summarizeSupplierAccount(supplier,state.purchases,state.ledger):null;
 const purchaseTotal=sum(purchases,row=>num(row.total??(num(row.qty)*num(row.unitCost))));
 const unitsReceived=sum(purchases,row=>num(row.qty));
 const productIds=[...new Set(purchases.map(row=>row.bookId).filter(Boolean))];

 const movements=productIds.map(bookId=>{
  const book=state.books.find(row=>row.id===bookId);
  const received=sum(purchases.filter(row=>row.bookId===bookId),row=>num(row.qty));
  const sold=sum(state.sales,sale=>sum((sale.items||[]).filter(item=>item.bookId===bookId),item=>num(item.qty)));
  return {
   book,
   bookId,
   name:book?.name||purchases.find(row=>row.bookId===bookId)?.bookName||'Product',
   category:book?.category||'—',
   barcode:book?.barcode||book?.code||'—',
   received,
   sold,
   stock:num(book?.stock)
  };
 });

 const unitsSold=sum(movements,row=>row.sold);
 const currentStock=sum(movements,row=>row.stock);

 const billRows=purchases.length?purchases.map(row=>{
  const total=num(row.total??(num(row.qty)*num(row.unitCost)));
  const paid=num(row.amountPaid??((row.paymentStatus||'paid')==='credit'?0:total));
  const balance=num(row.balanceDue??Math.max(0,total-paid));
  const product=state.books.find(book=>book.id===row.bookId);
  const status=balance<=0?'Paid':paid>0?'Part paid':'Credit';
  return `<tr>
   <td>${esc(row.date||'—')}</td>
   <td><b>${esc(row.supplierInvoice||row.reference||row.id)}</b></td>
   <td>${esc(product?.name||row.bookName||'Product')}</td>
   <td>${num(row.qty)}</td>
   <td>${fmt(row.unitCost)}</td>
   <td><b>${fmt(total)}</b></td>
   <td>${fmt(paid)}</td>
   <td>${fmt(balance)}</td>
   <td><span class="supplier-bill-status ${balance>0?'pending':'paid'}">${status}</span></td>
   <td>${esc(row.paymentMethod||'—')}</td>
   <td>${esc(row.note||'—')}</td>
  </tr>`;
 }).join(''):'<tr><td colspan="11" class="supplier-empty-cell">No purchase bills recorded for this supplier yet.</td></tr>';

 const movementRows=movements.length?movements.map(row=>`<tr>
  <td><b>${esc(row.name)}</b></td>
  <td>${esc(row.category)}</td>
  <td><code>${esc(row.barcode)}</code></td>
  <td>${row.received}</td>
  <td>${row.sold}</td>
  <td><b>${row.stock}</b></td>
 </tr>`).join(''):'<tr><td colspan="6" class="supplier-empty-cell">Purchase a product from this supplier to see its stock movement here.</td></tr>';

 const profile=supplier?`
  <div class="supplier-profile-main">
   <div><small>SUPPLIER NAME</small><strong>${esc(supplier.name)}</strong></div>
   <div><small>PHONE</small><span>${esc(supplier.phone||'Not provided')}</span></div>
   <div><small>EMAIL</small><span>${esc(supplier.email||'Not provided')}</span></div>
   <div><small>BUSINESS ADDRESS</small><span>${esc(supplier.address||'Not provided')}</span></div>
   <div class="supplier-profile-notes"><small>NOTES</small><span>${esc(supplier.notes||'No notes saved')}</span></div>
  </div>`:
  '<div class="empty">No supplier saved yet. Add a supplier profile to begin recording purchases.</div>';

 layout(`
  <section class="panel supplier-workspace-panel">
   <div class="panel-head">
    <div>
     <span class="section-eyebrow">SUPPLIER MANAGEMENT</span>
     <h3>Supplier & Purchases</h3>
     <p>Save each supplier once and keep every purchase bill, payment and stock record linked to that supplier.</p>
    </div>
    <div class="supplier-workspace-actions">
     <button type="button" class="primary" id="addSupplier">＋ Add supplier</button>
     ${supplier?'<button type="button" class="secondary" id="editSupplierProfile">Edit profile</button>':''}
     ${supplier?'<button type="button" class="secondary" id="openSupplierAccount">Account history</button>':''}
    </div>
   </div>

   <div class="supplier-selector-row">
    <label>
     Select saved supplier
     <select id="supplierScanAccount">
      <option value="">Choose supplier</option>
      ${suppliers.map(person=>`<option value="${esc(person.id)}" ${person.id===supplier?.id?'selected':''}>${esc(person.name)}</option>`).join('')}
     </select>
    </label>
   </div>

   <div class="supplier-profile-details">
    <span class="section-eyebrow">SAVED SUPPLIER PROFILE</span>
    ${profile}
   </div>
  </section>

  <section class="metrics supplier-workspace-metrics">
   ${card('Purchase bills',String(purchases.length),'Bills linked to selected supplier','▤','sage')}
   ${card('Goods received',String(unitsReceived),'Total units purchased','⇩','green')}
   ${card('Units sold*',String(unitsSold),'Sales of linked products','↗','sage')}
   ${card('Current stock',String(currentStock),'Current inventory of linked products','▥','green')}
   ${card('Amount purchased',fmt(purchaseTotal),'Total supplier bill value','◈','sage')}
   ${card('Payable balance',fmt(Math.max(0,num(summary?.balanceDue))),'Outstanding supplier amount','⇄','brass')}
  </section>

  <section class="panel supplier-purchase-control-panel">
 <div class="panel-head"><div>
  <span class="section-eyebrow">STOCK RECEIVING</span>
  <h3>Receive supplier bill</h3>
  <p>Choose one separate entry method for this supplier.</p>
 </div></div>
 <div class="supplier-workspace-actions">
  <button type="button" class="primary" id="addSupplierPhotoBill" ${supplier?'':'disabled'}>Upload bill photo & extract</button>
  <button type="button" class="secondary" id="addSupplierManualBill" ${supplier?'':'disabled'}>Manual bill entry</button>
 </div>
</section>

  <section class="panel supplier-bills-panel">
   <div class="panel-head">
    <div>
     <span class="section-eyebrow">PURCHASE HISTORY</span>
     <h3>${supplier?'Bills — '+esc(supplier.name):'Supplier purchase bills'}</h3>
     <p>Complete invoice history, quantities, cost, payments and outstanding balances.</p>
    </div>
   </div>
   <div class="table-wrap">
    <table class="supplier-bills-table">
     <thead><tr>
      <th>Date</th><th>Invoice / Reference</th><th>Product</th>
      <th>Qty received</th><th>Unit cost</th><th>Total</th>
      <th>Paid</th><th>Balance</th><th>Status</th><th>Method</th><th>Notes</th>
     </tr></thead>
     <tbody>${billRows}</tbody>
    </table>
   </div>
  </section>

  <section class="panel supplier-movement-panel">
   <div class="panel-head">
    <div>
     <span class="section-eyebrow">PRODUCT MOVEMENT</span>
     <h3>Goods received, sold & remaining</h3>
     <p>Product-level movement for the items purchased from this supplier.</p>
    </div>
   </div>
   <div class="table-wrap">
    <table>
     <thead><tr><th>Product</th><th>Category</th><th>Barcode</th><th>Total received</th><th>Sold*</th><th>Current stock</th></tr></thead>
     <tbody>${movementRows}</tbody>
    </table>
   </div>
   <div class="supplier-movement-note">
    * Sold quantities are calculated using the product's sales history. If the same product is purchased from multiple suppliers, BookPOS currently tracks its stock by product, not by supplier batch, so sold units cannot be attributed exclusively to one supplier.
   </div>
  </section>

  <section class="notice supplier-retention-note">
   <b>Supplier data protection</b>
   <span>Supplier profiles, purchase bills and linked account history remain saved in the existing BookPOS database. Existing records are retained.</span>
  </section>
  <div id="modal"></div>
 `);

 document.querySelector('#addSupplier').onclick=()=>openPersonForm('suppliers',null);
document.querySelector('#addSupplierPhotoBill').onclick=()=>{
  if(supplier)openSupplierPhotoPurchaseForm({supplierId:supplier.id});
 };
 document.querySelector('#addSupplierManualBill').onclick=()=>{
  if(supplier)openPurchaseForm({supplierId:supplier.id});
 };

 document.querySelector('#editSupplierProfile')?.addEventListener('click',()=>{
  if(supplier)openPersonForm('suppliers',supplier);
 });

 document.querySelector('#openSupplierAccount')?.addEventListener('click',()=>{
  if(supplier)openPersonAccount('suppliers',supplier.id);
 });

 document.querySelector('#supplierScanAccount').addEventListener('change',event=>{
  stopSupplierPurchaseScanner();
  window.bookposSupplierWorkspaceSelection=event.target.value;
  suppliersPurchasesPage();
 });

}
function whatsAppReminderButton(person,summary,elementId=''){
 const enabled=num(summary?.balanceDue)>0&&hasWhatsAppConsent(person);
 const target=elementId?' id="'+elementId+'"':' data-whatsapp-reminder="'+esc(person.id)+'"';
 const disabled=enabled?'':' disabled title="Outstanding balance and recorded WhatsApp opt-in required"';
 return '<button type="button" class="mini"'+target+disabled+'>Due reminder</button>';
}
function peoplePage(store){
 if(store==='suppliers'){suppliersPurchasesPage();return;}
 const customerMode=store==='customers';
 const label=customerMode?'customer':'supplier';
 const people=state[store]||[];
 const summaries=people.map(person=>({person,summary:customerMode?summarizeCustomerAccount(person,state.sales,state.returns,state.ledger):summarizeSupplierAccount(person,state.purchases,state.ledger)}));
 const totalDue=sum(summaries,row=>Math.max(0,row.summary.balanceDue));
 const totalReceivable=customerMode?0:sum(summaries,row=>Math.max(0,-row.summary.balanceDue));
 const totalVolume=sum(summaries,row=>customerMode?row.summary.netSales:row.summary.netPurchases);
 const totalAccounts=people.length;
 const columns=customerMode?
  `<th>Customer</th><th>Phone</th><th>Total sales</th><th>Received</th><th>Balance due</th><th>Last activity</th><th>Actions</th>`:
  `<th>Supplier</th><th>Phone</th><th>Total purchases</th><th>Paid</th><th>Shop payable</th><th>Supplier owes shop</th><th>Last activity</th><th>Actions</th>`;
 const rows=summaries.map(({person,summary})=>`<tr>
  <td><b>${esc(person.name)}</b><small>${esc(customerMode?(person.email||person.address||'Customer account'):(person.address||person.email||'Supplier account'))}</small></td>
  <td>${esc(person.phone||'—')}</td>
  <td><b>${fmt(customerMode?summary.netSales:summary.netPurchases)}</b></td>
  <td>${fmt(summary.amountReceived)}</td>
  <td><strong class="${summary.balanceDue>0?'negative':'positive'}">${fmt(Math.max(0,summary.balanceDue))}</strong></td>
  ${customerMode?'':`<td><strong class="${summary.balanceDue<0?'positive':'muted'}">${fmt(Math.max(0,-summary.balanceDue))}</strong></td>`}
  <td>${esc(summary.lastActivity||'—')}</td>
  <td><div class="people-actions"><button class="mini" data-person-view="${esc(person.id)}">Account</button><button class="mini" data-person-edit="${esc(person.id)}">Edit</button>${customerMode?whatsAppReminderButton(person,summary):''}${summary.linkedTransactions?'<span class="muted">History protected</span>':`<button class="mini danger" data-person-delete="${esc(person.id)}">Delete</button>`}</div></td>
 </tr>`).join('');
 const cards=summaries.map(({person,summary})=>`<article class="people-card">
  <div class="people-card-head"><div><b>${esc(person.name)}</b><small>${esc(person.phone||'No phone saved')} · ${esc(customerMode?(person.email||'Customer'):(person.address||'Supplier'))}</small></div><span class="people-card-balance ${summary.balanceDue>0?'is-due':'is-clear'}">${summary.balanceDue>0?'Payable':summary.balanceDue<0?'Receivable':'Clear'} · ${fmt(Math.abs(summary.balanceDue))}</span></div>
  <div class="people-card-stats"><div><small>${customerMode?'Net sales':'Purchases'}</small><b>${fmt(customerMode?summary.netSales:summary.netPurchases)}</b></div><div><small>${customerMode?'Received':'Paid'}</small><b>${fmt(summary.amountReceived)}</b></div></div>
  <div class="people-actions"><button class="secondary" data-person-view="${esc(person.id)}">View full account</button><button class="mini" data-person-edit="${esc(person.id)}">Edit details</button>${customerMode?whatsAppReminderButton(person,summary):''}${summary.linkedTransactions?'':`<button class="mini danger" data-person-delete="${esc(person.id)}">Delete</button>`}</div>
 </article>`).join('');
 layout(`<section class="people-summary-grid metrics">${card(customerMode?'Customers':'Suppliers',String(totalAccounts),customerMode?'Saved customer records':'Saved supplier records','♙','sage')}${card(customerMode?'Net customer sales':'Total purchases',fmt(totalVolume),'Linked invoices and transactions','▤','green')}${card(customerMode?'Total receivable':'Total payable',fmt(totalDue),customerMode?'Amount customers owe':'Amount payable to suppliers','↗','brass')}${!customerMode?card('Supplier receivable',fmt(totalReceivable),'Amount suppliers owe the shop','↘','sage'):''}${card('Account history',String(sum(summaries,row=>row.summary.transactionCount)),'Invoices, payments and returns','⇄','sage')}</section>
 <section class="panel people-panel"><div class="panel-head people-panel-head"><div><span class="section-eyebrow">${customerMode?'CUSTOMER RELATIONSHIPS':'SUPPLIER RELATIONSHIPS'}</span><h3>${customerMode?'Customer accounts':'Supplier accounts'}</h3><p>${customerMode?'Every invoice, payment, return and outstanding balance stays linked to the customer record.':'Track stock bills, supplier payments, returns and the balance payable to each supplier.'}</p></div><button class="primary" id="addPerson">＋ Add ${label}</button></div>
 ${!customerMode?`<div class="supplier-scan-toolbar"><label>Receive from supplier<select id="supplierScanAccount"><option value="">Choose supplier before scanning</option>${people.map(person=>`<option value="${esc(person.id)}">${esc(person.name)}</option>`).join('')}</select></label><button type="button" class="secondary" id="supplierScanStart" ${people.length?'':'disabled'}>▣ Scan product for purchase</button></div><div class="supplier-scanner-panel" id="supplierScannerPanel" hidden><div class="panel-head"><div><b>Supplier purchase scanner</b><p>Scan a product barcode, then record quantity, cost and supplier payment.</p></div><button type="button" class="mini" id="supplierScanClose">✕</button></div><div id="supplierCameraArea"></div><div id="supplierScanResult" class="supplier-scan-result" aria-live="polite"></div></div>`:''}
 ${people.length?`<div class="table-wrap people-table"><table><thead><tr>${columns}</tr></thead><tbody>${rows}</tbody></table></div><div class="people-cards">${cards}</div>`:`<div class="empty">No ${customerMode?'customers':'suppliers'} saved yet. Add the first ${label} to begin keeping a permanent transaction record.</div>`}
 <div id="modal"></div></section>
 <section class="notice people-retention-note"><b>Account history protection</b><span>Records are stored in BookPOS IndexedDB on this browser. Linked accounts cannot be deleted; use regular full backups and keep a copy on another safe device. Cloud sync is required for live records across different devices.</span></section>`);
 document.querySelector('#addPerson').onclick=()=>openPersonForm(store,null);
 document.querySelectorAll('[data-person-view]').forEach(button=>button.onclick=()=>openPersonAccount(store,button.dataset.personView));
 document.querySelectorAll('[data-person-edit]').forEach(button=>button.onclick=()=>openPersonForm(store,people.find(person=>person.id===button.dataset.personEdit)));
 document.querySelectorAll('[data-whatsapp-reminder]').forEach(button=>button.onclick=async()=>{const person=people.find(row=>row.id===button.dataset.whatsappReminder);if(!person)return;const summary=summarizeCustomerAccount(person,state.sales,state.returns,state.ledger);await sendCustomerWhatsAppReminder(person.id,summary.balanceDue);});
 document.querySelectorAll('[data-person-delete]').forEach(button=>button.onclick=async()=>{const person=people.find(row=>row.id===button.dataset.personDelete);if(!person)return;const linked=customerMode?(state.sales.some(sale=>sale.customerId===person.id)||state.ledger.some(entry=>entry.entityType==='customer'&&entry.entityId===person.id)):(state.purchases.some(purchase=>purchase.supplierId===person.id)||state.ledger.some(entry=>entry.entityType==='supplier'&&entry.entityId===person.id));if(linked){alert('This account has transaction history and cannot be deleted.');return;}if(confirm(`Delete ${person.name}?`)){await remove(store,person.id);await go(store);}});
 if(!customerMode){
}
}
function openPersonForm(store,person){
 const customerMode=store==='customers',label=customerMode?'Customer':'Supplier';
 modal(`<div class="panel-head"><div><span class="section-eyebrow">${person?'UPDATE ACCOUNT DETAILS':'NEW ACCOUNT'}</span><h3>${person?'Edit':'Add'} ${label.toLowerCase()}</h3><p>Financial history is kept separately and remains linked to this account.</p></div><button type="button" class="mini" id="personFormClose">✕</button></div><form class="form people-form" id="personForm"><label class="wide">${label} name *<input name="name" required maxlength="100" value="${esc(person?.name||'')}"></label><label>Phone<input name="phone" maxlength="40" value="${esc(person?.phone||'')}"></label>${customerMode?`<label>WhatsApp number<input name="whatsapp" maxlength="30" value="${esc(person?.whatsapp||'')}" placeholder="+92 300 1234567"><small>Use international country code.</small></label><label class="wide whatsapp-consent-row"><input type="checkbox" name="whatsappOptIn" ${person?.whatsappOptIn===true?'checked':''}><span><b>Customer agreed to WhatsApp messages</b><small>Tick only after the customer explicitly agrees to receive invoices and balance reminders. Off by default.</small></span></label>`:''}<label>Email<input name="email" type="email" maxlength="120" value="${esc(person?.email||'')}"></label><label class="wide">${customerMode?'Delivery / billing address':'Business address'}<input name="address" maxlength="240" value="${esc(person?.address||'')}"></label><label class="wide">Notes<textarea name="notes" rows="3" maxlength="1000">${esc(person?.notes||'')}</textarea></label><div class="wide actions"><button type="button" class="secondary" id="personFormCancel">Cancel</button><button class="primary">${person?'Save changes':'Save '+label.toLowerCase()}</button></div></form>`);
 const close=()=>document.querySelector('#modal').innerHTML='';document.querySelector('#personFormClose').onclick=document.querySelector('#personFormCancel').onclick=close;
 document.querySelector('#personForm').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));const now=new Date().toISOString(),whatsappNumber=customerMode?String(data.whatsapp||'').trim():'';const optInRequested=customerMode&&data.whatsappOptIn==='on';const phoneChanged=customerMode&&person&&normalizeWhatsAppNumber(person.whatsapp)!==normalizeWhatsAppNumber(whatsappNumber);if(optInRequested&&!normalizeWhatsAppNumber(whatsappNumber)){alert('Enter a valid international WhatsApp number before recording consent.');return;}if(optInRequested&&person?.whatsappOptIn===true&&phoneChanged){alert('The WhatsApp number changed. Save the new number with permission unchecked, then edit the customer again to record permission for this number.');return;}const whatsappOptIn=optInRequested;const consentChanged=customerMode&&(Boolean(person?.whatsappOptIn)!==whatsappOptIn||(whatsappOptIn&&!person?.whatsappConsentAt));const record={...(person||{}),id:person?.id||id(customerMode?'CUS':'SUP'),name:data.name.trim(),phone:data.phone.trim(),...(customerMode?{whatsapp:whatsappNumber,whatsappOptIn,whatsappConsentAt:whatsappOptIn?(person?.whatsappOptIn?(person.whatsappConsentAt||now):now):null,whatsappConsentBy:whatsappOptIn?(person?.whatsappOptIn?person.whatsappConsentBy:(currentUser?.username||'')):'',}:{}),email:data.email.trim(),address:data.address.trim(),notes:data.notes.trim(),createdAt:person?.createdAt||now,updatedAt:now};try{if(!record.name)throw new Error(label+' name is required.');await put(store,record);await put('audit',{id:id('LOG'),date:now,action:person?'Update '+label.toLowerCase():'Create '+label.toLowerCase(),detail:record.name});if(consentChanged)await appendWhatsAppConsentEvent(record,whatsappOptIn?'granted':'revoked');await refresh();if(!customerMode)window.bookposSupplierWorkspaceSelection=record.id;peoplePage(store);}catch(error){alert(label+' was not saved: '+error.message);}};
}
function openPersonAccount(store,personId){
 const customerMode=store==='customers',person=(state[store]||[]).find(row=>row.id===personId);if(!person)return;
 const summary=customerMode?summarizeCustomerAccount(person,state.sales,state.returns,state.ledger):summarizeSupplierAccount(person,state.purchases,state.ledger);
 const transactions=customerMode?state.sales.filter(row=>row.customerId===personId).sort((a,b)=>(b.date||'').localeCompare(a.date||'')):state.purchases.filter(row=>row.supplierId===personId).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 const ledgerRows=state.ledger.filter(row=>row.entityType===(customerMode?'customer':'supplier')&&row.entityId===personId).sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 const linkedSaleIds=new Set(customerMode?transactions.map(row=>row.id):[]);
 const linkedReturns=customerMode?state.returns.filter(row=>linkedSaleIds.has(row.saleId)):[];
 const transactionRows=transactions.length?transactions.map(row=>`<tr><td>${esc(row.date||'')}</td><td><b>${esc(customerMode?(row.invoice||row.id):(row.supplierInvoice||row.reference||row.id))}</b></td><td>${customerMode?sum(row.items||[],item=>num(item.qty))+' item(s)':esc(row.bookName||'Purchase')}</td><td>${fmt(row.total??(num(row.qty)*num(row.unitCost)))}</td><td>${fmt(row.amountPaid??((row.paymentStatus||'paid')==='credit'?0:(row.total??num(row.qty)*num(row.unitCost))))}</td><td>${fmt(row.balanceDue??0)}</td></tr>`).join(''):'<tr><td colspan="6">No linked invoices or purchases yet.</td></tr>';
 const ledgerLabels={'customer-charge':'Invoice / charge','customer-payment':'Payment received','customer-credit-note':'Return / credit note','supplier-bill':'Supplier bill','supplier-payment':'Payment made','supplier-debit-note':'Supplier return / debit note','supplier-refund-received':'Refund received from supplier'};
 const visibleReturns=getUnledgeredCustomerReturns(ledgerRows,linkedReturns);
 const visibleLedgerRows=ledgerRows.filter(row=>!(row.automatic&&['sale','purchase'].includes(row.sourceType)));
 const activityRows=[...visibleLedgerRows.map(row=>({date:row.date,type:ledgerLabels[row.type]||row.type,note:row.note||'',amount:row.amount,method:row.paymentMethod||'—'})),...visibleReturns.map(row=>({date:row.date,type:'Sales return / refund',note:`Return against ${row.invoice||row.saleId}`,amount:row.total,method:row.paymentMethod||'—'}))].sort((a,b)=>(b.date||'').localeCompare(a.date||''));
 const ledgerTable=activityRows.length?activityRows.map(row=>`<tr><td>${esc(row.date||'')}</td><td>${esc(row.type)}</td><td>${esc(row.note)}</td><td><b>${fmt(row.amount)}</b></td><td>${esc(row.method)}</td></tr>`).join(''):'<tr><td colspan="5">No separate ledger payments or adjustments recorded.</td></tr>';
 const whatsAppEvents=customerMode?state.audit.filter(row=>row.customerId===personId&&['whatsapp-message','whatsapp-consent'].includes(row.channel)).sort((a,b)=>(b.date||'').localeCompare(a.date||'')):[];
 const whatsAppHistoryRows=whatsAppEvents.length?whatsAppEvents.map(row=>`<tr><td>${esc(row.date||'')}</td><td>${esc(row.messageType||'consent')}</td><td>${esc(row.invoice||'—')}</td><td><span class="status-pill ${row.status==='failed'?'status-off':'status-on'}">${esc(row.status||'recorded')}</span></td><td>${esc(row.messageId||row.error||(row.recordedBy?'Recorded by '+row.recordedBy:'•••• '+(row.recipientLast4||'')))}</td></tr>`).join(''):'<tr><td colspan="5">No WhatsApp consent or message events recorded.</td></tr>';
 modal(`<div class="person-account-modal"><div class="panel-head"><div><span class="section-eyebrow">PERMANENT ACCOUNT RECORD</span><h3>${esc(person.name)}</h3><p>${esc(person.phone||'No phone')} · ${esc(person.email||person.address||'No additional contact details')}</p></div><button class="mini" id="personAccountClose">✕</button></div><div class="people-account-metrics">${card(customerMode?'Net sales':'Purchases',fmt(customerMode?summary.netSales:summary.netPurchases),'All linked transactions','▤','sage')}${card(customerMode?'Received':'Paid',fmt(summary.amountReceived),'Recorded payments','↗','green')}${!customerMode?card('Refunds received',fmt(summary.refundsReceived||0),'Cash received back from supplier','↙','sage'):''}${card(customerMode?'Outstanding due':summary.balanceDue<0?'Supplier owes shop':'Payable to supplier',fmt(Math.abs(summary.balanceDue)),customerMode?'Customer owes the shop':summary.balanceDue<0?'Supplier receivable':'Shop owes the supplier','⇄','brass')}${card('Transactions',String(summary.transactionCount),'Invoices and payments','◷','sage')}</div><div class="panel-head account-section-head"><div><h4>${customerMode?'Sales invoices':'Purchase invoices'}</h4><p>Every document stays linked to this account.</p></div><div class="actions account-actions">${currentUser?.role==='admin'&&!summary.linkedTransactions?'<button class="secondary" id="personOpeningBalance">Set opening balance</button>':''}${!customerMode?'<button class="secondary" id="personSupplierCredit">＋ Supplier return / credit note</button>':''}${!customerMode&&summary.balanceDue<0?'<button class="secondary" id="personSupplierRefundReceived">＋ Record refund received</button>':''}${customerMode&&summary.balanceDue>0?whatsAppReminderButton(person,summary,'personWhatsAppReminder'):''}<button class="primary" id="personRecordPayment" ${summary.balanceDue>0?'':'disabled'}>＋ Record ${customerMode?'payment received':'supplier payment'}</button></div></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>${customerMode?'Invoice':'Supplier reference'}</th><th>Items</th><th>Total</th><th>${customerMode?'Received':'Paid'}</th><th>Balance</th></tr></thead><tbody>${transactionRows}</tbody></table></div><div class="account-section-head"><h4>Payments, returns and account movements</h4><p>Append-only account history</p></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Reference / note</th><th>Amount</th><th>Method</th></tr></thead><tbody>${ledgerTable}</tbody></table></div>${customerMode?`<div class="account-section-head"><h4>WhatsApp consent & message history</h4><p>Append-only audit events; they travel with cloud snapshot sync.</p></div><div class="table-wrap"><table><thead><tr><th>Date</th><th>Type</th><th>Invoice</th><th>Status</th><th>Message ID / detail</th></tr></thead><tbody>${whatsAppHistoryRows}</tbody></table></div>`:''}<div class="person-account-note"><b>Keep this history safe</b><span>Account details and linked transactions remain in the local BookPOS database. Download regular full backups; restoring a full backup recovers the account and its history together.</span></div></div>`);
 document.querySelector('#personAccountClose').onclick=()=>{document.querySelector('#modal').innerHTML='';};
 document.querySelector('#personRecordPayment').onclick=()=>openPersonPaymentForm(store,person);
 document.querySelector('#personOpeningBalance')?.addEventListener('click',()=>openPersonOpeningBalanceForm(store,person));
 document.querySelector('#personSupplierCredit')?.addEventListener('click',()=>openSupplierCreditNoteForm(person));
 document.querySelector('#personSupplierRefundReceived')?.addEventListener('click',()=>openSupplierRefundReceivedForm(person));
 document.querySelector('#personWhatsAppReminder')?.addEventListener('click',()=>sendCustomerWhatsAppReminder(person.id,summary.balanceDue));
}
function openPersonOpeningBalanceForm(store,person){
 if(currentUser?.role!=='admin'){alert('Only an Administrator can set opening balances.');return;}
 const customerMode=store==='customers',entityType=customerMode?'customer':'supplier',type=customerMode?'customer-charge':'supplier-bill';
 if(state.ledger.some(row=>row.entityType===entityType&&row.entityId===person.id)){alert('This account already has ledger activity. Use a normal invoice or journal for later changes.');return;}
 modal(`<div class="panel-head"><div><span class="section-eyebrow">STARTING ACCOUNT POSITION</span><h3>${customerMode?'Customer opening receivable':'Supplier opening payable'}</h3><p>${esc(person.name)} · This posts against Opening Balance Equity, not current income or new purchases.</p></div><button type="button" class="mini" id="openingPersonClose">✕</button></div><form class="form" id="personOpeningForm"><label>Date<input type="date" name="date" required value="${today()}"></label><label>Opening ${customerMode?'amount due':'amount payable'}<input type="number" name="amount" required min=".01" step=".01"></label><label class="wide">Reference / note<input name="note" maxlength="240" placeholder="Opening balance brought forward"></label><div class="wide notice">Do not enter the same individual balance again in the combined opening receivables/payables total.</div><div class="wide actions"><button type="button" class="secondary" id="openingPersonCancel">Cancel</button><button class="primary">Post opening balance</button></div></form>`);
 const close=()=>document.querySelector('#modal').innerHTML='';document.querySelector('#openingPersonClose').onclick=document.querySelector('#openingPersonCancel').onclick=close;
 document.querySelector('#personOpeningForm').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget)),entry={id:id('LED'),entityType,entityId:person.id,type,date:data.date,amount:num(data.amount),note:`Opening balance ${customerMode?'receivable':'payable'}${data.note.trim()?': '+data.note.trim():''}`};try{validateLedgerEntry(entry);await saveLedgerEntryAtomic(entry);await refresh();openPersonAccount(store,person.id);}catch(error){alert('Opening balance was not posted: '+error.message);}};
}
function openPersonPaymentForm(store,person){
 const customerMode=store==='customers',entityType=customerMode?'customer':'supplier',type=customerMode?'customer-payment':'supplier-payment',balance=ledgerBalance(state.ledger,entityType,person.id);
 if(balance<=0){alert(customerMode?'This customer has no outstanding balance.':'There is no payable balance for this supplier.');return;}
 modal(`<div class="panel-head"><div><span class="section-eyebrow">ACCOUNT SETTLEMENT</span><h3>${customerMode?'Record customer payment':'Record supplier payment'}</h3><p>${esc(person.name)} · Outstanding ${fmt(balance)}</p></div><button class="mini" id="paymentClose">✕</button></div><form class="form" id="personPaymentForm"><label>Date<input type="date" name="date" required value="${today()}"></label><label>Amount<input type="number" name="amount" required min=".01" max="${balance.toFixed(2)}" step=".01" placeholder="Amount"></label><label>Payment method<select name="paymentMethod"><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Other</option></select></label><label class="wide">Reference / note<input name="note" maxlength="240" placeholder="Receipt or transfer reference"></label><div class="wide actions"><button type="button" class="secondary" id="paymentCancel">Cancel</button><button class="primary">Save payment</button></div></form>`);
 const close=()=>{document.querySelector('#modal').innerHTML='';};document.querySelector('#paymentClose').onclick=document.querySelector('#paymentCancel').onclick=close;
 document.querySelector('#personPaymentForm').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget)),entry={id:id('LED'),entityType,entityId:person.id,type,date:data.date,amount:num(data.amount),paymentMethod:data.paymentMethod,note:data.note.trim()};try{validateLedgerEntry(entry);await saveLedgerEntryAtomic(entry);await refresh();openPersonAccount(store,person.id);}catch(error){alert('Payment was not saved: '+error.message);}};
}
function startSupplierPurchaseScanner(supplierId){
 stopSupplierPurchaseScanner();
 const supplier=(state.suppliers||[]).find(row=>row.id===supplierId);if(!supplier){alert('Choose a valid supplier first.');return;}
 const area=document.querySelector('#supplierCameraArea'),result=document.querySelector('#supplierScanResult');if(result)result.textContent='Scan the product barcode supplied by '+supplier.name+'.';
 mountBarcodeCamera({area,scope:'supplier',continuous:false,getStop:()=>supplierPurchaseStop,setStop:value=>{supplierPurchaseStop=value;},onCode:(code,status)=>{
  const product=state.books.find(row=>row.barcode===code||row.code===code||row.isbn===code);
  if(product){if(result)result.innerHTML=`<div class="scan-result-card"><span class="scan-result-status">PRODUCT FOUND</span><div><b>${esc(product.name)}</b><small>${esc(product.category||'Product')} · Current stock ${num(product.stock)} · Barcode ${esc(code)}</small></div><button type="button" class="primary" id="receiveScannedSupplierProduct">Record purchase</button></div>`;document.querySelector('#receiveScannedSupplierProduct')?.addEventListener('click',()=>openPurchaseForm({bookId:product.id,supplierId}));if(status)status.textContent='Product identified. Enter the received quantity, cost and payment details.';
  }else{if(result)result.innerHTML=`<div class="scan-result-card"><span class="scan-result-status new">NEW PRODUCT BARCODE</span><div><b>Product not found</b><small>${esc(code)} can be added to inventory and then received from ${esc(supplier.name)}.</small></div><button type="button" class="primary" id="addScannedSupplierProduct">Add product & receive stock</button></div>`;document.querySelector('#addScannedSupplierProduct')?.addEventListener('click',()=>bookForm(null,code,{supplierId}));if(status)status.textContent='Unknown barcode captured. Add the product before recording the purchase.';}
 }});
}
function openSupplierCreditNoteForm(supplier){
 if(!supplier?.id)return;
 modal(`<div class="panel-head"><div><span class="section-eyebrow">SUPPLIER ACCOUNT ADJUSTMENT</span><h3>Supplier return / credit note</h3><p>${esc(supplier.name)} · A credit note reduces what the shop owes; any amount beyond payable is shown as receivable from supplier.</p></div><button type="button" class="mini" id="supplierCreditClose">✕</button></div><form class="form" id="supplierCreditForm"><label>Date<input type="date" name="date" required value="${today()}"></label><label>Credit note amount<input type="number" name="amount" required min=".01" step=".01" placeholder="Returned goods / supplier credit"></label><label class="wide">Supplier reference / reason<input name="note" maxlength="240" placeholder="Supplier return invoice or credit reference"></label><div class="wide actions"><button type="button" class="secondary" id="supplierCreditCancel">Cancel</button><button class="primary">Save supplier credit note</button></div></form>`);
 const close=()=>{document.querySelector('#modal').innerHTML='';};document.querySelector('#supplierCreditClose').onclick=document.querySelector('#supplierCreditCancel').onclick=close;
 document.querySelector('#supplierCreditForm').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));const entry={id:id('LED'),entityType:'supplier',entityId:supplier.id,type:'supplier-debit-note',date:data.date,amount:num(data.amount),note:`Supplier credit note${data.note.trim()?': '+data.note.trim():''}`};try{validateLedgerEntry(entry);await saveLedgerEntryAtomic(entry);await refresh();openPersonAccount('suppliers',supplier.id);}catch(error){alert('Supplier credit note was not saved: '+error.message);}};
}

function openSupplierRefundReceivedForm(supplier){
 if(!supplier?.id)return;
 const balance=ledgerBalance(state.ledger,'supplier',supplier.id),receivable=Math.max(0,-balance);
 if(receivable<=0){alert('This supplier does not currently owe the shop a refund.');return;}
 modal(`<div class="panel-head"><div><span class="section-eyebrow">SUPPLIER REFUND RECEIVED</span><h3>Record money received from supplier</h3><p>${esc(supplier.name)} · Receivable ${fmt(receivable)}</p></div><button type="button" class="mini" id="supplierRefundClose">✕</button></div><form class="form" id="supplierRefundForm"><label>Date<input type="date" name="date" required value="${today()}"></label><label>Amount received<input type="number" name="amount" required min=".01" max="${receivable.toFixed(2)}" step=".01"></label><label>Payment method<select name="paymentMethod"><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Other</option></select></label><label class="wide">Reference / note<input name="note" maxlength="240" placeholder="Supplier refund receipt or reference"></label><div class="wide actions"><button type="button" class="secondary" id="supplierRefundCancel">Cancel</button><button class="primary">Save refund received</button></div></form>`);
 const close=()=>{document.querySelector('#modal').innerHTML='';};document.querySelector('#supplierRefundClose').onclick=document.querySelector('#supplierRefundCancel').onclick=close;
 document.querySelector('#supplierRefundForm').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.currentTarget));const entry={id:id('LED'),entityType:'supplier',entityId:supplier.id,type:'supplier-refund-received',date:data.date,amount:num(data.amount),paymentMethod:data.paymentMethod,note:`Refund received from supplier${data.note.trim()?': '+data.note.trim():''}`};try{validateLedgerEntry(entry);await saveLedgerEntryAtomic(entry);await refresh();openPersonAccount('suppliers',supplier.id);}catch(error){alert('Supplier refund was not saved: '+error.message);}};
}

function ledgerPage(){
 const customerDue=state.customers.map(x=>({type:'customer',person:x,balance:ledgerBalance(state.ledger,'customer',x.id)}));
 const supplierDue=state.suppliers.map(x=>({type:'supplier',person:x,balance:ledgerBalance(state.ledger,'supplier',x.id)}));
 const totals=ledgerTotals(state.ledger);
 const nameOf=(type,entityId)=>((type==='customer'?state.customers:state.suppliers).find(x=>x.id===entityId)?.name)||'Unknown account';
 const kindLabel={ 'customer-charge':'Customer charge', 'customer-payment':'Customer payment', 'customer-credit-note':'Customer credit note / return', 'supplier-bill':'Supplier bill', 'supplier-payment':'Supplier payment', 'supplier-debit-note':'Supplier debit note / return' };
 layout(`<section class="metrics">${card('Customer balances due',fmt(totals.customerDue),'Credit sales + manual receipts')}${card('Supplier balances payable',fmt(totals.supplierDue),'Credit purchases + manual payments')}${card('Supplier receivable',fmt(totals.supplierReceivable||0),'Refunds / credits due from suppliers')}${card('Ledger entries',String(state.ledger.length),'All recorded entries')}${card('Accounts tracked',String(state.customers.length+state.suppliers.length),'Customers + suppliers')}</section>
 <section class="panel account-register-panel">
 <div class="panel-head"><div>
  <span class="section-eyebrow">CUSTOMER ACCOUNTS</span>
  <h3>Customers — Receivables</h3>
  <p>Search customers, view their complete history and record payments received.</p>
 </div></div>
 <input class="search" id="customerLedgerSearch" placeholder="Search customer name">
 <div class="table-wrap">
  <table id="customerLedgerTable">
   <thead><tr><th>Customer</th><th>Balance due</th><th>Actions</th></tr></thead>
   <tbody>${customerDue.length?customerDue.map(x=>`<tr data-account-row data-account-search="${esc(x.person.name.toLowerCase())}">
    <td><b>${esc(x.person.name)}</b><small>${esc(x.person.phone||'')}</small></td>
    <td><b>${fmt(Math.max(0,x.balance))}</b></td>
    <td><div class="people-actions">
     <button class="mini" data-open-ledger-account="customer:${esc(x.person.id)}">View account</button>
     <button class="mini" data-add-ledger-account="customer:${esc(x.person.id)}">Add entry</button>
    </div></td>
   </tr>`).join(''):'<tr><td colspan="3">No customers saved yet.</td></tr>'}</tbody>
  </table>
 </div>
</section>

<section class="panel account-register-panel">
 <div class="panel-head"><div>
  <span class="section-eyebrow">SUPPLIER ACCOUNTS</span>
  <h3>Suppliers — Payables & Receivables</h3>
  <p>Search suppliers, view purchase/payment history and record payments made.</p>
 </div></div>
 <input class="search" id="supplierLedgerSearch" placeholder="Search supplier name">
 <div class="table-wrap">
  <table id="supplierLedgerTable">
   <thead><tr><th>Supplier</th><th>Payable</th><th>Supplier owes shop</th><th>Actions</th></tr></thead>
   <tbody>${supplierDue.length?supplierDue.map(x=>`<tr data-account-row data-account-search="${esc(x.person.name.toLowerCase())}">
    <td><b>${esc(x.person.name)}</b><small>${esc(x.person.phone||'')}</small></td>
    <td><b>${fmt(Math.max(0,x.balance))}</b></td>
    <td><b>${fmt(Math.max(0,-x.balance))}</b></td>
    <td><div class="people-actions">
     <button class="mini" data-open-ledger-account="supplier:${esc(x.person.id)}">View account</button>
     <button class="mini" data-add-ledger-account="supplier:${esc(x.person.id)}">Add entry</button>
    </div></td>
   </tr>`).join(''):'<tr><td colspan="4">No suppliers saved yet.</td></tr>'}</tbody>
  </table>
 </div>
</section>
 <section class="panel"><div class="panel-head"><div><h3>Ledger history</h3><p>Entries are append-only in this screen to preserve account history.</p></div><button class="secondary" id="exportLedger">Export CSV</button></div>${state.ledger.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Account</th><th>Entry</th><th>Note</th><th>Amount</th></tr></thead><tbody>${state.ledger.slice().sort((a,b)=>(b.date+b.id).localeCompare(a.date+a.id)).map(x=>`<tr><td>${esc(x.date)}</td><td>${esc(nameOf(x.entityType,x.entityId))}</td><td>${esc(kindLabel[x.type]||x.type)}</td><td>${esc(x.note||'')}</td><td><b>${fmt(x.amount)}</b></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No ledger entries yet.</div>'}</section>
 <section class="notice"><b>Ledger and general accounting</b><span>Customer and supplier balances are operational sub-ledgers linked to the double-entry general ledger. Opening receivables/payables should be entered through Accounting → Set opening balances so they post to Opening Balance Equity rather than current-period revenue or new inventory.</span></section><div id="modal"></div>`);
 const openLedgerEntry=(preferredEntity='',preferredId='')=>{
  if(!state.customers.length&&!state.suppliers.length){
   alert('Add at least one customer or supplier first.');return;
  }

  const options=state.customers.map(x=>`<option value="customer:${esc(x.id)}">Customer — ${esc(x.name)}</option>`).join('')+
   state.suppliers.map(x=>`<option value="supplier:${esc(x.id)}">Supplier — ${esc(x.name)}</option>`).join('');

  modal(`<h3>Add account ledger entry</h3>
   <form id="ledgerForm" class="form">
    <label class="wide">Account<select name="account" required>${options}</select></label>
    <label class="wide">Transaction type<select name="type">
     <option value="customer-charge">Customer invoice / charge</option>
     <option value="customer-payment">Customer payment received</option>
     <option value="supplier-bill">Supplier bill / invoice</option>
     <option value="supplier-payment">Payment made to supplier</option>
     <option value="supplier-debit-note">Supplier return / credit note</option>
     <option value="supplier-refund-received">Refund received from supplier</option>
    </select></label>
    <label>Date<input name="date" type="date" required value="${today()}"></label>
    <label>Amount<input name="amount" type="number" min="0.01" step="0.01" required></label>
    <label class="wide">Note<input name="note" maxlength="240" placeholder="Invoice reference or payment details"></label>
    <div class="wide actions">
     <button type="button" class="secondary" id="cancelLedger">Cancel</button>
     <button class="primary">Save entry</button>
    </div>
   </form>`);

  const form=document.querySelector('#ledgerForm');
  const account=form.elements.account;
  const type=form.elements.type;

  if(preferredEntity&&preferredId){
   const preferred=`${preferredEntity}:${preferredId}`;
   if([...account.options].some(option=>option.value===preferred))account.value=preferred;
  }

  const sync=()=>{
   const [entity]=account.value.split(':');
   const valid=type.value.startsWith('customer-')?'customer':'supplier';
   if(entity!==valid)type.value=entity==='customer'?'customer-charge':'supplier-bill';
  };

  account.onchange=sync;
  sync();
  document.querySelector('#cancelLedger').onclick=()=>document.querySelector('#modal').innerHTML='';

  form.onsubmit=async event=>{
   event.preventDefault();
   const [entityType,entityId]=account.value.split(':');
   const entry={
    id:id('LED'),entityType,entityId,type:type.value,
    date:form.elements.date.value,
    amount:num(form.elements.amount.value),
    note:form.elements.note.value.trim()
   };
   try{
    validateLedgerEntry(entry);
    await saveLedgerEntryAtomic(entry);
    await go('ledger');
   }catch(error){
    alert('Ledger entry not saved: '+error.message);
   }
  };
 };

 document.querySelectorAll('[data-open-ledger-account]').forEach(button=>{
  button.onclick=()=>{
   const [type,accountId]=button.dataset.openLedgerAccount.split(':');
   openPersonAccount(type==='customer'?'customers':'suppliers',accountId);
  };
 });

 document.querySelectorAll('[data-add-ledger-account]').forEach(button=>{
  button.onclick=()=>{
   const [type,accountId]=button.dataset.addLedgerAccount.split(':');
   openLedgerEntry(type,accountId);
  };
 });

 const bindAccountSearch=(inputId,tableId)=>{
  const input=document.querySelector(inputId);
  const table=document.querySelector(tableId);
  input?.addEventListener('input',()=>{
   const query=input.value.trim().toLowerCase();
   table?.querySelectorAll('tbody tr[data-account-row]').forEach(row=>{
    row.hidden=!String(row.dataset.accountSearch||'').includes(query);
   });
  });
 };
 bindAccountSearch('#customerLedgerSearch','#customerLedgerTable');
 bindAccountSearch('#supplierLedgerSearch','#supplierLedgerTable');

 document.querySelector('#exportLedger').onclick=()=>download(`bookpos-ledger-${today()}.csv`,csv([['Date','Account Type','Account ID','Entry Type','Amount','Note'],...state.ledger.map(x=>[x.date,x.entityType,x.entityId,x.type,x.amount,x.note])]),'text/csv');
}
function expensesPage(){layout(`<section class="panel"><div class="panel-head"><div><h3>Business expenses</h3><p>Record shop operating costs.</p></div><button class="primary" id="add">＋ Add expense</button></div>${state.expenses.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Note</th><th>Amount</th></tr></thead><tbody>${state.expenses.slice().reverse().map(x=>`<tr><td>${x.date}</td><td>${esc(x.category)}</td><td>${esc(x.note)}</td><td><b>${fmt(x.amount)}</b></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No expenses recorded yet.</div>'}<div id="modal"></div></section>`);document.querySelector('#add').onclick=()=>{document.querySelector('#modal').innerHTML=`<div class="shade"><form class="modal form" id="f"><h3>Record expense</h3><label>Category<input name="category" required placeholder="Rent, electricity…"></label><label>Amount<input name="amount" type="number" min=".01" step=".01" required></label><label>Payment method<select name="paymentMethod"><option>Cash</option><option>Card</option><option>Bank transfer</option></select></label><label class="wide">Note<input name="note"></label><div class="wide actions"><button type="button" class="secondary" id="cancel">Cancel</button><button class="primary">Save expense</button></div></form></div>`;document.querySelector('#cancel').onclick=()=>document.querySelector('#modal').innerHTML='';document.querySelector('#f').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));await saveExpenseAtomic({id:id('EXP'),date:today(),category:d.category,amount:num(d.amount),note:d.note,paymentMethod:d.paymentMethod||'Cash'});await go('expenses');};};}
function openPurchaseForm({bookId='',supplierId=''}={}){
 openSupplierPurchaseEntry({supplierId,initialBookId:bookId,mode:'manual'});
}
function openSupplierPhotoPurchaseForm({supplierId=''}={}){
 openSupplierPurchaseEntry({supplierId,mode:'photo'});
}
function openSupplierPurchaseEntry({supplierId='',initialBookId='',mode='manual'}={}){
 if(!state.books.length && mode==='manual'){
  alert('Photo entry can create new products; manual entry needs an existing product or a new product row.');
 }
 if(!state.suppliers.length){alert('Add a supplier first.');return;}

 const selectedBook=state.books.find(b=>b.id===initialBookId)||state.books[0]||null;
 const supplierOptions=state.suppliers.map(s=>`<option value="${esc(s.id)}" ${s.id===supplierId?'selected':''}>${esc(s.name)}</option>`).join('');
 let draft=mode==='manual'&&selectedBook?[{bookId:selectedBook.id,qty:1,unitCost:num(selectedBook.cost)}]:[];

 const productOptions=selected=>`
  <option value="">Choose existing product</option>
  ${state.books.map(b=>`<option value="${esc(b.id)}" ${b.id===selected?'selected':''}>${esc(b.name)} · ${esc(b.code||'')}</option>`).join('')}
  <option value="__new__">＋ Create new inventory product</option>`;

 const photoControls=mode==='photo'?`
  <section class="panel wide">
   <h3>Supplier bill photo</h3>
   <p>Upload a clear image of the invoice. OCR suggestions will be reviewed before saving.</p>
   <label class="secondary upload">Choose photo
    <input type="file" id="supplierBillPhoto" accept="image/png,image/jpeg,image/webp" hidden>
   </label>
   <button type="button" class="secondary" id="readSupplierBillPhoto">Read bill & extract products</button>
   <p id="supplierOcrStatus" class="muted">First OCR use may download English recognition data.</p>
   <textarea id="supplierOcrText" rows="5" readonly placeholder="Recognized bill text will appear here."></textarea>
  </section>`:'';

 modal(`<div class="panel-head">
  <div><span class="section-eyebrow">SUPPLIER BILL</span>
   <h3>${mode==='photo'?'Photo bill entry':'Manual bill entry'}</h3>
   <p>${mode==='photo'?'Extract products from the uploaded bill and review them.':'Enter the supplier invoice and each received product manually.'}</p>
  </div><button type="button" class="mini" id="purchaseClose">✕</button>
 </div>
 <form class="form purchase-form" id="purchaseForm">
  <label class="wide">Supplier name<select name="supplierId" required><option value="">Choose supplier</option>${supplierOptions}</select></label>
  <label>Supplier invoice number<input name="supplierInvoice" maxlength="100" placeholder="Invoice / reference"></label>
  <label>Bill date<input name="date" type="date" value="${today()}" required></label>
  ${photoControls}
  <section class="panel wide">
   <div class="panel-head"><div><h3>Products received</h3><p>Existing products are matched to inventory. New products can be created here.</p></div>
    <button type="button" class="secondary" id="purchaseAddRow">＋ Add row</button>
   </div>
   <div id="purchaseItemRows"></div>
   <div class="statement-row"><span>Bill total</span><b id="purchaseBillTotal">${fmt(0)}</b></div>
  </section>
  <label class="wide">Payment status<select name="paymentStatus" id="purchasePaymentStatus">
   <option value="paid">Paid in full</option><option value="partial">Part payment</option><option value="credit">Credit purchase</option>
  </select></label>
  <label class="wide" id="purchasePaidWrap" hidden>Amount paid now
   <input name="amountPaid" type="number" min="0.01" step=".01">
  </label>
  <label>Payment method<select name="paymentMethod"><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Other</option></select></label>
  <label class="wide">Notes<textarea name="note" rows="2" maxlength="500"></textarea></label>
  <div class="wide actions">
   <button type="button" class="secondary" id="purchaseCancel">Cancel</button>
   <button type="submit" class="primary">Save full supplier bill & update stock</button>
  </div>
 </form>`);

 const close=()=>{document.querySelector('#modal').innerHTML='';};
 document.querySelector('#purchaseClose').onclick=close;
 document.querySelector('#purchaseCancel').onclick=close;

 const rows=document.querySelector('#purchaseItemRows');
 const readRows=()=>[...rows.querySelectorAll('[data-purchase-row]')].map(row=>{
  const product=row.querySelector('[data-purchase-product]').value;
  return {
   bookId:product==='__new__'?'':product,
   newProduct:product==='__new__',
   newName:row.querySelector('[data-new-name]').value.trim(),
   category:row.querySelector('[data-new-category]').value,
   qty:Number(row.querySelector('[data-purchase-qty]').value),
   unitCost:Number(row.querySelector('[data-purchase-cost]').value)
  };
 });

 const updateTotal=()=>{
  const total=readRows().reduce((v,x)=>v+
   (Number.isSafeInteger(x.qty)&&x.qty>0&&Number.isFinite(x.unitCost)&&x.unitCost>=0?x.qty*x.unitCost:0),0);
  document.querySelector('#purchaseBillTotal').textContent=fmt(total);
 };

 const renderRows=()=>{
  rows.innerHTML=draft.length?draft.map((x,i)=>`
   <div class="panel wide" data-purchase-row="${i}">
    <div class="panel-head"><b>Bill item ${i+1}</b>
     <button type="button" class="mini danger" data-remove-row="${i}">Remove</button>
    </div>
    <label class="wide">Inventory product<select data-purchase-product>${productOptions(x.bookId)}</select></label>
    <div data-new-product-fields ${x.newProduct?'':'hidden'}>
     <label class="wide">New product name<input data-new-name maxlength="180" value="${esc(x.newName||'')}"></label>
     <label>Category<select data-new-category>${['Books','Stationery','Pens & Pencils','Notebooks & Paper','Art Supplies','Office Supplies','School Supplies','Accessories','Other'].map(v=>`<option ${v===(x.category||'Other')?'selected':''}>${v}</option>`).join('')}</select></label>
    </div>
    <label>Quantity received<input data-purchase-qty type="number" min="1" step="1" required value="${x.qty||1}"></label>
    <label>Supplier unit cost<input data-purchase-cost type="number" min="0" step=".01" required value="${x.unitCost??0}"></label>
    ${x.newProduct?'<small class="muted wide">Selling price will be calculated using your saved profit margin.</small>':''}
   </div>`).join(''):'<div class="empty">No items yet. Add products or upload a photo bill.</div>';
  updateTotal();
 };

 renderRows();
 rows.addEventListener('input',updateTotal);
 rows.addEventListener('change',event=>{
  if(event.target.matches('[data-purchase-product]')){
   const block=event.target.closest('[data-purchase-row]').querySelector('[data-new-product-fields]');
   block.hidden=event.target.value!=='__new__';
  }
  updateTotal();
 });
 rows.addEventListener('click',event=>{
  const button=event.target.closest('[data-remove-row]');
  if(!button)return;
  draft=readRows();
  draft.splice(Number(button.dataset.removeRow),1);
  renderRows();
 });
 document.querySelector('#purchaseAddRow').onclick=()=>{
  draft=readRows();
  draft.push({bookId:'',newProduct:false,qty:1,unitCost:0});
  renderRows();
 };
 document.querySelector('#purchasePaymentStatus').onchange=e=>{
  document.querySelector('#purchasePaidWrap').hidden=e.target.value!=='partial';
 };

 if(mode==='photo'){
  document.querySelector('#readSupplierBillPhoto').onclick=async()=>{
   const file=document.querySelector('#supplierBillPhoto').files?.[0];
   const status=document.querySelector('#supplierOcrStatus');
   if(!file){alert('Choose a supplier bill photo first.');return;}
   if(file.size>8*1024*1024){alert('Image must be 8 MB or smaller.');return;}
   const button=document.querySelector('#readSupplierBillPhoto');
   button.disabled=true;
   status.textContent='Reading supplier bill...';
   try{
    const result=await extractSupplierBillText(file,message=>{status.textContent=message;});
    document.querySelector('#supplierOcrText').value=result.text;
    const parsed=[];
    const skip=/^(subtotal|grand total|total|tax|gst|discount|invoice|date|phone|address|balance|paid|due|terms|page|supplier|customer|amount)\b/i;
    const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

    for(const line of result.text.split(/\r?\n/)){
     const values=[...line.matchAll(/\d[\d,]*(?:\.\d{1,2})?/g)].map(x=>Number(x[0].replace(/,/g,''))).filter(Number.isFinite);
     if(values.length<2||skip.test(line.trim()))continue;

     const name=line.replace(/\d[\d,]*(?:\.\d{1,2})?/g,' ')
      .replace(/\b(rs|pkr|qty|quantity|rate|amount|pcs|pc|no)\b/ig,' ')
      .replace(/[|:;]+/g,' ').replace(/\s+/g,' ').trim();
     if(name.length<3||skip.test(name))continue;

     const qty=values.length>=3?values[values.length-3]:values[0];
     const unitCost=values.length>=3?values[values.length-2]:values[1];
     if(!Number.isSafeInteger(qty)||qty<=0||unitCost<0)continue;

     let best=null;
     const lineName=norm(name);
     for(const book of state.books){
      const bookName=norm(book.name);
      const tokens=bookName.split(' ').filter(t=>t.length>2);
      const score=bookName&&lineName.includes(bookName)?1:
       tokens.length?tokens.filter(t=>lineName.includes(t)).length/tokens.length:0;
      if(score>=0.75&&(!best||score>best.score))best={book,score};
     }
     parsed.push(best
      ?{bookId:best.book.id,qty,unitCost}
      :{newProduct:true,newName:name,category:'Other',qty,unitCost});
    }

    const unique=new Map();
    for(const item of parsed){
     const key=item.bookId||norm(item.newName);
     const prev=unique.get(key);
     if(prev){
      const q=prev.qty+item.qty;
      prev.unitCost=((prev.qty*prev.unitCost)+(item.qty*item.unitCost))/q;
      prev.qty=q;
     }else unique.set(key,{...item});
    }
    draft=[...unique.values()];
    renderRows();
    status.textContent=draft.length
     ?`Found ${draft.length} suggested bill item(s), OCR confidence ${Math.round(result.confidence)}%. Review every row before saving.`
     :'Text was read, but no reliable item rows were detected. Add rows manually below; the OCR text remains available above.';
   }catch(error){
    status.textContent=error.message;
    alert(error.message);
   }finally{button.disabled=false;}
  };
 }

 document.querySelector('#purchaseForm').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget;
  const data=Object.fromEntries(new FormData(form));
  if(!state.suppliers.some(s=>s.id===data.supplierId)){alert('Choose a valid supplier.');return;}

  const formRows=readRows();
  if(!formRows.length){alert('Add at least one bill item.');return;}
  const items=[];
  for(const row of formRows){
   if(!Number.isSafeInteger(row.qty)||row.qty<=0||!Number.isFinite(row.unitCost)||row.unitCost<0){
    alert('Check every item quantity and supplier cost.');return;
   }
   if(row.newProduct){
    if(!row.newName){alert('Enter a name for every new product.');return;}
    const existing=state.books.find(b=>String(b.name||'').trim().toLowerCase()===row.newName.toLowerCase());
    if(existing){alert(`"${row.newName}" already exists. Choose it from the inventory product list instead.`);return;}
    const newId=id('BOOK');
    items.push({
     bookId:newId,qty:row.qty,unitCost:row.unitCost,
     newProduct:{
      id:newId,name:row.newName,category:row.category||'Other',
      brand:'',author:'',isbn:'',barcode:'',unit:'piece',rack:'',
      code:id('BK'),stock:0,cost:0,price:0
     }
    });
   }else{
    if(!state.books.some(b=>b.id===row.bookId)){alert('Choose an existing product or mark it as a new product.');return;}
    items.push({bookId:row.bookId,qty:row.qty,unitCost:row.unitCost});
   }
  }

  const total=items.reduce((sum,x)=>sum+x.qty*x.unitCost,0);
  const paymentStatus=data.paymentStatus;
  const amountPaid=paymentStatus==='paid'?total:paymentStatus==='credit'?0:num(data.amountPaid);
  if(paymentStatus==='partial'&&(!Number.isFinite(amountPaid)||amountPaid<=0||amountPaid>=total)){
   alert('Part payment must be more than zero and less than the bill total.');return;
  }

  const submit=form.querySelector('[type="submit"]');
  submit.disabled=true;
  try{
   await savePurchaseBatchAtomic({
    id:id('PURBILL'),supplierId:data.supplierId,
    supplierInvoice:data.supplierInvoice.trim(),date:data.date,
    paymentStatus,amountPaid,paymentMethod:data.paymentMethod,
    note:data.note.trim(),profitMarginRate:num(settings().profitMarginRate??15),
    billImageName:mode==='photo'?(document.querySelector('#supplierBillPhoto').files?.[0]?.name||''):'',
    items
   });
   window.bookposSupplierWorkspaceSelection=data.supplierId;
   await refresh();
   close();
   await go('suppliers');
   alert('Supplier bill saved. All items, stock, supplier balance and accounting records were updated.');
  }catch(error){
   submit.disabled=false;
   alert('Supplier bill was not saved: '+error.message);
  }
 };
}
function purchasesPage(){suppliersPurchasesPage();}
function reportsPage(){
 const range=window.bookposReportRange||'30';
 const now=new Date();now.setHours(12,0,0,0);
 const sales=filterReportRows(state.sales,range,now);
 const returns=filterReportRows(state.returns,range,now);
 const expenses=filterReportRows(state.expenses,range,now);
 const purchases=filterReportRows(state.purchases,range,now);
 const summary=calculateReportSummary({sales,returns,expenses,purchases,books:state.books});
 const {revenue,taxTotal,discountTotal,cogs,gross,expenseTotal,net,purchaseTotal,totalSales,totalReturns,stockValue}=summary;
 const balances=ledgerTotals(state.ledger);
 const productSales=new Map();
 for(const sale of sales){for(const item of sale.items||[]){const key=item.bookId||item.code||item.name;const row=productSales.get(key)||{name:item.name||key,qty:0,revenue:0};row.qty+=num(item.qty);row.revenue+=num(item.qty)*num(item.price);productSales.set(key,row);}}
 const topProducts=[...productSales.values()].sort((a,b)=>b.qty-a.qty).slice(0,8);
 const categoryTotals=new Map();
 for(const book of state.books){const category=book.category||'Other';const row=categoryTotals.get(category)||{category,products:0,units:0,value:0};row.products++;row.units+=num(book.stock);row.value+=num(book.stock)*num(book.cost);categoryTotals.set(category,row);}
 const stockRows=[...categoryTotals.values()].sort((a,b)=>b.value-a.value);
 const lowStock=state.books.filter(book=>num(book.stock)<=5).sort((a,b)=>num(a.stock)-num(b.stock)).slice(0,12);
 const salesTrend=lastSevenDaySales();
 layout(`<section class="panel report-filter-panel"><div class="panel-head"><div><span class="section-eyebrow">BUSINESS INTELLIGENCE</span><h3>Advanced reports</h3><p>Financial performance, products, stock and supplier activity from recorded transactions.</p></div><div class="actions"><label class="report-range-label">Reporting period<select id="reportRange"><option value="7" ${range==='7'?'selected':''}>Last 7 days</option><option value="30" ${range==='30'?'selected':''}>Last 30 days</option><option value="90" ${range==='90'?'selected':''}>Last 90 days</option><option value="year" ${range==='year'?'selected':''}>This year</option><option value="all" ${range==='all'?'selected':''}>All time</option></select></label><button class="primary" id="exportAdvanced">Export report CSV</button></div></div></section>
 <section class="metrics">${card('Net sales',fmt(revenue),`${sales.length} invoices · after tax`,'↗','green')}${card('Gross profit',fmt(gross),'Net sales less recorded COGS','◈','sage')}${card('Operating expenses',fmt(expenseTotal),`${expenses.length} expense records`,'↘','warning')}${card('Net operating profit',fmt(net),'Gross profit less expenses','∑','brass')}</section>
<section class="metrics">${card('Tax collected',fmt(taxTotal),'Included tax on sales','↗','sage')}${card('Discounts granted',fmt(discountTotal),'Customer discounts','%','warning')}</section>
 <section class="metrics">
${card('Total sales',fmt(totalSales),'Recorded invoice totals','S','green')}
${card('Total returns',fmt(totalReturns),'Returned sales','R','warning')}
${card('Purchases',fmt(purchaseTotal),'Supplier purchases','P','sage')}
${card('Cost of goods sold',fmt(cogs),'Recorded product cost','C','sage')}
${card('Customer receivables',fmt(balances.customerDue),'Outstanding balances','D','warning')}
${card('Supplier payables',fmt(balances.supplierDue),'Outstanding balances','D','warning')}
${card('Stock value',fmt(stockValue),'Current inventory cost','V','brass')}
</section>
 <section class="dashboard-grid"><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">SALES ACTIVITY</span><h3>Last 7 days</h3><p>Daily totals from recorded invoices</p></div><b>${fmt(sum(salesTrend,row=>row.total))}</b></div>${salesTrendChart()}</section><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">PURCHASING</span><h3>Stock received</h3><p>${purchases.length} purchase records in selected period</p></div></div><div class="statement-row"><span>Purchase total</span><b>${fmt(purchaseTotal)}</b></div><div class="statement-row"><span>Supplier payments due</span><b>${fmt(balances.supplierDue)}</b></div><div class="statement-row"><span>Customer receivables</span><b>${fmt(balances.customerDue)}</b></div><button class="link" data-go="accounting">Open financial statements →</button></section></section>
 <section class="dashboard-grid"><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">PRODUCT PERFORMANCE</span><h3>Top-selling products</h3><p>Units and sales value during the selected period</p></div></div>${topProducts.length?`<div class="table-wrap"><table><thead><tr><th>Product</th><th>Units sold</th><th>Sales value</th></tr></thead><tbody>${topProducts.map(row=>`<tr><td><b>${esc(row.name)}</b></td><td>${row.qty}</td><td>${fmt(row.revenue)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No product sales in this period.</div>'}</section>
 <section class="panel"><div class="panel-head"><div><span class="section-eyebrow">STOCK HEALTH</span><h3>Low-stock and out-of-stock</h3><p>Current inventory requiring attention</p></div><span class="count">${lowStock.length}</span></div>${lowStock.length?`<div class="table-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>On hand</th><th>Value</th></tr></thead><tbody>${lowStock.map(row=>`<tr><td><b>${esc(row.name)}</b></td><td>${esc(row.category||'Other')}</td><td class="${num(row.stock)<=0?'negative':'warning-text'}">${num(row.stock)}</td><td>${fmt(num(row.stock)*num(row.cost))}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No products at or below five units.</div>'}</section></section>
 <section class="panel"><div class="panel-head"><div><span class="section-eyebrow">INVENTORY VALUATION</span><h3>Stock by category</h3><p>Current on-hand units × recorded average cost</p></div><b>${fmt(stockValue)}</b></div>${stockRows.length?`<div class="table-wrap"><table><thead><tr><th>Category</th><th>Products</th><th>Units on hand</th><th>Stock value</th></tr></thead><tbody>${stockRows.map(row=>`<tr><td><b>${esc(row.category)}</b></td><td>${row.products}</td><td>${row.units}</td><td>${fmt(row.value)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">Add products to see inventory valuation.</div>'}</section>
 <section class="panel"><div class="panel-head"><div><span class="section-eyebrow">TRANSACTION REGISTER</span><h3>Sales in selected period</h3><p>${sales.length} invoices · ${returns.length} returns · ${expenses.length} expenses</p></div><button class="secondary" id="accountingLink">Open double-entry accounting →</button></div>${salesTable(sales)}</section>`);
 document.querySelector('#reportRange').onchange=event=>{window.bookposReportRange=event.target.value;reportsPage();};
 document.querySelector('#accountingLink').onclick=()=>go('accounting');
 document.querySelector('#exportAdvanced').onclick=()=>download(`bookpos-advanced-report-${today()}.csv`,csv([
  ['Report','Value'],['Period',range],['Total sales',totalSales],['Total returns',totalReturns],['Stock value',stockValue],['Net sales',revenue],['Tax collected',taxTotal],['Discounts granted',discountTotal],['COGS',cogs],['Gross profit',gross],['Expenses',expenseTotal],['Net operating profit',net],['Purchases',purchaseTotal],['Customer receivables',balances.customerDue],['Supplier payables',balances.supplierDue],['Supplier receivables',balances.supplierReceivable||0],[],['Top product','Units','Sales value'],...topProducts.map(row=>[row.name,row.qty,row.revenue]),[],['Inventory category','Products','Units','Value'],...stockRows.map(row=>[row.category,row.products,row.units,row.value]),[],['Low stock product','Category','On hand','Value'],...lowStock.map(row=>[row.name,row.category||'Other',row.stock,num(row.stock)*num(row.cost)])
 ]),'text/csv');
 bindGo();
}
function settingsPage(){const s=settings();layout(`<section class="settings-grid"><section class="panel settings-profile"><div class="panel-head"><div><span class="section-eyebrow">STORE IDENTITY</span><h3>Store profile</h3><p>These details appear on your printed receipts.</p></div><span class="settings-mark">▤</span></div><form id="settings" class="form"><div class="wide store-logo-editor"><div class="store-logo-preview" id="storeLogoPreview">${s.storeLogoDataUrl?`<img src="${esc(s.storeLogoDataUrl)}" alt="Store logo preview">`:`<b>${esc((s.shopName||'BookPOS').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase())}</b>`}</div><div class="store-logo-controls"><b>Shop logo for receipts</b><small>Upload PNG, JPG or WebP. The logo will be printed at the top of every receipt.</small><div class="actions"><label class="secondary upload">Upload logo<input id="storeLogoFile" type="file" accept="image/png,image/jpeg,image/webp" hidden></label><button type="button" class="mini danger" id="removeStoreLogo" ${s.storeLogoDataUrl?'':'disabled'}>Remove logo</button></div></div></div><label class="wide">Shop / business name<input name="shopName" required maxlength="100" value="${esc(s.shopName)}"></label><label>Receipt subtitle<input name="shopSubtitle" maxlength="60" value="${esc(s.shopSubtitle||'BOOKSTORE')}"></label><label>Owner / proprietor<input name="businessOwner" maxlength="100" value="${esc(s.businessOwner||'')}"></label><label>Phone<input name="phone" value="${esc(s.phone)}"></label><label>WhatsApp<input name="whatsapp" value="${esc(s.whatsapp||'')}"></label><label>Email<input name="storeEmail" type="email" value="${esc(s.storeEmail||'')}" placeholder="hello@yourstore.com"></label><label>Business registration / tax ID<input name="businessRegistration" maxlength="80" value="${esc(s.businessRegistration||'')}"></label><label class="wide">Official website for receipt QR<input name="receiptWebsite" type="url" value="${esc(s.receiptWebsite||'')}" placeholder="https://your-official-website.com"><small class="muted">Every receipt prints one QR code that opens this same official website. Invoice number remains plain text.</small></label><label>Currency code<input name="currency" maxlength="3" value="${esc(s.currency)}"></label><label>Receipt paper width<select name="receiptWidth"><option value="58" ${Number(s.receiptWidth||58)===58?'selected':''}>58 mm</option><option value="80" ${Number(s.receiptWidth)===80?'selected':''}>80 mm</option></select></label><label class="wide">Address<input name="address" value="${esc(s.address)}"></label><label>Tax rate (%)<input name="taxRate" type="number" min="0" max="100" step=".01" value="${s.taxRate}"></label><label>Target profit margin (%)<input name="profitMarginRate" type="number" min="0" max="99.99" step=".01" value="${s.profitMarginRate??15}"><small>15% margin makes Rs 85 cost approximately Rs 100 selling price.</small></label><label class="wide">Receipt thank-you line<input name="receiptFooter" value="${esc(s.receiptFooter)}"></label><label class="wide">Store slogan<input name="receiptSlogan" value="${esc(s.receiptSlogan||'')}" placeholder="Books open doors to new worlds."></label><label class="wide">Return & exchange policy<input name="returnPolicy" value="${esc(s.returnPolicy||'')}" placeholder="Items can be returned within 7 days with original receipt."></label><div class="wide actions"><button class="primary">Save store details</button></div></form></section><section class="panel settings-backup"><div class="panel-head"><div><span class="section-eyebrow">DATA SAFETY</span><h3>Backup & restore</h3><p>Keep a secure copy of your store records.</p></div><span class="settings-mark">⇄</span></div><div class="backup-illustration"><span>▤</span><div><b>Your store data stays on this device</b><small>Export a backup regularly and keep it somewhere safe.</small></div></div><button class="secondary full" id="backup">↓ Download full backup (JSON)</button><button class="primary full" id="secureBackup">🔒 Download encrypted backup</button><small class="muted">Encrypted backups use your own password (12+ characters). Keep it safe; BookPOS cannot recover a forgotten password.</small><label class="secondary upload full">↑ Restore from backup<input id="restore" type="file" accept=".json,application/json" hidden></label><button class="danger-btn full" id="wipe">Erase all local data</button><p class="muted settings-warning">Restoring a backup replaces current data. Download a backup before restoring or erasing.</p></section></section><section class="settings-grid advanced-settings-grid"><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">DEVICE PRINTING</span><h3>USB thermal printer</h3><p>Connect a compatible ESC/POS USB printer in Chrome or Edge.</p></div></div><p class="muted" id="printerStatus">${thermalPrinterConnected()?'Printer connected':'No USB thermal printer connected'}</p><div class="actions"><button class="primary" id="connectPrinter" ${thermalPrinterSupported()?'':'disabled'}>Connect USB printer</button><button class="secondary" id="testPrinter" ${thermalPrinterConnected()?'':'disabled'}>Test print</button><button class="secondary" id="disconnectPrinter" ${thermalPrinterConnected()?'':'disabled'}>Disconnect</button></div><small class="muted">Compatibility depends on printer USB class, interface and ESC/POS support. Browser print remains available as fallback.</small></section><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">MULTI-DEVICE CONNECTOR</span><h3>Cloud sync</h3><p>Connect a BookPOS sync server hosted by your business.</p></div></div><form id="syncSettings" class="form"><label class="wide">HTTPS server URL<input name="cloudServerUrl" value="${esc(s.cloudServerUrl||'')}" placeholder="https://sync.yourdomain.com"></label><label class="wide">Access token<input name="cloudToken" type="password" value="${esc(s.cloudToken||'')}" autocomplete="new-password"></label><label class="wide">Store ID<input name="cloudStoreId" required value="${esc(s.cloudStoreId||'STORE-'+id('ID').slice(-8))}"></label><div class="wide actions"><button class="secondary">Save sync settings</button><button type="button" class="primary" id="syncNow">Sync now</button></div></form><small class="muted" id="syncStatus">${esc(s.syncLastAt?'Last sync: '+s.syncLastAt:'Sync server must be hosted and configured before data can sync.')}</small><p class="muted">WhatsApp invoice and due-reminder messages use this server connection. Meta API credentials and approved template settings must be stored on the server only; never paste a Meta access token here.</p></section></section><section class="panel app-update-settings"><div class="panel-head"><div><span class="section-eyebrow">CHROME APP</span><h3>Install & app updates</h3><p>Install BookPOS from Chrome on this phone or computer.</p></div><span class="settings-mark">↻</span></div><div class="backup-illustration"><span>↻</span><div><b>Updates from the BookPOS website</b><small>When a new version is published, Chrome checks the website and refreshes the installed app. Your local store database remains on this browser profile.</small></div></div><button type="button" class="primary" id="installBookPOS">Install BookPOS</button><small class="muted" id="pwaInstallStatus">Open Chrome's menu and choose Install BookPOS or Add to Home screen when the install option is available.</small><button type="button" class="secondary full" id="checkBookPOSUpdates" style="margin-top:10px">Check for app updates</button></section><section class="notice settings-notice"><b>Local storage and security</b><span>Login and roles are enforced by this offline app on this browser. Strong server-side access control and live multi-device sync require hosting the supplied sync server over HTTPS. Do not expose the sync token publicly.</span></section>`);document.querySelector('#checkBookPOSUpdates')?.addEventListener('click',async()=>{try{const registration=await navigator.serviceWorker?.getRegistration(import.meta.env.BASE_URL);if(registration){await registration.update();alert('BookPOS checked for a new website version. If an update is ready, use the Update BookPOS prompt.');}else{alert('Open BookPOS through its HTTPS website in Chrome to enable app updates.');}}catch(error){alert('Could not check for updates: '+error.message);}});refreshPwaInstallUI();let nextStoreLogo=settings().storeLogoDataUrl||'';
 document.querySelector('#storeLogoFile').onchange=async event=>{const file=event.target.files?.[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)){alert('Choose a PNG, JPG or WebP image for the shop logo.');event.target.value='';return;}if(file.size>900*1024){alert('Logo file must be 900 KB or smaller. Resize the image and try again.');event.target.value='';return;}try{nextStoreLogo=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Could not read the logo image.'));reader.readAsDataURL(file);});document.querySelector('#storeLogoPreview').innerHTML=`<img src="${esc(nextStoreLogo)}" alt="Store logo preview">`;document.querySelector('#removeStoreLogo').disabled=false;}catch(error){alert(error.message);}};
 document.querySelector('#removeStoreLogo').onclick=()=>{nextStoreLogo='';document.querySelector('#storeLogoFile').value='';document.querySelector('#storeLogoPreview').innerHTML=`<b>${esc((settings().shopName||'BookPOS').split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase())}</b>`;document.querySelector('#removeStoreLogo').disabled=true;};
 document.querySelector('#settings').onsubmit=async e=>{e.preventDefault();const d=mergeStoreSettings(settings(),Object.fromEntries(new FormData(e.target)));d.storeLogoDataUrl=nextStoreLogo;d.taxRate=num(d.taxRate);d.profitMarginRate=num(d.profitMarginRate??15);if(d.profitMarginRate<0||d.profitMarginRate>=100){alert('Profit margin must be between 0 and 99.99%.');return;}d.currency=d.currency.toUpperCase();d.receiptWidth=Number(d.receiptWidth)===80?80:58;try{d.receiptWebsite=normalizeReceiptWebsite(d.receiptWebsite);}catch(error){alert(error.message);return;}await put('settings',d);alert('Store profile, logo and receipt settings saved.');go('settings');};document.querySelector('#backup').onclick=async()=>download(`bookpos-backup-${today()}.json`,JSON.stringify(await exportAll(),null,2));
 document.querySelector('#secureBackup').onclick=async()=>{
  const password=prompt('Create a password for this encrypted backup (at least 12 characters). Keep it safe; it cannot be recovered.');
  if(password===null)return;
  const confirmation=prompt('Re-enter the backup password to confirm.');
  if(confirmation===null)return;
  if(password!==confirmation){alert('The passwords do not match. No backup was created.');return;}
  try{
   const encrypted=await encryptBackup(await exportAll(),password);
   download(`bookpos-encrypted-backup-${today()}.json`,JSON.stringify(encrypted,null,2));
   alert('Encrypted backup downloaded. Keep your password separate from the backup file.');
  }catch(error){alert('Encrypted backup failed: '+error.message);}
 };
 document.querySelector('#restore').onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
   const raw=JSON.parse(await file.text());
   const encrypted=isEncryptedBackup(raw);
   let incoming=raw,backupPassword='';
   if(encrypted){
    backupPassword=prompt('Enter the password used to encrypt this BookPOS backup.');
    if(backupPassword===null)return;
    incoming=await decryptBackup(raw,backupPassword);
   }
   if(!confirm('Restore backup and replace current data? BookPOS will download a safety backup of the current store first.'))return;
   const current=await exportAll();
   if(encrypted){
    const safety=await encryptBackup(current,backupPassword);
    download(`bookpos-before-restore-encrypted-${today()}-${Date.now()}.json`,JSON.stringify(safety,null,2));
   }else{
    download(`bookpos-before-restore-${today()}-${Date.now()}.json`,JSON.stringify(current,null,2));
   }
   await importAll(incoming);
   alert(encrypted
    ?'Encrypted backup restored. An encrypted pre-restore safety backup was also downloaded.'
    :'Backup restored. A pre-restore safety backup was downloaded to your browser Downloads folder.');
   await refresh();go('dashboard');
  }catch(error){alert('Restore failed: '+error.message);}
  finally{e.target.value='';}
 };document.querySelector('#wipe').onclick=async()=>{if(!confirm('Permanently delete all BookPOS data in this browser? BookPOS will download a safety backup first.'))return;try{const current=await exportAll();download(`bookpos-before-erase-${today()}-${Date.now()}.json`,JSON.stringify(current,null,2));await clearAll();await refresh();alert('Local data erased. A safety backup was downloaded first.');go('dashboard');}catch(error){alert('Erase was not completed: '+error.message);}};document.querySelector('#connectPrinter').onclick=async()=>{try{const device=await connectThermalPrinter();document.querySelector('#printerStatus').textContent=`Connected: ${device.productName} · USB ${device.vendorId.toString(16)}:${device.productId.toString(16)}`;document.querySelector('#testPrinter').disabled=false;document.querySelector('#disconnectPrinter').disabled=false;}catch(error){alert('Printer connection failed: '+error.message);}};document.querySelector('#testPrinter').onclick=async()=>{try{await testThermalPrinter();alert('Test print sent. Check the printer output.');}catch(error){alert(error.message);}};document.querySelector('#disconnectPrinter').onclick=async()=>{await disconnectThermalPrinter();document.querySelector('#printerStatus').textContent='Printer disconnected';document.querySelector('#testPrinter').disabled=true;document.querySelector('#disconnectPrinter').disabled=true;};document.querySelector('#syncSettings').onsubmit=async e=>{e.preventDefault();const d=Object.fromEntries(new FormData(e.target));const next={...settings(),id:'main',cloudServerUrl:d.cloudServerUrl.trim(),cloudToken:d.cloudToken.trim(),cloudStoreId:d.cloudStoreId.trim(),updatedAt:new Date().toISOString()};await put('settings',next);await refresh();alert('Cloud sync settings saved.');};document.querySelector('#syncNow').onclick=async()=>{const status=document.querySelector('#syncStatus');status.textContent='Syncing…';try{const local=await exportAll();const base=await (async()=>{const meta=await all('syncMeta');return meta.find(x=>x.id==='lastSync')?.snapshot||null;})();const localSyncSettings=new Map((local.data.settings||[]).map(row=>[row.id,{cloudServerUrl:row.cloudServerUrl,cloudToken:row.cloudToken,cloudStoreId:row.cloudStoreId,syncLastAt:row.syncLastAt}]));let syncedSnapshot=local;const result=await syncWithServer({serverUrl:settings().cloudServerUrl,token:settings().cloudToken,storeId:settings().cloudStoreId,localSnapshot:local,baseSnapshot:base,applySnapshot:async snapshot=>{syncedSnapshot=snapshot;const restored={...snapshot,data:{...snapshot.data,settings:(snapshot.data.settings||[]).map(row=>({...row,...(localSyncSettings.get(row.id)||{})}))}};await importAll(restored);}});await refresh();await put('syncMeta',{id:'lastSync',snapshot:syncedSnapshot,revision:result.revision,syncedAt:new Date().toISOString()});const next={...settings(),syncLastAt:new Date().toLocaleString()};await put('settings',next);status.textContent='Last sync completed: '+next.syncLastAt;alert('Cloud sync completed.');await refresh();go('settings');}catch(error){status.textContent='Sync not completed: '+error.message;alert('Cloud sync not completed: '+error.message);}};}

function showStoreProfileSetupIfNeeded(){
 if(!currentUser||currentUser.role!=='admin'||settings().profileSetupComplete===true)return false;
 render();
 const existing=document.querySelector('#storeProfileSetupOverlay');
 if(existing)return true;
 const s=settings(),app=document.querySelector('#app');
 if(!app)return false;
 app.insertAdjacentHTML('beforeend',`<div class="shade store-profile-setup-shade" id="storeProfileSetupOverlay"><form class="modal form store-profile-setup-modal" id="storeProfileSetupForm">
 <div class="wide store-profile-setup-heading"><span class="section-eyebrow">FIRST-TIME STORE SETUP</span><h2>Complete your store profile</h2><p>Enter your business details and upload your logo. These details will appear automatically on printed receipts.</p></div>
 <div class="wide store-logo-editor"><div class="store-logo-preview" id="storeSetupLogoPreview">${s.storeLogoDataUrl?`<img src="${esc(s.storeLogoDataUrl)}" alt="Store logo">`:'<b>LOGO</b>'}</div><div class="store-logo-controls"><b>Shop logo *</b><small>PNG, JPG or WebP · Maximum 900 KB</small><label class="secondary upload">Choose shop logo<input id="storeSetupLogo" type="file" accept="image/png,image/jpeg,image/webp" hidden></label></div></div>
 <label class="wide">Shop / business name *<input name="shopName" required maxlength="100" value="${esc(s.shopName)}"></label>
 <label>Receipt subtitle<input name="shopSubtitle" maxlength="60" value="${esc(s.shopSubtitle||'BOOKSTORE')}"></label>
 <label>Owner / proprietor *<input name="businessOwner" required maxlength="100" value="${esc(s.businessOwner||'')}"></label>
 <label>Phone *<input name="phone" required maxlength="40" value="${esc(s.phone||'')}"></label>
 <label>WhatsApp<input name="whatsapp" maxlength="40" value="${esc(s.whatsapp||'')}"></label>
 <label>Email<input name="storeEmail" type="email" maxlength="120" value="${esc(s.storeEmail||'')}"></label>
 <label>Business registration / tax ID<input name="businessRegistration" maxlength="80" value="${esc(s.businessRegistration||'')}"></label>
 <label class="wide">Business address *<input name="address" required maxlength="240" value="${esc(s.address||'')}"></label>
 <label>Currency code *<input name="currency" required minlength="3" maxlength="3" value="${esc(s.currency||'PKR')}"></label>
 <label>Tax rate (%)<input name="taxRate" type="number" min="0" max="100" step=".01" value="${s.taxRate??0}"></label><label>Target profit margin (%)<input name="profitMarginRate" type="number" min="0" max="99.99" step=".01" value="${s.profitMarginRate??15}"></label>
 <label>Receipt paper width<select name="receiptWidth"><option value="58" ${Number(s.receiptWidth||58)===58?'selected':''}>58 mm</option><option value="80" ${Number(s.receiptWidth)===80?'selected':''}>80 mm</option></select></label>
 <label class="wide">Official website for receipt QR<input name="receiptWebsite" type="url" value="${esc(s.receiptWebsite||'')}" placeholder="https://yourstore.com"></label>
 <label class="wide">Receipt thank-you line<input name="receiptFooter" value="${esc(s.receiptFooter||'Thank you for shopping with us!')}"></label>
 <label class="wide">Store slogan<input name="receiptSlogan" value="${esc(s.receiptSlogan||'')}"></label>
 <label class="wide">Return & exchange policy<input name="returnPolicy" value="${esc(s.returnPolicy||'')}"></label>
 <p class="wide muted">Your profile and logo are saved on this device and reused on receipts. You can update them later in Settings.</p>
 <p class="wide auth-error" id="storeProfileSetupError" role="alert"></p>
 <div class="wide actions"><button class="primary full" type="submit">Save profile & continue →</button></div>
 </form></div>`);
 let nextLogo=s.storeLogoDataUrl||'';
 const form=document.querySelector('#storeProfileSetupForm');
 const logoInput=document.querySelector('#storeSetupLogo');
 const preview=document.querySelector('#storeSetupLogoPreview');
 const error=document.querySelector('#storeProfileSetupError');
 logoInput.addEventListener('change',async event=>{
  const file=event.target.files?.[0];if(!file)return;
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)){error.textContent='Choose a PNG, JPG or WebP image.';logoInput.value='';return;}
  if(file.size>900*1024){error.textContent='Logo file must be 900 KB or smaller.';logoInput.value='';return;}
  try{
   nextLogo=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(new Error('Could not read the logo image.'));reader.readAsDataURL(file);});
   preview.innerHTML=`<img src="${esc(nextLogo)}" alt="Store logo preview">`;error.textContent='';
  }catch(e){error.textContent=e.message;}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();error.textContent='';
  if(!nextLogo){error.textContent='Please upload your shop logo to continue.';return;}
  const data=Object.fromEntries(new FormData(form));
  try{
   const updated=mergeStoreSettings(settings(),data);
   updated.storeLogoDataUrl=nextLogo;
   updated.shopName=String(data.shopName||'').trim();
   updated.businessOwner=String(data.businessOwner||'').trim();
   updated.phone=String(data.phone||'').trim();
   updated.address=String(data.address||'').trim();
   updated.currency=String(data.currency||'PKR').trim().toUpperCase();
   if(!/^[A-Z]{3}$/.test(updated.currency))throw new Error('Currency must be a 3-letter code, for example PKR.');
   updated.taxRate=num(data.taxRate);updated.profitMarginRate=num(data.profitMarginRate??15);if(updated.profitMarginRate<0||updated.profitMarginRate>=100)throw new Error('Profit margin must be between 0 and 99.99%.');
   if(updated.taxRate<0||updated.taxRate>100)throw new Error('Tax rate must be between 0 and 100.');
   updated.receiptWidth=Number(data.receiptWidth)===80?80:58;
   updated.receiptWebsite=normalizeReceiptWebsite(data.receiptWebsite||'');
   updated.profileSetupComplete=true;
   updated.profileCompletedAt=new Date().toISOString();
   updated.updatedAt=new Date().toISOString();
   await put('settings',updated);
   try{await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Complete store profile',detail:updated.shopName});}catch{}
   await refresh();
   document.querySelector('#storeProfileSetupOverlay')?.remove();
   view='dashboard';render();
  }catch(e){error.textContent='Profile was not saved: '+e.message;}
 });
 return true;
}
function showAuthenticationScreen(){
 const users=state.users||[],active=users.filter(user=>user.active!==false),firstRun=users.length===0;
 document.querySelector('#app').innerHTML=`<main class="auth-shell auth-center"><section class="auth-card"><div class="auth-brand"><span>▤</span><div><b>BookPOS</b><small>SMART BOOKSTORE MANAGEMENT</small></div></div><span class="section-eyebrow">${firstRun?'FIRST-TIME SECURITY SETUP':'SECURE LOCAL SIGN IN'}</span><h1>${firstRun?'Create your owner account':'Welcome back'}</h1><p>${firstRun?'Create the first Administrator account for this BookPOS device.':'Sign in with your assigned BookPOS username and password.'}</p><form id="authForm" class="form">${firstRun?`<label class="wide">Your name<input name="name" required maxlength="80" autocomplete="name"></label>`:''}<label class="wide">Username<input id="loginUsername" name="username" required maxlength="40" autocomplete="username"></label><label class="wide">Password<input name="password" type="password" required minlength="10" autocomplete="${firstRun?'new-password':'current-password'}"></label>${firstRun?'<label class="wide">Confirm password<input name="confirm" type="password" required minlength="10" autocomplete="new-password"></label>':''}<div class="wide"><button class="primary full" id="authSubmit">${firstRun?'Create Administrator account':'Sign in to BookPOS'}</button></div></form>${!firstRun?`<section class='auth-account-tools'><button type='button' class='secondary full' id='showAddAccount' aria-expanded='false' aria-controls='newLoginAccount'>＋ Add new account</button><form id='newLoginAccount' class='form auth-registration-form' hidden><div class='wide auth-registration-heading'><b>Create a staff account</b><small>An existing Administrator must approve this account with their own login.</small></div><label class='wide'>Full name<input name='newName' required maxlength='80' autocomplete='name'></label><label>New username<input name='newUsername' required maxlength='40' autocomplete='off'></label><label>Access role<select name='newRole'><option value='cashier'>Cashier</option><option value='manager'>Manager</option></select></label><label class='wide'>New password<input name='newPassword' type='password' required minlength='10' maxlength='256' autocomplete='new-password'></label><label class='wide'>Confirm new password<input name='newConfirmPassword' type='password' required minlength='10' maxlength='256' autocomplete='new-password'></label><div class='wide auth-admin-approval'><b>Administrator approval</b><small>Enter the existing Administrator’s credentials to authorise account creation.</small></div><label class='wide'>Administrator username<input name='adminUsername' required maxlength='40' autocomplete='username'></label><label class='wide'>Administrator password<input name='adminPassword' type='password' required minlength='10' maxlength='256' autocomplete='current-password'></label><div class='wide actions'><button type='button' class='secondary' id='cancelNewAccount'>Cancel</button><button type='submit' class='primary' id='createLoginAccount'>Create account</button></div></form><p id='loginAccountStatus' class='auth-account-status' role='status' hidden></p></section><div class='wide pwa-install-area recovery-access'><button type='button' class='secondary full' id='recoverLocalAccess'>Forgot owner login? Recover access</button><small class='muted'>Reset local sign-in accounts only. Store records remain on this device.</small></div>`:'' }<div class="wide pwa-install-area"><button type="button" class="secondary full" id="installBookPOS">Install BookPOS on this device</button><small class="muted" id="pwaInstallStatus">Open Chrome menu → Install BookPOS or Add to Home screen.</small></div><small class="auth-footnote">Passwords are PBKDF2-SHA256 hashed in this browser. This is local-device access control; it does not encrypt IndexedDB or replace server-side authentication.</small>${!active.length&&users.length?'<p class="auth-error">No active user account is available. Restore a backup with an active administrator or contact your system administrator.</p>':''}<p class="auth-error" id="authError" role="alert"></p></section></main>`;
 document.querySelector('#authForm').onsubmit=async event=>{
  event.preventDefault();const data=Object.fromEntries(new FormData(event.target));const error=document.querySelector('#authError');error.textContent='';
  try{
   if(firstRun){if(data.password!==data.confirm)throw new Error('Passwords do not match.');const duplicate=users.some(user=>user.username.toLowerCase()===data.username.trim().toLowerCase());if(duplicate)throw new Error('That username already exists.');const user={id:id('USR'),name:data.name.trim(),username:data.username.trim().toLowerCase(),role:'admin',active:true,passwordRecord:await hashPassword(data.password),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await put('users',user);await refresh();currentUser=createSession(user);installSessionGuard();if(!showStoreProfileSetupIfNeeded())render();return;}
   const username=data.username.trim().toLowerCase();await refresh();const activeUsers=(state.users||[]).filter(row=>row.active!==false);const lockedUntil=getLoginLockout(username);if(lockedUntil)throw new Error(`Too many failed attempts. Try again in ${Math.ceil((lockedUntil-Date.now())/60000)} minutes.`);const user=activeUsers.find(row=>row.username.toLowerCase()===username);if(!user||!await verifyPassword(data.password,user.passwordRecord)){const locked=recordFailedLogin(username);if(locked)throw new Error('Too many failed attempts. This username is locked for 15 minutes.');throw new Error('Username or password is incorrect.');}clearLoginFailures(username);currentUser=createSession(user);installSessionGuard();view='dashboard';if(!showStoreProfileSetupIfNeeded())render();
  }catch(err){error.textContent=err.message;}
 };
   const addAccountButton=document.querySelector('#showAddAccount');
  const addAccountForm=document.querySelector('#newLoginAccount');
  const accountStatus=document.querySelector('#loginAccountStatus');
  addAccountButton?.addEventListener('click',()=>{
   if(!addAccountForm)return;
   addAccountForm.hidden=!addAccountForm.hidden;
   addAccountButton.setAttribute('aria-expanded',String(!addAccountForm.hidden));
   if(!addAccountForm.hidden){if(accountStatus)accountStatus.hidden=true;addAccountForm.querySelector('[name="newName"]')?.focus();}
  });
  document.querySelector('#cancelNewAccount')?.addEventListener('click',()=>{
   addAccountForm?.reset();
   if(addAccountForm)addAccountForm.hidden=true;
   addAccountButton?.setAttribute('aria-expanded','false');
   if(accountStatus)accountStatus.hidden=true;
  });
  addAccountForm?.addEventListener('submit',async event=>{
   event.preventDefault();
   const button=document.querySelector('#createLoginAccount');
   const error=document.querySelector('#authError');
   if(!button||button.disabled)return;
   button.disabled=true;error.textContent='';
   try{
    const data=Object.fromEntries(new FormData(addAccountForm));
    const name=data.newName.trim(),username=data.newUsername.trim().toLowerCase();
    const adminUsername=data.adminUsername.trim().toLowerCase();
    const role=data.newRole;
    if(!name||!username||!adminUsername)throw new Error('Complete all required account fields.');
    if(!['cashier','manager'].includes(role))throw new Error('Choose Cashier or Manager. Administrator accounts can only be created from User Access after sign-in.');
    if(data.newPassword!==data.newConfirmPassword)throw new Error('The new account passwords do not match.');
    if(username===adminUsername)throw new Error('Choose a different username for the new account.');
    await refresh();
    const currentUsers=state.users||[];
    if(currentUsers.some(user=>user.username.toLowerCase()===username))throw new Error('That username already exists.');
    const adminLock=getLoginLockout(adminUsername);
    if(adminLock)throw new Error('Administrator approval is temporarily locked. Try again in '+Math.ceil((adminLock-Date.now())/60000)+' minutes.');
    const admin=currentUsers.find(user=>user.username.toLowerCase()===adminUsername&&user.role==='admin'&&user.active!==false);
    if(!admin||!await verifyPassword(data.adminPassword,admin.passwordRecord)){
     const locked=recordFailedLogin(adminUsername);
     if(locked)throw new Error('Too many failed Administrator approvals. Try again in 15 minutes.');
     throw new Error('Administrator username or password is incorrect.');
    }
    clearLoginFailures(adminUsername);
    const account={id:id('USR'),name,username,role,active:true,passwordRecord:await hashPassword(data.newPassword),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
    await put('users',account);
    await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Create user from sign-in',detail:username+' · '+role+' · approved by '+admin.username});
    clearLoginFailures(username);
    await refresh();
    addAccountForm.reset();
    addAccountForm.hidden=true;
    addAccountButton?.setAttribute('aria-expanded','false');
    const loginUsername=document.querySelector('#loginUsername');
    if(loginUsername)loginUsername.value=username;
    if(accountStatus){accountStatus.textContent='Account "'+name+'" created as '+(role==='manager'?'Manager':'Cashier')+'. Sign in above using the new username and password.';accountStatus.hidden=false;}
   }catch(err){error.textContent=err.message;}
   finally{button.disabled=false;}
  });
document.querySelector('#recoverLocalAccess')?.addEventListener('click',async event=>{
  const button=event.currentTarget;
  const confirmed=window.confirm('Recover BookPOS access on this browser? This removes all saved local login accounts, then lets you create a new Owner account. Books, sales, stock, customers, suppliers, expenses, accounting, settings and audit history will be kept. This does not recover or change accounts on other devices.');
  if(!confirmed)return;
  const phrase=window.prompt('To confirm, type RECOVER BOOKPOS exactly. No business records will be erased.');
  if(phrase!=='RECOVER BOOKPOS'){
   if(phrase!==null)window.alert('Recovery cancelled. The confirmation phrase did not match.');
   return;
  }
  button.disabled=true;
  try{
   await resetLocalUserAccountsForRecovery({
    id:id('LOG'),date:new Date().toISOString(),action:'Recover local owner access',
    detail:'Local user accounts reset; business records and audit history preserved.'
   });
   clearTimeout(sessionIdleTimer);sessionIdleTimer=null;clearSession();currentUser=null;cart=[];
   await refresh();
   showAuthenticationScreen();
   window.alert('Access reset successfully. Create your new Owner account now. Your books, sales, stock and accounting data were kept.');
  }catch(recoveryError){
   const message=document.querySelector('#authError');
   if(message)message.textContent='Access recovery failed: '+recoveryError.message;
   button.disabled=false;
  }
 });
}

function usersPage(){
 if(currentUser?.role!=='admin'){alert('Only an Administrator can manage users.');go('dashboard');return;}
 const activeAdmins=state.users.filter(user=>user.role==='admin'&&user.active!==false).length;
 layout(`<section class="panel"><div class="panel-head"><div><span class="section-eyebrow">ACCESS CONTROL</span><h3>User accounts</h3><p>Manage Administrator, Manager and Cashier access on this device.</p></div><span class="count">${state.users.length} users</span></div><form id="newUser" class="form user-create-form"><label>Name<input name="name" required maxlength="80"></label><label>Username<input name="username" required maxlength="40" autocomplete="username"></label><label>Role<select name="role"><option value="cashier">Cashier</option><option value="manager">Manager</option><option value="admin">Administrator</option></select></label><label>Password<input name="password" type="password" minlength="10" required autocomplete="new-password"></label><div class="wide actions"><button class="primary">＋ Create user</button></div></form><div class="table-wrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Account actions</th></tr></thead><tbody>${state.users.map(user=>`<tr><td><b>${esc(user.name)}</b>${user.id===currentUser.id?' <small>(You)</small>':''}</td><td>${esc(user.username)}</td><td><select class="user-role-select" data-user-role="${esc(user.id)}" ${user.id===currentUser.id?'disabled':''}><option value="cashier" ${user.role==='cashier'?'selected':''}>Cashier</option><option value="manager" ${user.role==='manager'?'selected':''}>Manager</option><option value="admin" ${user.role==='admin'?'selected':''}>Administrator</option></select></td><td><span class="status-pill ${user.active===false?'status-off':'status-on'}">${user.active===false?'Disabled':'Active'}</span></td><td><div class="actions"><button class="mini" data-user-password="${esc(user.id)}">Reset password</button><button class="mini" data-user-toggle="${esc(user.id)}" ${user.id===currentUser.id||user.role==='admin'&&user.active!==false&&activeAdmins<=1?'disabled':''}>${user.active===false?'Enable':'Disable'}</button></div></td></tr>`).join('')}</tbody></table></div></section><section class="notice"><b>Role permissions</b><span>Administrator: all sections. Manager: daily operations, accounting and reports; cannot manage users or system settings. Cashier: overview, billing and sales history. This offline role gate is device-local and is not server-side security.</span></section>`);
 document.querySelector('#newUser').onsubmit=async event=>{event.preventDefault();const data=Object.fromEntries(new FormData(event.target));try{const username=data.username.trim().toLowerCase();if(!username)throw new Error('Username is required.');if(state.users.some(user=>user.username.toLowerCase()===username))throw new Error('Username already exists.');const user={id:id('USR'),name:data.name.trim(),username,role:data.role,active:true,passwordRecord:await hashPassword(data.password),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};await put('users',user);await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Create user',detail:`${username} · ${data.role}`});await go('users');}catch(error){alert(error.message);}};
 document.querySelectorAll('[data-user-role]').forEach(select=>select.onchange=async()=>{const user=state.users.find(row=>row.id===select.dataset.userRole);if(!user)return;if(!['admin','manager','cashier'].includes(select.value)){alert('Invalid role.');render();return;}if(user.id===currentUser.id){alert('You cannot change your own role while signed in.');render();return;}if(user.role==='admin'&&user.active!==false&&select.value!=='admin'&&activeAdmins<=1){alert('At least one active Administrator must remain.');render();return;}const previous=user.role;user.role=select.value;user.updatedAt=new Date().toISOString();await put('users',user);await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Change user role',detail:`${user.username}: ${previous} → ${user.role}`});await refresh();render();});
 document.querySelectorAll('[data-user-password]').forEach(button=>button.onclick=async()=>{const user=state.users.find(row=>row.id===button.dataset.userPassword);if(!user)return;const password=prompt(`Set a new password for ${user.username} (at least 10 characters):`);if(password===null)return;try{user.passwordRecord=await hashPassword(password);user.updatedAt=new Date().toISOString();await put('users',user);await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:'Reset user password',detail:user.username});alert('Password updated. The user must sign in again.');}catch(error){alert(error.message);}});
 document.querySelectorAll('[data-user-toggle]').forEach(button=>button.onclick=async()=>{const user=state.users.find(row=>row.id===button.dataset.userToggle);if(!user)return;if(user.id===currentUser.id){alert('You cannot disable the account currently in use.');return;}if(user.role==='admin'&&user.active!==false&&activeAdmins<=1){alert('At least one active Administrator must remain.');return;}user.active=user.active===false;user.updatedAt=new Date().toISOString();await put('users',user);await put('audit',{id:id('LOG'),date:new Date().toISOString(),action:user.active?'Enable user':'Disable user',detail:user.username});await refresh();render();});
}
function accountingPage(){
 const canEditAccounting=currentUser?.role==='admin';
 let statements;try{statements=financialStatements(state.journalEntries||[],state.accounts||[]);}catch(error){layout(`<section class="panel"><h3>Accounting verification failed</h3><p class="negative">${esc(error.message)}</p><p>Do not use these balances until the chart of accounts and journal records are reconciled.</p></section>`);return;}
 const openingBalanceExists=(state.journalEntries||[]).some(entry=>entry.sourceType==='opening-balance');
 const tb=statements.trialBalance;
 const row=(label,value)=>`<div class="statement-row"><span>${esc(label)}</span><b>${fmt(value)}</b></div>`;
 const income=statements.incomeStatement,bs=statements.balanceSheet;
 layout(`<section class="metrics">${card('Journal entries',String(state.journalEntries.length),'Posted and balanced','⇄','sage')}${card('Total debits',fmt(tb.reduce((sum,row)=>sum+row.debit,0)),'All posted journals','↙','green')}${card('Net income',fmt(income.netIncome),'Journal-based calculation','↗','brass')}${card('Balance sheet difference',fmt(Math.abs(bs.difference)),Math.abs(bs.difference)<.01?'Balanced':'Needs review',Math.abs(bs.difference)<.01?'✓':'!','warning')}</section><section class="dashboard-grid"><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">DOUBLE-ENTRY</span><h3>Trial balance</h3><p>Debits and credits by account</p></div><div class="actions">${canEditAccounting?'<button class="secondary" id="manualJournal">＋ New journal</button><button class="secondary" id="openingBalances" '+(openingBalanceExists?'disabled title="Opening balances already posted; use a general journal for later corrections."':'')+'>'+(openingBalanceExists?'Opening balances set':'Set opening balances')+'</button>':'<span class="muted">Read-only accounting access</span>'}<button class="secondary" id="exportTrial">Export CSV</button></div></div><div class="table-wrap"><table><thead><tr><th>Account</th><th>Debit</th><th>Credit</th></tr></thead><tbody>${tb.map(row=>`<tr><td><b>${row.accountId}</b> · ${esc(row.name)}</td><td>${row.debit?fmt(row.debit):'—'}</td><td>${row.credit?fmt(row.credit):'—'}</td></tr>`).join('')}</tbody><tfoot><tr><th>Total</th><th>${fmt(tb.reduce((sum,row)=>sum+row.debit,0))}</th><th>${fmt(tb.reduce((sum,row)=>sum+row.credit,0))}</th></tr></tfoot></table></div></section><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">PROFITABILITY</span><h3>Income statement</h3><p>All posted journals to date</p></div></div>${row('Sales revenue',income.revenue)}${row('Discounts & returns',income.contraIncome)}${row('Cost of goods sold',income.cogs)}${row('Operating expenses',income.expenses)}<div class="statement-total">${row('Net income',income.netIncome)}</div></section></section><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">FINANCIAL POSITION</span><h3>Balance sheet</h3><p>Assets = Liabilities + Equity</p></div><strong class="${Math.abs(bs.difference)<.01?'positive':'negative'}">${Math.abs(bs.difference)<.01?'Balanced':'Out by '+fmt(Math.abs(bs.difference))}</strong></div><div class="statement-grid"><div><h4>Assets</h4>${tb.filter(r=>r.type==='asset').map(r=>row(r.name,r.balance)).join('')}${row('Total assets',bs.assets)}</div><div><h4>Liabilities & Equity</h4>${tb.filter(r=>r.type==='liability'||r.type==='equity').map(r=>row(r.name,r.credit-r.debit)).join('')}${row('Current net income',income.netIncome)}${row('Total liabilities & equity',bs.liabilities+bs.equity)}</div></div></section><section class="panel"><div class="panel-head"><div><span class="section-eyebrow">AUDITABLE RECORD</span><h3>Journal register</h3><p>Each journal is checked for equal debits and credits.</p></div><button class="secondary" id="exportJournals">Export journal CSV</button></div>${state.journalEntries.length?`<div class="table-wrap"><table><thead><tr><th>Date</th><th>Memo</th><th>Source</th><th>Debits</th><th>Credits</th><th>Status</th></tr></thead><tbody>${state.journalEntries.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(journal=>`<tr><td>${esc(journal.date)}</td><td>${esc(journal.memo)}</td><td>${esc(journal.sourceType||'manual')}</td><td>${fmt(journal.debitTotal)}</td><td>${fmt(journal.creditTotal)}</td><td><span class="status-pill status-on">Balanced</span></td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No accounting entries are posted yet.</div>'}</section><div id="openingBalanceModal"></div><div id="manualJournalModal"></div><section class="notice"><b>Opening balances</b><span>Older transactions are migrated where enough detail exists. ${openingBalanceExists?'Opening balances have already been posted once; use a balanced general journal for later corrections.':'Post verified starting cash, bank, stock, receivables and payables once from your actual books.'}</span></section>`);
 document.querySelector('#manualJournal')?.addEventListener('click',()=>{
  if(currentUser?.role!=='admin'){alert('Only an Administrator can post manual accounting journals.');return;}
  const accountOptions=state.accounts.map(account=>`<option value="${esc(account.id)}">${esc(account.id)} · ${esc(account.name)}</option>`).join('');
  document.querySelector('#manualJournalModal').innerHTML=`<div class="shade"><form class="modal form journal-modal" id="manualJournalForm"><div class="panel-head"><div><h3>New general journal</h3><p>Enter at least two lines. Total debits must equal total credits.</p></div><button type="button" class="mini" id="journalClose">✕</button></div><label>Journal date<input type="date" name="date" value="${today()}" required></label><label class="wide">Memo<input name="memo" required maxlength="140" placeholder="Adjustment or opening correction"></label><div class="wide journal-line-head"><span>Account</span><span>Debit</span><span>Credit</span><span></span></div><div class="wide" id="journalLines">${[0,1].map(()=>`<div class="journal-line"><select name="accountId">${accountOptions}</select><input name="debit" type="number" min="0" step=".01" value="0"><input name="credit" type="number" min="0" step=".01" value="0"><button type="button" class="mini journal-remove" aria-label="Remove journal line" disabled>×</button></div>`).join('')}</div><div class="wide actions"><button type="button" class="secondary" id="addJournalLine">＋ Add line</button><span class="muted" id="journalBalance">Debits and credits must balance.</span></div><div class="wide actions"><button type="button" class="secondary" id="journalCancel">Cancel</button><button class="primary">Post journal</button></div></form></div>`;
  const close=()=>document.querySelector('#manualJournalModal').innerHTML='';
  document.querySelector('#journalClose').onclick=document.querySelector('#journalCancel').onclick=close;
  const lines=document.querySelector('#journalLines');
  document.querySelector('#addJournalLine').onclick=()=>{const row=document.createElement('div');row.className='journal-line';row.innerHTML=`<select name="accountId">${accountOptions}</select><input name="debit" type="number" min="0" step=".01" value="0"><input name="credit" type="number" min="0" step=".01" value="0"><button type="button" class="mini journal-remove" aria-label="Remove journal line">×</button>`;lines.append(row);bindRemove();};
  const bindRemove=()=>lines.querySelectorAll('.journal-remove').forEach(button=>button.onclick=()=>{if(lines.querySelectorAll('.journal-line').length>2){button.closest('.journal-line').remove();updateBalance();}});
  const updateBalance=()=>{const rows=[...lines.querySelectorAll('.journal-line')],debits=rows.reduce((n,row)=>n+num(row.querySelector('[name="debit"]').value),0),credits=rows.reduce((n,row)=>n+num(row.querySelector('[name="credit"]').value),0),difference=Math.round((debits-credits)*100)/100;document.querySelector('#journalBalance').textContent=difference===0&&debits>0?`Balanced · ${fmt(debits)}`:`Difference: ${fmt(Math.abs(difference))}`;};
  bindRemove();lines.addEventListener('input',updateBalance);
  document.querySelector('#manualJournalForm').onsubmit=async event=>{event.preventDefault();if(currentUser?.role!=='admin'){alert('Only an Administrator can post manual accounting journals.');close();return;}const form=event.currentTarget,head=Object.fromEntries(new FormData(form));const entries=[...lines.querySelectorAll('.journal-line')].map(row=>({accountId:row.querySelector('[name="accountId"]').value,debit:num(row.querySelector('[name="debit"]').value),credit:num(row.querySelector('[name="credit"]').value)}));try{const journal=createJournal({id:id('JRN'),date:head.date,memo:head.memo,sourceType:'manual',lines:entries});await saveJournalAtomic(journal);await refresh();alert('Balanced journal posted.');await go('accounting');}catch(error){alert('Journal was not posted: '+error.message);}};
 });
 document.querySelector('#exportTrial').onclick=()=>download(`bookpos-trial-balance-${today()}.csv`,csv([['Account','Name','Type','Debit','Credit'],...tb.map(row=>[row.accountId,row.name,row.type,row.debit,row.credit])]),'text/csv');
 document.querySelector('#exportJournals').onclick=()=>download(`bookpos-journals-${today()}.csv`,csv([['Date','Journal','Memo','Account','Debit','Credit'],...state.journalEntries.flatMap(j=>j.lines.map(line=>[j.date,j.id,j.memo,line.accountId,line.debit,line.credit]))]),'text/csv');
 document.querySelector('#openingBalances')?.addEventListener('click',()=>{if(currentUser?.role!=='admin'){alert('Only an Administrator can set opening balances.');return;}if(openingBalanceExists){alert('Opening balances have already been posted. Use New journal for later corrections.');return;}document.querySelector('#openingBalanceModal').innerHTML=`<div class="shade"><form class="modal form" id="openingForm"><div class="panel-head"><div><h3>Enter opening balances</h3><p>Enter verified balances at the date you started using BookPOS.</p></div><button type="button" class="mini" id="openingClose">✕</button></div><label class="wide">As-at date<input type="date" name="date" value="${today()}" required></label><label>Cash on hand<input name="cash" type="number" min="0" step=".01" value="0"></label><label>Bank balance<input name="bank" type="number" min="0" step=".01" value="0"></label><label>Inventory value<input name="inventory" type="number" min="0" step=".01" value="0"></label><label>Customer receivables<input name="receivable" type="number" min="0" step=".01" value="0"></label><label>Supplier payables<input name="payable" type="number" min="0" step=".01" value="0"></label><div class="wide notice" id="openingEquityPreview">Opening balance equity is calculated from assets less payables.</div><div class="wide actions"><button type="button" class="secondary" id="openingCancel">Cancel</button><button class="primary">Post opening journal</button></div></form></div>`;const close=()=>document.querySelector('#openingBalanceModal').innerHTML='';document.querySelector('#openingClose').onclick=document.querySelector('#openingCancel').onclick=close;const form=document.querySelector('#openingForm');const update=()=>{const d=Object.fromEntries(new FormData(form));const equity=num(d.cash)+num(d.bank)+num(d.inventory)+num(d.receivable)-num(d.payable);document.querySelector('#openingEquityPreview').textContent=`Opening balance equity: ${fmt(equity)} (${equity>=0?'credit':'debit'})`;};form.addEventListener('input',update);form.onsubmit=async event=>{event.preventDefault();if(currentUser?.role!=='admin'){alert('Only an Administrator can set opening balances.');close();return;}const d=Object.fromEntries(new FormData(form)),cash=num(d.cash),bank=num(d.bank),inventory=num(d.inventory),receivable=num(d.receivable),payable=num(d.payable),equity=cash+bank+inventory+receivable-payable;const lines=[{accountId:'1000',debit:cash},{accountId:'1020',debit:bank},{accountId:'1200',debit:inventory},{accountId:'1100',debit:receivable},{accountId:'2000',credit:payable},{accountId:'3090',credit:Math.max(0,equity)},{accountId:'3090',debit:Math.max(0,-equity)}];try{const journal=createJournal({id:'JE-OPENING-'+Date.now(),date:d.date,memo:'Verified opening balances',sourceType:'opening-balance',lines});await saveJournalAtomic(journal);await refresh();alert('Opening balances journal posted and balanced.');await go('accounting');}catch(error){alert('Opening balance was not posted: '+error.message);}};update();});
}

async function init(){try{await refresh();await ensureAccountingSetup();await refresh();const session=readSession();const storedUser=state.users.find(user=>user.id===session?.id&&user.active!==false);currentUser=storedUser?restoreSession(storedUser):null;if(!currentUser&&session)clearSession();if(currentUser)installSessionGuard();if(currentUser&&showStoreProfileSetupIfNeeded())return;render();}catch(e){document.querySelector('#app').innerHTML=`<div class="fatal">BookPOS could not initialize its local database.<br>${esc(e.message)}<br>Use a current Chrome or Edge browser.</div>`;}}
setupPwaInstallAndUpdates();
init();
