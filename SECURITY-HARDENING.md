# BookPOS security layers and boundaries

## Web and PWA delivery
- The entry page includes a Content Security Policy fallback for GitHub Pages and packaged WebViews.
- Vercel adds HTTP response security headers: Content Security Policy with frame ancestors disabled, X-Content-Type-Options, Referrer-Policy, X-Frame-Options, HSTS, Permissions-Policy and a popup-compatible Cross-Origin-Opener-Policy.
- Camera and USB access are restricted to the app origin. Microphone and geolocation are disabled.
- The service worker only caches same-origin GET assets and does not intercept transaction writes.

## Windows desktop shell
- Electron uses the secure bookpos://app origin and confines file access to the packaged dist directory.
- Context isolation, sandboxing and web security are enabled; Node integration is disabled.
- Untrusted navigation and arbitrary child windows are denied. External HTTP(S) links open in the system browser.
- Camera permission is limited to video-only media requests.

## Local account controls
- Password records use PBKDF2-SHA256 with 210,000 iterations and random per-user salts.
- Failed login lockout, a 30-minute idle timeout and a 12-hour absolute session lifetime are enabled.
- These are local-device controls, not server-side authorization.

## Optional cloud sync server
- Configure HTTPS, an exact CORS origin and unique per-store bearer secrets of at least 32 characters.
- The server checks store authorization, request size, rate limits, schema, duplicate IDs and optimistic revision If-Match before replacing a snapshot.
- Snapshots are written with restrictive file permissions and atomic rename. Device-local sync tokens are excluded from snapshots.
- Conflicts fail closed with HTTP 409; back up both devices before resolving them.
- Do not put sync secrets in frontend build variables or commit .env files.

## Request and printer hardening
- Sync request quotas are keyed by the authenticated store when per-store tokens are enabled, so tenants behind a shared reverse proxy do not consume one another's quota. Unauthenticated attempts remain source-address limited, and the in-memory rate-bucket table is bounded.
- Token values are hashed to fixed-size digests before timing-safe comparison.
- Snapshot and WhatsApp endpoints accept only the `application/json` media type (optionally with parameters). The WhatsApp send route advertises its own POST CORS preflight rather than inheriting the snapshot API methods.
- User-controlled receipt text is stripped of C0/C1 control bytes before ESC/POS encoding, preventing product/customer/payment/date text from injecting printer commands.
- CodeQL security-extended analysis runs for JavaScript/TypeScript and GitHub Actions workflows on pushes, pull requests and a weekly schedule.

## Offline backup protection
- Settings supports password-protected backup files using PBKDF2-SHA256 (310,000 iterations) and AES-256-GCM with a fresh random salt and 96-bit nonce for every export.
- Encrypted restores authenticate the ciphertext, reject incorrect passwords or modified files, and download the pre-restore safety copy encrypted with the same passphrase.
- Older plain JSON backups remain compatible; they are not encrypted and should be stored only in a protected location.
- The backup passphrase is never saved by BookPOS. A forgotten passphrase cannot be recovered. Keep it separately from the backup file.
- Encrypted archive input is bounded to reduce memory-exhaustion risk.

## Important data boundary
BookPOS stores records in IndexedDB on each device. The database is not encrypted at rest by BookPOS, and local role checks are not a substitute for server authorization. Use full-device encryption, operating-system accounts and physical access controls on shop computers. Keep separate offline backups and restrict access to the sync server's persistent volume. A person with unrestricted access to the browser profile or developer tools can alter local state.

## Release controls
- Web, desktop and Android package workflows require automated tests and production builds to pass.
- Pull-request packaging creates preview/debug artifacts only. Debug-signed APKs are explicitly excluded from public GitHub Releases; public Android APK/AAB assets are published only when the permanent private keystore secrets are configured. The Windows installer remains unsigned until a code-signing certificate is configured.
- A debug APK is for evaluation only and must not be presented as a production release.
- Verify signed artifacts, update-over-install, permissions, printers and backup/restore on real devices before launch.

## Hosting note
The vercel.json headers apply when served through Vercel. GitHub Pages does not offer the same arbitrary response-header configuration; its entry-page CSP meta tag is only a fallback and cannot replace HTTP-only headers such as HSTS or frame-ancestors.
