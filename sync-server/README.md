# BookPOS self-hosted sync service

This optional Node.js 20+ service is a small self-hosted snapshot endpoint. It is not a hosted cloud account: the shop owner must deploy it on a server and put it behind HTTPS before using it across networks.

## Local smoke test (same computer only)

Open a second PowerShell window from the BookPOS project folder:

```powershell
$env:BOOKPOS_SYNC_TOKEN = [Convert]::ToBase64String((1..48 | ForEach-Object { Get-Random -Maximum 256 } | ForEach-Object { [byte]$_ }))
$env:HOST = '127.0.0.1'
$env:PORT = '8787'
$env:CORS_ORIGIN = 'http://localhost:5173'
node .\sync-server\server.mjs
```

Keep this window running. In BookPOS Settings, set the server URL to `http://localhost:8787`, paste the generated token and choose a Store ID. Local HTTP is accepted only for localhost testing.

## Real cloud deployment

1. Deploy this folder to a private Node.js 20+ host or VPS.
2. Put the server behind a TLS reverse proxy and expose only HTTPS.
3. Prefer `BOOKPOS_SYNC_TOKENS_JSON` to give each Store ID its own unique random secret of at least 32 characters, for example `{"STORE-ALPHA":"<32+ character secret>","STORE-BETA":"<different 32+ character secret>"}`. For a single-store installation, `BOOKPOS_SYNC_TOKEN` remains supported. Do not reuse a token across unrelated shops.
4. Set `CORS_ORIGIN` to the exact public BookPOS origin (scheme + host, no path).
5. Keep the data directory on persistent encrypted storage, restrict filesystem access and configure server backups.
6. Add the HTTPS server URL, token and same Store ID to each BookPOS device, then run Sync now.

The server uses per-store bearer-token authorization (or a single-store legacy token), request rate limiting, security headers, per-store files, 20 MB request limits, schema/record validation, atomic file replacement and per-store serialized writes with ETag/If-Match revision checks. It rejects unexpected browser origins and refuses snapshots containing the local cloud bearer token. Data is encrypted in transit only when deployed behind HTTPS; the server snapshot is JSON at rest, so enable disk encryption and secure backups.

The sync client performs a three-way merge and stops on conflicting edits rather than silently overwriting records. Users and password hashes are included so the same local user accounts can be used after a successful sync, but each device still has its own browser session.

## Optional WhatsApp Cloud API

The server can also send approved invoice and due-reminder template messages. Configure `BOOKPOS_WHATSAPP_ACCESS_TOKEN`, `BOOKPOS_WHATSAPP_PHONE_NUMBER_ID` and `BOOKPOS_WHATSAPP_GRAPH_VERSION` on the server only; optionally set the invoice/reminder template names and template language. A customer must have a separate international WhatsApp number and a recorded opt-in timestamp. The client writes pending/sent/failed message events to the append-only `audit` store, which is included in cloud snapshots. See [WHATSAPP-SETUP.md](../WHATSAPP-SETUP.md) for Meta template configuration. Never expose the Meta access token to the browser.
