const encoder = new TextEncoder();
let activeDevice = null;
let activeEndpoint = null;
let activeInterface = null;

export function thermalPrinterSupported() { return Boolean(navigator.usb?.requestDevice); }
export function thermalPrinterConnected() { return Boolean(activeDevice?.opened && activeEndpoint !== null); }

export async function connectThermalPrinter() {
  if (!thermalPrinterSupported()) throw new Error('USB thermal printing requires Chrome or Edge on HTTPS or localhost. Use the browser print dialog on this device.');
  const device = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] });
  let opened = false;
  let claimedInterface = null;
  try {
    await device.open();
    opened = true;
    if (!device.configuration) await device.selectConfiguration(1);
    let match = null;
    for (const iface of device.configuration.interfaces) {
      for (const alternate of iface.alternates || []) {
        const endpoint = alternate.endpoints?.find(item => item.direction === 'out' && item.type === 'bulk');
        if (endpoint) { match = { iface, alternate, endpoint }; break; }
      }
      if (match) break;
    }
    if (!match) throw new Error('No USB bulk-output printer interface was found. This printer may need its model-specific driver or serial/Bluetooth support.');
    await device.claimInterface(match.iface.interfaceNumber);
    claimedInterface = match.iface.interfaceNumber;
    if (match.alternate.alternateSetting) await device.selectAlternateInterface(match.iface.interfaceNumber, match.alternate.alternateSetting);
    activeDevice = device;
    activeEndpoint = match.endpoint.endpointNumber;
    activeInterface = match.iface.interfaceNumber;
    device.addEventListener('disconnect', () => { if (activeDevice === device) { activeDevice = null; activeEndpoint = null; activeInterface = null; } });
    return { productName: device.productName || 'USB ESC/POS printer', manufacturerName: device.manufacturerName || '', vendorId: device.vendorId, productId: device.productId };
  } catch (error) {
    if (claimedInterface !== null) { try { await device.releaseInterface(claimedInterface); } catch {} }
    if (opened && device.opened) { try { await device.close(); } catch {} }
    throw error;
  }
}

async function send(bytes) {
  if (!thermalPrinterConnected()) throw new Error('Thermal printer is not connected. Connect it in Settings first.');
  const result = await activeDevice.transferOut(activeEndpoint, bytes);
  if (result.status !== 'ok') throw new Error(`Printer transfer failed: ${result.status}`);
  if (Number.isFinite(result.bytesWritten) && result.bytesWritten !== bytes.byteLength) throw new Error(`Printer accepted only ${result.bytesWritten} of ${bytes.byteLength} bytes. Check the USB connection and retry.`);
}

