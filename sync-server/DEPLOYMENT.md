# BookPOS cloud sync deployment (self-hosted)

This package includes a self-hosted sync service; it is **not** a hosted cloud account. Deploy it only if the shop needs more than one device to share the same records.

## Requirements

- A VPS or host with Docker Engine and Docker Compose v2.
- A domain or subdomain such as `sync.example.com` with an A/AAAA DNS record pointing to the VPS.
- Inbound TCP ports 80 and 443 open.
- Persistent storage for the Docker volume `bookpos_sync_data`.
- A public HTTPS origin for the BookPOS front-end, set as `BOOKPOS_APP_ORIGIN`.

## 1. Create a strong store token

On Windows PowerShell:

```powershell
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$token = [BitConverter]::ToString($bytes).Replace('-', '').ToLowerInvariant()
$token
```

Keep the generated token private. It is a bearer secret: anyone who has it can read/write that store snapshot.

## 2. Configure deployment

From this `sync-server` directory:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set:

- `BOOKPOS_SYNC_DOMAIN` to the sync subdomain whose DNS points to the VPS.
- `BOOKPOS_APP_ORIGIN` to the exact public BookPOS front-end origin (for example `https://pos.example.com`).
- `BOOKPOS_STORE_ID` to a stable Store ID.
- Put the same generated token in `BOOKPOS_STORE_TOKEN` and in `BOOKPOS_SYNC_TOKENS_JSON`, replacing the placeholder in both places.

Do not commit `.env` or send the token in chat/email. `.env` is ignored by the repository template.

## 3. Start the service and automatic HTTPS

```powershell
docker compose --env-file .env up -d --build
docker compose ps
```

Caddy obtains and renews the TLS certificate automatically after DNS is correct and ports 80/443 are reachable. Verify:

```powershell
Invoke-RestMethod "https://$((Get-Content .env | Where-Object { $_ -like 'BOOKPOS_SYNC_DOMAIN=*' }) -replace '^BOOKPOS_SYNC_DOMAIN=','')/health"
```

Expected JSON includes `ok: true`. The sync API is reverse-proxied internally; do not expose port 8787 publicly.

## 4. Configure each BookPOS device

In BookPOS → Settings → Cloud Sync, enter:

- Server URL: `https://sync.example.com` (your actual domain)
- Access token: the generated store token
- Store ID: the exact value of `BOOKPOS_STORE_ID`

Use the same URL, token and Store ID on every device that belongs to this store. Make a separate JSON backup on each device before the first sync. Start with test data and review sync conflicts before using live sales.

## 5. Backups and recovery

- Back up the `bookpos_sync_data` Docker volume regularly to separate storage.
- Encrypt the VPS disk/backup destination at rest and restrict SSH/Docker access.
- Keep the token in a password manager; rotate it by updating `.env` and restarting the stack.
- A 409 conflict is intentionally not auto-overwritten. Retry after reviewing both devices and preserving backups.

## Important limits

- This configuration makes the sync service deployable, but it does not provision a VPS, buy/configure a domain, or deploy itself. Those require the shop owner's hosting account and DNS access.
- The service stores JSON snapshots on the host volume. HTTPS protects data in transit; disk encryption and volume backups protect data at rest.
- User password hashes are included in a store snapshot so users can sign in on synced devices. Browser sessions and the cloud bearer token are not synced.
- Local BookPOS login/roles remain browser-local controls and are not server-side authorization for the POS application itself.
