import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { money, esc } from './utils.js';

/** Accept a canonical HTTPS website URL; allow HTTP only for localhost testing. */
export function normalizeReceiptWebsite(value = '') {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  let url;
  try { url = new URL(candidate); } catch { throw new Error('Enter a valid official website, e.g. https://yourstore.com'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('Receipt website must be a valid HTTP/HTTPS address without embedded credentials.');
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Use an HTTPS address for your official website.');
  }
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

function receiptQrMarkup(qrData, website) {
  if (!website) return '<p class="qr-not-configured">Official website QR not configured. Add your official website in BookPOS Settings.</p>';
  if (!qrData) return `<p class="qr-not-configured">Could not generate website QR. Visit: ${esc(website)}</p>`;
  return `<div class="website-qr"><img src="${qrData}" alt="Single QR code to official store website"><b>Scan to visit our website</b><small>${esc(website)}</small></div>`;
}

function receiptMoney(value, currency) {
  const amount = Number(value);
  const code = /^[A-Z]{3}$/.test(String(currency || '').toUpperCase())
    ? String(currency).toUpperCase()
    : 'PKR';
  return new Intl.NumberFormat('en-PK', {
    style: 'currency',
    currency: code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(Number.isFinite(amount) ? amount : 0).replace(/\u00a0/g, ' ');
}

function receiptLogoMarkup(settings = {}) {
  const logo = String(settings.storeLogoDataUrl || '').trim();
  if (logo && /^data:image\/(png|jpeg|webp);base64,/i.test(logo)) {
    return `<img class="store-logo" src="${esc(logo)}" alt="${esc(settings.shopName || 'Store')} logo">`;
  }
  const initials = String(settings.shopName || 'BookPOS').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase();
  return `<div class="store-logo-fallback" aria-label="Store logo placeholder">${esc(initials || 'BP')}</div>`;
}

/** Reserve a receipt window synchronously inside the user's click handler.
 * Checkout saves to IndexedDB before printing; opening the window after those
 * awaits loses the browser's transient user activation and Chrome blocks it.
 */
export function prepareReceiptWindow() {
  const win = window.open('', '_blank', 'popup,width=480,height=820');
  if (!win) return null;
  win.document.open();
  win.document.write('<!doctype html><html><head><meta charset="utf-8"><title>BookPOS receipt</title></head><body style="font:14px Arial;padding:24px">Preparing receipt…</body></html>');
  win.document.close();
  return win;
}

export async function receipt(sale, settings = {}, preparedWindow) {
  const win = preparedWindow === undefined ? prepareReceiptWindow() : preparedWindow;
  if (!win || win.closed) {
    if (preparedWindow === undefined) alert('Receipt window was blocked. Allow pop-ups for BookPOS, then use Sales History → Reprint.');
    return false;
  }
  const website = normalizeReceiptWebsite(settings.receiptWebsite || '');
  let qrData = '';
  if (website) {
    try { qrData = await QRCode.toDataURL(website, { width: 280, margin: 2, errorCorrectionLevel: 'M' }); }
    catch { qrData = ''; }
  }
  const width = Number(settings.receiptWidth) === 80 ? 80 : 58;
  const isNarrow = width === 58;
  const cashier = sale.cashierName || sale.cashierUsername || 'Not recorded';
  const customer = sale.customerName || 'Walk-in Customer';
  const amountPaid = Number(sale.amountPaid ?? ((sale.paymentStatus === 'credit') ? 0 : sale.total)) || 0;
  const amountTendered = Number(sale.amountTendered ?? amountPaid) || 0;
  const changeDue = Number(sale.changeDue ?? Math.max(0, amountTendered - amountPaid)) || 0;
  const balanceDue = Number(sale.balanceDue ?? Math.max(0, Number(sale.total) - amountPaid)) || 0;
  const itemRows = (sale.items || []).map((item, index) => {
    const qty = Number(item.qty) || 0;
    const price = Number(item.price) || 0;
    const total = qty * price;
    return `<tr><td class="item-no">${index + 1}</td><td class="item-name">${esc(item.name || 'Product')}</td><td class="qty">${qty}</td><td class="num">${esc(receiptMoney(price, settings.currency))}</td><td class="num">${esc(receiptMoney(total, settings.currency))}</td></tr>`;
  }).join('');
  const businessLines = [
    settings.address && `<p class="store-details">${esc(settings.address)}</p>`,
    settings.phone && `<p class="store-details">Tel: ${esc(settings.phone)}</p>`,
    settings.whatsapp && `<p class="store-details">WhatsApp: ${esc(settings.whatsapp)}</p>`,
    settings.storeEmail && `<p class="store-details">Email: ${esc(settings.storeEmail)}</p>`,
    settings.businessOwner && `<p class="store-details">Owner: ${esc(settings.businessOwner)}</p>`,
    settings.businessRegistration && `<p class="store-details">Reg / Tax ID: ${esc(settings.businessRegistration)}</p>`
  ].filter(Boolean).join('');

  win.document.open();
  let printTriggered = false;
  const triggerPrint = () => {
    if (printTriggered || win.closed) return;
    printTriggered = true;
    win.focus();
    win.setTimeout(() => { if (!win.closed) { try { win.focus(); win.print(); } catch (error) { console.error('Could not open the receipt print dialog:', error); } } }, 300);
  };
  win.addEventListener('load', triggerPrint, { once: true });
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(sale.invoice || 'BookPOS Receipt')}</title><style>
  *{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#171717}body{font-family:Arial,Helvetica,sans-serif;font-size:${isNarrow ? '9px' : '11px'};line-height:1.28;width:calc(${width}mm - 2mm);max-width:calc(${width}mm - 2mm);margin:0 auto;padding:1mm 0 2mm;overflow-wrap:anywhere}.receipt{width:100%;margin:0 auto}.receipt-head{text-align:center;padding:1mm 0 2.2mm;border-bottom:1px dashed #555}.store-logo{display:block;width:auto;height:auto;max-width:${isNarrow ? '21mm' : '26mm'};max-height:${isNarrow ? '17mm' : '21mm'};object-fit:contain;margin:0 auto 1.5mm}.store-logo-fallback{display:grid;place-items:center;width:12mm;height:12mm;border:1px solid #32292F;border-radius:3mm;margin:0 auto 1.5mm;background:#32292F;color:#99E1D9;font-size:14px;font-weight:900}.shop-name{font-size:${isNarrow ? '13px' : '18px'};line-height:1.12;font-weight:900;letter-spacing:.35px;text-transform:uppercase;margin:0 0 1mm;color:#111;overflow-wrap:anywhere}.shop-subtitle{font-size:${isNarrow ? '8px' : '10px'};letter-spacing:1.6px;font-weight:800;margin:0 0 1.5mm;color:#222}.store-details{font-size:${isNarrow ? '8px' : '10px'};line-height:1.25;margin:1mm 0;overflow-wrap:anywhere}.rule{border:0;border-top:1px dashed #555;margin:2mm 0}.meta{display:grid;grid-template-columns:24% 3% minmax(0,1fr);gap:1mm 1px;align-items:start;font-size:${isNarrow ? '8px' : '10px'};line-height:1.25}.meta b{font-weight:800;white-space:normal}.meta .value{min-width:0;overflow-wrap:anywhere;word-break:break-word}.items{width:100%;table-layout:fixed;border-collapse:collapse;margin:2mm 0 1.5mm;font-size:${isNarrow ? '7.3px' : '9.5px'};line-height:1.22}.items col.item-no{width:5%}.items col.item-name{width:${isNarrow ? '30%' : '38%'}}.items col.qty{width:${isNarrow ? '12%' : '10%'}}.items col.price{width:${isNarrow ? '27%' : '24%'}}.items col.total{width:${isNarrow ? '26%' : '23%'}}.items th{border-bottom:1px solid #111;padding:1.3mm .35mm 1.5mm;text-align:right;font-weight:900;vertical-align:bottom}.items th:nth-child(1),.items th:nth-child(2){text-align:left}.items th:nth-child(3){white-space:nowrap;word-break:keep-all;text-align:center}.items td{padding:1.3mm .35mm;vertical-align:top;border-bottom:1px dotted #bbb}.items .item-no{text-align:left}.items .item-name{text-align:left;overflow-wrap:anywhere;word-break:normal}.items .qty{text-align:center;white-space:nowrap;word-break:keep-all;font-variant-numeric:tabular-nums;font-weight:800}.items .num{text-align:right;white-space:normal;overflow-wrap:anywhere;word-break:break-word;font-variant-numeric:tabular-nums}.summary{border-top:1px solid #333;padding-top:1.5mm}.line{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:2mm;margin:1.2mm 0;font-size:${isNarrow ? '8.5px' : '10px'};line-height:1.22}.line span{min-width:0;overflow-wrap:anywhere}.line b{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.grand{font-size:${isNarrow ? '11px' : '15px'};font-weight:900;border-top:1.5px solid #111;border-bottom:1.5px solid #111;padding:2mm 0;margin:2mm 0}.grand b{font-size:inherit}.payment{padding:1mm 0}.website-qr{text-align:center;border-top:1px dashed #555;margin-top:2mm;padding-top:2mm;break-inside:avoid}.website-qr img{display:block;width:${isNarrow ? '25mm' : '31mm'};height:${isNarrow ? '25mm' : '31mm'};max-width:100%;object-fit:contain;image-rendering:pixelated;margin:0 auto}.website-qr b{display:block;margin-top:1mm;font-size:${isNarrow ? '8px' : '10px'}}.website-qr small{display:block;font-size:${isNarrow ? '7px' : '8px'};margin-top:.7mm;overflow-wrap:anywhere}.qr-not-configured{text-align:center;font-size:8px;border-top:1px dashed #555;padding-top:2mm;overflow-wrap:anywhere}.thanks{text-align:center;font-size:${isNarrow ? '9px' : '12px'};font-weight:800;margin:2.4mm 0 .8mm;overflow-wrap:anywhere}.slogan{text-align:center;font-style:italic;font-size:${isNarrow ? '8px' : '10px'};margin:1mm 0 2mm;overflow-wrap:anywhere}.policy{border-top:1px solid #333;padding-top:1.5mm;text-align:center;font-size:${isNarrow ? '7.3px' : '9px'};line-height:1.25;overflow-wrap:anywhere}.policy b{display:block;font-size:${isNarrow ? '8px' : '10px'};margin-bottom:1mm}.receipt-head{padding:2mm 1mm 3mm;border-bottom:1.4px solid #222}
.shop-name{letter-spacing:.65px}
.store-details{line-height:1.4}
.rule{border-top:1px dashed #333;margin:2.2mm 0}
.meta{padding:1.5mm 0;row-gap:1.5mm}
.meta b{font-weight:900}
.items{margin:2.5mm 0 2mm}
.items th{border-bottom:1.5px solid #111;padding:1.6mm .5mm}
.items td{padding:1.5mm .5mm;border-bottom:1px dotted #999}
.summary{border-top:1.5px solid #111;padding-top:2mm}
.line{margin:1.5mm 0}
.grand{border-top:2px solid #111;border-bottom:2px solid #111;padding:2.2mm 1mm}
.payment{border-top:1px dashed #555;margin-top:1.5mm;padding-top:1.5mm}
.thanks{font-weight:900;letter-spacing:.25px;margin:3mm 0 1mm}
.policy{border-top:1.2px solid #222;padding-top:2mm}
@media print{@page{size:${width}mm auto;margin:1mm}html,body{width:calc(${width}mm - 2mm);max-width:calc(${width}mm - 2mm);margin:0 auto;padding:0}.no-print{display:none}}
  </style></head><body><main class="receipt">
  <header class="receipt-head">${receiptLogoMarkup(settings)}<h1 class="shop-name">${esc(settings.shopName || 'Book Store')}</h1><p class="shop-subtitle">${esc(settings.shopSubtitle || 'BOOKSTORE')}</p>${businessLines}</header>
  <hr class="rule"><section class="meta"><b>Invoice No</b><span>:</span><span class="value">${esc(sale.invoice || sale.id || '')}</span><b>Date</b><span>:</span><span class="value">${esc(sale.date || '')}</span><b>Time</b><span>:</span><span class="value">${esc(sale.time || '')}</span><b>Cashier</b><span>:</span><span class="value">${esc(cashier)}</span><b>Customer</b><span>:</span><span class="value">${esc(customer)}</span></section>
  <hr class="rule"><table class="items"><colgroup><col class="item-no"><col class="item-name"><col class="qty"><col class="price"><col class="total"></colgroup><thead><tr><th>#</th><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${itemRows}</tbody></table>
  <section class="summary"><div class="line"><span>Subtotal</span><b>${esc(receiptMoney(sale.taxInclusive === true ? sale.netSubtotal : sale.subtotal, settings.currency))}</b></div><div class="line"><span>Discount</span><b>−${esc(receiptMoney(sale.taxInclusive === true ? sale.netDiscount : sale.discount, settings.currency))}</b></div><div class="line"><span>Tax</span><b>${esc(receiptMoney(sale.tax || 0, settings.currency))}</b></div><div class="line grand"><span>Grand Total</span><b>${esc(receiptMoney(sale.total, settings.currency))}</b></div></section>
  <section class="payment"><div class="line"><span>Payment Method</span><b>${esc(sale.paymentMethod || 'Cash')}</b></div><div class="line"><span>Amount Paid</span><b>${esc(receiptMoney(amountPaid, settings.currency))}</b></div>${amountTendered > amountPaid ? `<div class="line"><span>Cash Tendered</span><b>${esc(receiptMoney(amountTendered, settings.currency))}</b></div>` : ''}${changeDue > 0 ? `<div class="line"><span>Change Due</span><b>${esc(receiptMoney(changeDue, settings.currency))}</b></div>` : ''}${balanceDue > 0 ? `<div class="line"><span>Balance Due</span><b>${esc(receiptMoney(balanceDue, settings.currency))}</b></div>` : ''}</section>
  ${receiptQrMarkup(qrData, website)}<p class="thanks">${esc(settings.receiptFooter || 'Thank you for shopping with us!')}</p>${settings.receiptSlogan?`<p class="slogan">${esc(settings.receiptSlogan)}</p>`:''}<div class="policy"><b>Return & Exchange Policy</b>${esc(settings.returnPolicy || 'Items can be returned within 7 days with original receipt.')}</div>
  </main></body></html>`);
  win.document.close();
  if (win.document.readyState === 'complete') triggerPrint();
  return true;
}

export function printLabel(book, qrData) {
  const win = window.open('', '_blank', 'width=420,height=560');
  if (!win) { alert('Allow pop-ups to print product labels.'); return; }
  const svg = win.document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try { JsBarcode(svg, String(book.code || ''), { format: 'CODE128', displayValue: true, height: 45, margin: 8 }); }
  catch { alert('Could not generate a barcode for this product code.'); win.close(); return; }
  const barcodeMarkup = svg.outerHTML;
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Product label</title><style>body{text-align:center;font:14px Arial;padding:20px}img{width:150px;max-height:150px;object-fit:contain}svg{width:250px;max-width:100%;height:auto}</style></head><body><h3>${esc(book.name)}</h3><p>${esc(book.code)}</p><img alt="Product QR code" src="${qrData}">${barcodeMarkup}<script>window.onload=()=>window.print()<\/script></body></html>`);
  win.document.close();
}