const moneyText = (value, currency) => `${currency || ''} ${Number(value || 0).toFixed(2)}`.trim();
const safePrinterText = value => String(value ?? '').replace(/[\u0000-\u001F\u007F-\u009F]/g, ' ').replace(/\s+/g, ' ').trim();
function wrapText(value, width) {
  const words = safePrinterText(value).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (word.length > width) {
      if (line) { lines.push(line); line = ''; }
      for (let index = 0; index < word.length; index += width) lines.push(word.slice(index, index + width));
      continue;
    }
    const next = line ? `${line} ${word}` : word;
    if (next.length > width) { lines.push(line); line = word; }
    else line = next;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
export function escPosQrCommands(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return new Uint8Array();
  const bytes = encoder.encode(raw);
  if (bytes.length > 2040) throw new Error('Receipt website URL is too long for a thermal QR code.');
  const length = bytes.length + 3;
  const low = length & 0xff;
  const high = (length >> 8) & 0xff;
  return new Uint8Array([
    0x1b,0x61,0x01, // center QR on paper
    0x0a,
    0x1d,0x28,0x6b,0x04,0x00,0x31,0x41,0x32,0x00, // QR model 2
    0x1d,0x28,0x6b,0x03,0x00,0x31,0x43,0x06,       // module size
    0x1d,0x28,0x6b,0x03,0x00,0x31,0x45,0x31,       // error correction M
    0x1d,0x28,0x6b,low,high,0x31,0x50,0x30,...bytes, // store website payload
    0x1d,0x28,0x6b,0x03,0x00,0x31,0x51,0x30,       // print QR
    0x0a,0x1b,0x61,0x00 // newline and restore left alignment
  ]);
}

function line(left, right, width = 32) {
  const a = safePrinterText(left), b = safePrinterText(right);
  const rightText = b.length >= width - 4 ? b.slice(-Math.max(4, width - 5)) : b;
  const maxLeft = Math.max(4, width - rightText.length - 1);
  return `${a.length > maxLeft ? a.slice(0, maxLeft) : a.padEnd(maxLeft)} ${rightText}\n`;
}

export function formatThermalReceipt(sale, settings = {}) {
  if (!sale || !Array.isArray(sale.items)) throw new Error('A valid sale with line items is required for receipt printing.');
  const paperWidth = Number(settings.receiptWidth) === 80 ? 80 : 58;
  const columns = paperWidth === 80 ? 48 : 32;
  const currency = settings.currency || 'PKR';
  const cashier = sale.cashierName || sale.cashierUsername || 'Not recorded';
  const customer = sale.customerName || 'Walk-in Customer';
  const amountPaid = Number(sale.amountPaid ?? (sale.paymentStatus === 'credit' ? 0 : sale.total)) || 0;
  const amountTendered = Number(sale.amountTendered ?? amountPaid) || 0;
  const changeDue = Number(sale.changeDue ?? Math.max(0, amountTendered - amountPaid)) || 0;
  let text = '\x1b@\x1ba\x01';
  for (const part of wrapText(settings.shopName || 'Book Store', columns)) text += `\x1bE\x01${part}\x1bE\x00\n`;
  text += `${wrapText(settings.shopSubtitle || 'BOOKSTORE', columns).join('\n')}\n`;
  if (settings.address) for (const part of wrapText(settings.address, columns)) text += `${part}\n`;
  if (settings.phone) for (const part of wrapText(`Tel: ${settings.phone}`, columns)) text += `${part}\n`;
  if (settings.whatsapp) for (const part of wrapText(`WhatsApp: ${settings.whatsapp}`, columns)) text += `${part}\n`;
  if (settings.storeEmail) for (const part of wrapText(`Email: ${settings.storeEmail}`, columns)) text += `${part}\n`;
  if (settings.businessOwner) for (const part of wrapText(`Owner: ${settings.businessOwner}`, columns)) text += `${part}\n`;
  if (settings.businessRegistration) for (const part of wrapText(`Reg/Tax ID: ${settings.businessRegistration}`, columns)) text += `${part}\n`;
  text += '\n\x1ba\x00';
  text += '-'.repeat(columns) + '\n';
for (const part of wrapText(`Invoice: ${sale.invoice || sale.id || ''}`, columns)) text += `\x1bE\x01${part}\x1bE\x00\n`;
for (const part of wrapText(`Date: ${sale.date || ''}`, columns)) text += `${part}\n`;
  for (const part of wrapText(`Time: ${sale.time || ''}`, columns)) text += `${part}\n`;
  for (const part of wrapText(`Cashier: ${cashier}`, columns)) text += `${part}\n`;
  for (const part of wrapText(`Customer: ${customer}`, columns)) text += `${part}\n`;
  text += '-'.repeat(columns) + '\n';
  text += line('ITEM / QTY x PRICE', 'TOTAL', columns);
  for (const [index, item] of sale.items.entries()) {
    for (const part of wrapText(`${index + 1}. ${item.name || 'Product'}`, columns)) text += `${part}\n`;
    text += line(`${Number(item.qty) || 0} x ${moneyText(item.price, currency)}`, moneyText(Number(item.qty) * Number(item.price), currency), columns);
  }
  text += '-'.repeat(columns) + '\n';
  text += line('Subtotal', moneyText(sale.taxInclusive === true ? sale.netSubtotal : sale.subtotal, currency), columns);
  text += line('Discount', `-${moneyText(sale.taxInclusive === true ? sale.netDiscount : sale.discount, currency)}`, columns);
  text += line('Tax', moneyText(sale.tax, currency), columns);
  text += '\x1bE\x01' + line('GRAND TOTAL', moneyText(sale.total, currency), columns) + '\x1bE\x00';
  text += line('Payment method', sale.paymentMethod || 'Cash', columns);
  text += line('Amount paid', moneyText(amountPaid, currency), columns);
  if (amountTendered > amountPaid) text += line('Cash tendered', moneyText(amountTendered, currency), columns);
  if (changeDue > 0) text += line('Change due', moneyText(changeDue, currency), columns);
  const due = Number(sale.balanceDue ?? Math.max(0, Number(sale.total) - amountPaid)) || 0;
  if (due > 0) text += line('Balance due', moneyText(due, currency), columns);
  const prefix = encoder.encode(text);
  const qr = escPosQrCommands(settings.receiptWebsite || '');
  const suffixText = `\n${wrapText(settings.receiptFooter || 'Thank you for shopping with us!', columns).join('\n')}\n${settings.receiptSlogan ? wrapText(settings.receiptSlogan, columns).join('\n') + '\n' : ''}${wrapText(settings.returnPolicy || 'Returns within 7 days with original receipt.', columns).join('\n')}\n\n\n\n`;
  const websitePrompt = settings.receiptWebsite ? `\nScan QR to visit our official website\n${wrapText(settings.receiptWebsite, columns).join('\n')}\n` : '\nOfficial website not configured in Settings\n';
  const suffix = encoder.encode(websitePrompt + suffixText);
  return new Uint8Array([...prefix, ...qr, ...suffix]);
}

export async function testThermalPrinter() {
  const bytes = new Uint8Array([...new Uint8Array([0x1b,0x40]), ...encoder.encode('\nBOOKPOS TEST PRINT\nUSB ESC/POS connected\n\nIf this text is readable,\nthe printer link is working.\n\n\n'), ...new Uint8Array([0x1d,0x56,0x00])]);
  await send(bytes);
}

/** Convert RGBA pixels to the ESC/POS GS v 0 monochrome raster command. */
export function buildEscPosRasterCommand(width, height, rgba, threshold = 180) {
  const w = Number(width), h = Number(height);
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 1 || h < 1 || w > 576 || h > 1200 || !rgba || rgba.length !== w * h * 4) {
    throw new Error('Thermal logo image dimensions or pixel data are invalid.');
  }
  const rowBytes = Math.ceil(w / 8);
  const bitmap = new Uint8Array(rowBytes * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const pixel = (y * w + x) * 4;
      const alpha = rgba[pixel + 3];
      const luminance = (rgba[pixel] * 299 + rgba[pixel + 1] * 587 + rgba[pixel + 2] * 114) / 1000;
      if (alpha > 24 && luminance < threshold) bitmap[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return new Uint8Array([0x1d,0x76,0x30,0x00,rowBytes & 0xff,(rowBytes >> 8) & 0xff,h & 0xff,(h >> 8) & 0xff,...bitmap]);
}

async function receiptLogoRaster(dataUrl, paperWidth) {
  const raw = String(dataUrl || '');
  if (!/^data:image\/(png|jpeg|webp);base64,/i.test(raw)) return new Uint8Array();
  const image = new Image();
  image.src = raw;
  await image.decode();
  const maxWidth = Number(paperWidth) === 80 ? 512 : 360;
  const maxHeight = 150;
  const ratio = Math.min(1, maxWidth / image.naturalWidth, maxHeight / image.naturalHeight);
  const width = Math.max(1, Math.round(image.naturalWidth * ratio));
  const height = Math.max(1, Math.round(image.naturalHeight * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Could not prepare the store logo for thermal printing.');
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);
  return buildEscPosRasterCommand(width, height, context.getImageData(0, 0, width, height).data);
}

export async function printThermalReceipt(sale, settings = {}) {
  const encoded = formatThermalReceipt(sale, settings);
  let output = encoded;
  if (settings.storeLogoDataUrl) {
    const logo = await receiptLogoRaster(settings.storeLogoDataUrl, settings.receiptWidth);
    if (logo.length) {
      const initAndCenter = new Uint8Array([0x1b,0x40,0x1b,0x61,0x01]);
      const bodyAfterHeader = encoded.slice(5);
      output = new Uint8Array([...initAndCenter,...logo,0x0a,...bodyAfterHeader]);
    }
  }
  const chunkSize = 512;
  for (let offset = 0; offset < output.length; offset += chunkSize) await send(output.slice(offset, offset + chunkSize));
  await send(new Uint8Array([0x1d, 0x56, 0x00]));
}

export async function disconnectThermalPrinter() {
  if (!activeDevice) return;
  try { if (activeInterface !== null) await activeDevice.releaseInterface(activeInterface); } catch {}
  try { await activeDevice.close(); } finally { activeDevice = null; activeEndpoint = null; activeInterface = null; }
}
