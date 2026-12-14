import http from 'node:http';
import { readFile, mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createHash, timingSafeEqual } from 'node:crypto';

const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 8787);
const token = process.env.BOOKPOS_SYNC_TOKEN || '';
let perStoreTokens = null;
if (process.env.BOOKPOS_SYNC_TOKENS_JSON) {
  try { perStoreTokens = JSON.parse(process.env.BOOKPOS_SYNC_TOKENS_JSON); }
  catch { console.error('BOOKPOS_SYNC_TOKENS_JSON must be valid JSON.'); process.exit(1); }
  if (!perStoreTokens || typeof perStoreTokens !== 'object' || Array.isArray(perStoreTokens) || Object.keys(perStoreTokens).length === 0 ||
      Object.entries(perStoreTokens).some(([storeId, value]) => !/^[A-Za-z0-9_-]{3,80}$/.test(storeId) || typeof value !== 'string' || value.length < 32)) {
    console.error('BOOKPOS_SYNC_TOKENS_JSON must map valid Store IDs to secrets of at least 32 characters.'); process.exit(1);
  }
}
const dataFile = process.env.BOOKPOS_SYNC_FILE || join(process.cwd(), 'data', 'bookpos-cloud-snapshot.json');
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const MAX_BODY = 20 * 1024 * 1024;
const STORES = new Set(['books','sales','expenses','purchases','customers','suppliers','settings','audit','returns','ledger','accounts','journalEntries','users']);
const writeTails = new Map();
const rateBuckets = new Map();
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 120;
const waAccessToken = process.env.BOOKPOS_WHATSAPP_ACCESS_TOKEN || '';
const waPhoneNumberId = process.env.BOOKPOS_WHATSAPP_PHONE_NUMBER_ID || '';
const waGraphVersion = process.env.BOOKPOS_WHATSAPP_GRAPH_VERSION || '';
const waInvoiceTemplate = process.env.BOOKPOS_WHATSAPP_INVOICE_TEMPLATE || 'bookpos_invoice';
const waReminderTemplate = process.env.BOOKPOS_WHATSAPP_REMINDER_TEMPLATE || 'bookpos_due_reminder';
const waTemplateLanguage = process.env.BOOKPOS_WHATSAPP_TEMPLATE_LANGUAGE || 'en';


if (!perStoreTokens && token.length < 32) {
  console.error('Set BOOKPOS_SYNC_TOKEN or BOOKPOS_SYNC_TOKENS_JSON with secrets of at least 32 characters before starting the sync server.');
  process.exit(1);
}
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('PORT must be a valid TCP port.');
  process.exit(1);
}

const hash = value => createHash('sha256').update(value).digest('hex');
const safeEqual = (a, b) => {
  // Compare fixed-size digests so secret length differences do not short-circuit
  // the timing-safe comparison.
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
};
const isAuthorizedForStore = (storeId, supplied) => {
  const expected = perStoreTokens ? perStoreTokens[storeId] : token;
  return Boolean(expected && safeEqual(supplied, expected));
};
function rateLimitKey(req, storeId, authorized, supplied) {
  if (authorized) return perStoreTokens ? `store:${storeId}` : `token:${hash(supplied)}`;
  return `ip:${req.socket.remoteAddress || 'unknown'}`;
}
function isRateLimited(req, storeId, authorized, supplied) {
  const now = Date.now(), key = rateLimitKey(req, storeId, authorized, supplied);
  const current = rateBuckets.get(key);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) { rateBuckets.set(key, { startedAt: now, count: 1 }); return false; }
  current.count += 1;
  if (rateBuckets.size > 2048) {
    for (const [entry, bucket] of rateBuckets) {
      if (now - bucket.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(entry);
    }
    // Bound memory even when many distinct source addresses arrive inside
    // one rate window. Oldest buckets are evicted first.
    while (rateBuckets.size > 4096) {
      const oldest = rateBuckets.keys().next().value;
      if (oldest === undefined) break;
      rateBuckets.delete(oldest);
    }
  }
  return current.count > RATE_LIMIT;
}
const fileForStore = storeId => join(dirname(dataFile), `bookpos-${storeId}.json`);
const send = (req, res, status, body, headers = {}) => {
  const origin = req.headers.origin;
  const cors = origin && origin === corsOrigin ? { 'Access-Control-Allow-Origin': corsOrigin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', Vary: 'Origin' } : {};
  const security = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cache-Control': 'no-store'
  };
  if (req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https') security['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...security, ...cors, ...headers });
  res.end(JSON.stringify(body));
};

