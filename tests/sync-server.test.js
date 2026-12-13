import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function freePort(){const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}

test('self-hosted sync endpoint authenticates, validates, versions and isolates store snapshots', async t=>{
  const port=await freePort(),dir=await mkdtemp(join(tmpdir(),'bookpos-sync-test-')),token='test-token-that-is-long-enough-1234567890';
  const child=spawn(process.execPath,['sync-server/server.mjs'],{cwd:root,env:{...process.env,HOST:'127.0.0.1',PORT:String(port),BOOKPOS_SYNC_TOKEN:token,BOOKPOS_SYNC_FILE:join(dir,'base.json'),CORS_ORIGIN:'http://localhost:5173'},stdio:['ignore','pipe','pipe']});
  let childOutput='';child.stdout.on('data',chunk=>childOutput+=chunk.toString());child.stderr.on('data',chunk=>childOutput+=chunk.toString());
  t.after(async()=>{child.kill('SIGTERM');await wait(100);await rm(dir,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${port}`,headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
  let ready=false;
  for(let attempt=0;attempt<50;attempt++){try{const response=await fetch(`${base}/health`);if(response.ok){ready=true;break;}}catch{}await wait(50);}
  assert.equal(ready,true,`sync server did not start: ${childOutput}`);
  const unauthorized=await fetch(`${base}/api/bookpos/snapshot/STORE-A`,{headers:{'Content-Type':'application/json'}});
  assert.equal(unauthorized.status,401);
  const snapshot={app:'BookPOS',schema:4,exportedAt:new Date().toISOString(),data:{books:[{id:'B1',name:'Book'}],settings:[{id:'main',shopName:'Store'}]}};
  const invalidMime=await fetch(`${base}/api/bookpos/snapshot/STORE-A`,{method:'PUT',headers:{...headers,'Content-Type':'application/jsonp','If-Match':'*'},body:JSON.stringify({snapshot})});
  assert.equal(invalidMime.status,415);
  const waInvalidMime=await fetch(`${base}/api/bookpos/whatsapp/send/STORE-A`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'text/plain'},body:'{}'});
  assert.equal(waInvalidMime.status,415);
  const created=await fetch(`${base}/api/bookpos/snapshot/STORE-A`,{method:'PUT',headers:{...headers,'If-Match':'*'},body:JSON.stringify({snapshot})});
  assert.equal(created.status,200);
  const get=await fetch(`${base}/api/bookpos/snapshot/STORE-A`,{headers:{Authorization:`Bearer ${token}`}});
  assert.equal(get.status,200);
  const record=await get.json();
  assert.equal(record.snapshot.data.books[0].id,'B1');
  const conflict=await fetch(`${base}/api/bookpos/snapshot/STORE-A`,{method:'PUT',headers:{...headers,'If-Match':'wrong-revision'},body:JSON.stringify({snapshot})});
  assert.equal(conflict.status,409);
  const isolated=await fetch(`${base}/api/bookpos/snapshot/STORE-B`,{headers:{Authorization:`Bearer ${token}`}});
  assert.equal(isolated.status,404);
  const rejected=await fetch(`${base}/api/bookpos/snapshot/STORE-C`,{method:'PUT',headers:{...headers,'If-Match':'*'},body:JSON.stringify({snapshot:{...snapshot,data:{settings:[{id:'main',cloudToken:'must-not-upload'}]}}})});
  assert.equal(rejected.status,400);
  const blockedOrigin=await fetch(`${base}/health`,{headers:{Origin:'https://not-allowed.example'}});
  assert.equal(blockedOrigin.status,403);
});


test('per-store sync tokens isolate stores and server responses include security headers', async t => {
  const port = await freePort(), dir = await mkdtemp(join(tmpdir(), 'bookpos-sync-tenant-test-'));
  const tokenA = 'store-a-secret-token-long-enough-123456789';
  const tokenB = 'store-b-secret-token-long-enough-987654321';
  const tokenMap = JSON.stringify({ 'STORE-A': tokenA, 'STORE-B': tokenB });
  const child = spawn(process.execPath, ['sync-server/server.mjs'], { cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), BOOKPOS_SYNC_TOKENS_JSON: tokenMap, BOOKPOS_SYNC_TOKEN: '', BOOKPOS_SYNC_FILE: join(dir, 'base.json'), CORS_ORIGIN: 'http://localhost:5173' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = ''; child.stdout.on('data', chunk => output += chunk.toString()); child.stderr.on('data', chunk => output += chunk.toString());
  t.after(async () => { child.kill('SIGTERM'); await wait(100); await rm(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) { try { const response = await fetch(`${base}/health`); if (response.ok) { ready = true; break; } } catch {} await wait(50); }
  assert.equal(ready, true, `sync server did not start: ${output}`);
  const waPreflight = await fetch(`${base}/api/bookpos/whatsapp/send/STORE-A`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type' }
  });
  assert.equal(waPreflight.status, 204);
  assert.match(waPreflight.headers.get('access-control-allow-methods') || '', /POST/);
  const syncPreflight = await fetch(`${base}/api/bookpos/snapshot/STORE-A`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'PUT' }
  });
  assert.equal(syncPreflight.status, 204);
  assert.doesNotMatch(syncPreflight.headers.get('access-control-allow-methods') || '', /POST/);
  const snapshot = { app: 'BookPOS', schema: 4, exportedAt: new Date().toISOString(), data: { books: [{ id: 'A1' }] } };
  const createA = await fetch(`${base}/api/bookpos/snapshot/STORE-A`, { method: 'PUT', headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'application/json', 'If-Match': '*' }, body: JSON.stringify({ snapshot }) });
  assert.equal(createA.status, 200);
  assert.equal(createA.headers.get('x-content-type-options'), 'nosniff');
  const crossStore = await fetch(`${base}/api/bookpos/snapshot/STORE-B`, { headers: { Authorization: `Bearer ${tokenA}` } });
  assert.equal(crossStore.status, 401);
  const readB = await fetch(`${base}/api/bookpos/snapshot/STORE-B`, { headers: { Authorization: `Bearer ${tokenB}` } });
  assert.equal(readB.status, 404);
  let storeLimited;
  for (let index = 0; index < 119; index++) {
    storeLimited = await fetch(`${base}/api/bookpos/snapshot/STORE-A`, { headers: { Authorization: `Bearer ${tokenA}` } });
    assert.equal(storeLimited.status, 200);
  }
  storeLimited = await fetch(`${base}/api/bookpos/snapshot/STORE-A`, { headers: { Authorization: `Bearer ${tokenA}` } });
  assert.equal(storeLimited.status, 429);
  assert.equal(storeLimited.headers.get('retry-after'), '60');
  const storeBStillAvailable = await fetch(`${base}/api/bookpos/snapshot/STORE-B`, { headers: { Authorization: `Bearer ${tokenB}` } });
  assert.equal(storeBStillAvailable.status, 404);
  let limited;
  for (let index = 0; index < 121; index++) {
    limited = await fetch(`${base}/api/bookpos/snapshot/STORE-A`, { headers: { Authorization: 'Bearer incorrect-token' } });
  }
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
});