async function readSnapshot(storeId) {
  try {
    const raw = await readFile(fileForStore(storeId), 'utf8');
    return { snapshot: JSON.parse(raw), revision: hash(raw) };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) { const error = new Error('Request body exceeds 20 MB'); error.statusCode = 413; throw error; }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.app !== 'BookPOS' || snapshot.schema !== 4 || !snapshot.data || typeof snapshot.data !== 'object' || Array.isArray(snapshot.data)) {
    throw new Error('Expected a BookPOS schema 4 snapshot');
  }
  for (const [store, rows] of Object.entries(snapshot.data)) {
    if (!STORES.has(store) || !Array.isArray(rows)) throw new Error(`Invalid snapshot store: ${store}`);
    const ids = new Set();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || Array.isArray(row) || (typeof row.id !== 'string' && typeof row.id !== 'number')) throw new Error(`Invalid record in ${store}`);
      const id = `${typeof row.id}:${String(row.id)}`;
      if (ids.has(id)) throw new Error(`Duplicate ID in ${store}`);
      ids.add(id);
      if (store === 'settings' && Object.hasOwn(row, 'cloudToken')) throw new Error('Cloud access tokens must remain device-local and cannot be synced');
    }
  }
}

async function withStoreWriteLock(storeId, operation) {
  const previous = writeTails.get(storeId) || Promise.resolve();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const tail = previous.then(() => gate);
  writeTails.set(storeId, tail);
  await previous;
  try { return await operation(); }
  finally {
    release();
    if (writeTails.get(storeId) === tail) writeTails.delete(storeId);
  }
}

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin;
  const url = new URL(req.url, 'http://localhost');
  if (origin && origin !== corsOrigin) { send(req, res, 403, { error: 'Origin is not allowed' }); return; }
  if (req.method === 'OPTIONS') {
    const allowedMethods = /^\/api\/bookpos\/whatsapp\/send\/[A-Za-z0-9_-]{3,80}$/.test(url.pathname)
      ? 'POST, OPTIONS'
      : 'GET, PUT, OPTIONS';
    res.writeHead(204, { 'Access-Control-Allow-Origin': corsOrigin, 'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match', 'Access-Control-Allow-Methods': allowedMethods, Vary: 'Origin' });
    res.end();
    return;
  }
  if (url.pathname === '/health' && req.method === 'GET') { send(req, res, 200, { ok: true, service: 'BookPOS Sync Server', protocol: 1 }); return; }

  const waMatch = url.pathname.match(/^\/api\/bookpos\/whatsapp\/send\/([A-Za-z0-9_-]{3,80})$/);
  if (waMatch) {
    if (req.method !== 'POST') { send(req,res,405,{error:'Method not allowed'}); return; }
    const storeId=waMatch[1];
    const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
    const authorized=isAuthorizedForStore(storeId,supplied);
    if (isRateLimited(req,storeId,authorized,supplied)) { send(req,res,429,{error:'Too many requests. Try again in a minute.'},{'Retry-After':'60'}); return; }
    if(!authorized){send(req,res,401,{error:'Unauthorized for this Store ID'});return;}
    if(String(req.headers['content-type']||'').split(';',1)[0].trim().toLowerCase()!=='application/json'){send(req,res,415,{error:'Content-Type must be application/json'});return;}
    if(!waAccessToken||!waPhoneNumberId||!/^v\d+\.\d+$/.test(waGraphVersion)){
      send(req,res,503,{error:'WhatsApp server configuration is incomplete. Configure the Meta access token, phone number ID and Graph API version.'});return;
    }
    try {
      const body=await readBody(req);
      const consentAt=Date.parse(body?.consentAt||'');
      if(body?.optIn!==true||!Number.isFinite(consentAt)||consentAt>Date.now()+60_000){send(req,res,403,{error:'A valid recorded customer WhatsApp consent timestamp is required.'});return;}
      if(!['invoice','reminder'].includes(body?.type)){send(req,res,400,{error:'Message type must be invoice or reminder.'});return;}
      const to=String(body.to||'').replace(/\D/g,'');
      if(to.length<8||to.length>15){send(req,res,400,{error:'Enter a valid international WhatsApp number including country code.'});return;}
      const clean=(value,max=120)=>String(value??'').trim().slice(0,max);
      const params=body.type==='invoice'
        ? [clean(body.customerName),clean(body.invoice),clean(body.date),clean(body.total),clean(body.amountPaid),clean(body.balanceDue),clean(body.businessName)]
        : [clean(body.customerName),clean(body.balanceDue),clean(body.businessName)];
      if(params.some(value=>!value)){send(req,res,400,{error:'Required message details are missing.'});return;}
      const templateName=body.type==='invoice'?waInvoiceTemplate:waReminderTemplate;
      const apiBody={
        messaging_product:'whatsapp',
        recipient_type:'individual',
        to,
        type:'template',
        template:{
          name:templateName,
          language:{code:waTemplateLanguage},
          components:[{type:'body',parameters:params.map(text=>({type:'text',text}))}]
        }
      };
      const upstream=await fetch('https://graph.facebook.com/'+waGraphVersion+'/'+waPhoneNumberId+'/messages',{
        method:'POST',
        headers:{Authorization:'Bearer '+waAccessToken,'Content-Type':'application/json'},
        body:JSON.stringify(apiBody),
        signal:AbortSignal.timeout(20000)
      });
      const result=await upstream.json().catch(()=>({}));
      if(!upstream.ok){
        send(req,res,502,{error:'WhatsApp provider rejected the message.',detail:result?.error?.message||'Meta API request failed.',code:result?.error?.code||null});
        return;
      }
      send(req,res,200,{ok:true,messageId:result?.messages?.[0]?.id||null});
      return;
    } catch(error) {
      send(req,res,error.statusCode||400,{error:error.message||'WhatsApp request failed.'});
      return;
    }
  }

  const match = url.pathname.match(/^\/api\/bookpos\/snapshot\/([A-Za-z0-9_-]{3,80})$/);
  if (!match || !['GET', 'PUT'].includes(req.method)) { send(req, res, 404, { error: 'Not found' }); return; }
  const supplied = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  const authorized = isAuthorizedForStore(match[1], supplied);
  if (isRateLimited(req, match[1], authorized, supplied)) { send(req, res, 429, { error: 'Too many sync requests. Try again in a minute.' }, { 'Retry-After': '60' }); return; }
  if (!authorized) { send(req, res, 401, { error: 'Unauthorized for this Store ID' }); return; }
  try {
    const storeId = match[1];
    if (req.method === 'GET') {
      const current = await readSnapshot(storeId);
      if (!current) { send(req, res, 404, { error: 'No cloud snapshot yet' }); return; }
      validateSnapshot(current.snapshot);
      send(req, res, 200, current, { ETag: `"${current.revision}"` });
      return;
    }
    if (String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase() !== 'application/json') { send(req, res, 415, { error: 'Content-Type must be application/json' }); return; }
    const body = await readBody(req);
    validateSnapshot(body?.snapshot);
    const result = await withStoreWriteLock(storeId, async () => {
      const current = await readSnapshot(storeId);
      const expected = String(req.headers['if-match'] || '');
      if (!current && expected !== '*') return { status: 428, body: { error: 'First upload must use If-Match: *' } };
      if (current && expected !== `"${current.revision}"` && expected !== current.revision) return { status: 409, body: { error: 'Cloud snapshot changed; fetch and merge it again' } };
      const raw = JSON.stringify(body.snapshot);
      await mkdir(dirname(dataFile), { recursive: true });
      const target = fileForStore(storeId);
      const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
      await writeFile(temp, raw, { mode: 0o600 });
      await rename(temp, target);
      return { status: 200, body: { ok: true, revision: hash(raw) } };
    });
    send(req, res, result.status, result.body);
  } catch (error) {
    send(req, res, error.statusCode || 400, { error: error.message || 'Invalid request' });
  }
});

server.listen(port, host, () => console.log(`BookPOS Sync Server listening on http://${host}:${port}`));
