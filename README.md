# BookPOS — Bookstore & Stationery POS (Windows release v1.2.55)

Offline-first POS with double-entry journals, local login/roles, advanced reports, optional self-hosted multi-device sync and compatible USB ESC/POS printing. Core records remain in IndexedDB on each browser until a sync server is configured.

**Install/use BookPOS:** [Open the published BookPOS web app](https://brainsparkbyzm-ai.github.io/BookPOS/). This is the GitHub Pages installable web build; store data remains local to the browser/app unless you configure cloud sync.

**Official downloads:** [Windows Setup, Portable EXE and Android preview](https://brainsparkbyzm-ai.github.io/BookPOS/download.html). The Android preview is debug-signed until the owner's permanent keystore is configured.

**WhatsApp invoices and due reminders:** [Read the secure setup guide](WHATSAPP-SETUP.md). This requires a self-hosted HTTPS sync server and Meta WhatsApp Business credentials; customer consent is required and delivery webhooks are not configured.

## Requirements
- Windows 10/11, macOS or Linux
- Node.js 24+ and npm
- Chrome or Edge recommended

## Run locally (Windows PowerShell)
1. Extract this ZIP.
2. Open the extracted `BookPOS-Complete-v1` folder.
3. Open PowerShell in that folder.
4. Run:

```powershell
npm install
npm test
npm run build
npm run dev
```

5. Open the `http://localhost:5173` address shown in the terminal.
6. Stop the server with `Ctrl+C`.

## Tests

Run the automated core tests with:

```powershell
npm test
```

## Encrypted offline backups
In Settings → Backup & restore, use **Download encrypted backup** to create a password-protected archive. BookPOS uses PBKDF2-SHA256 and AES-256-GCM; create a passphrase of at least 12 characters and keep it separate from the backup file. Restore accepts both encrypted backups and older plain JSON backups. BookPOS does not store or recover the backup password. A forgotten password means the encrypted archive cannot be restored.

## Production build
```powershell
npm install
npm run build
npm run preview
```
Production files are created in `dist/`.

## 1.1.2 camera permission improvements
- Added a confirmation dialog before each camera scanner starts: POS Billing, Inventory lookup and Add/Edit Product.
- The dialog reports the browser camera permission state (granted, not yet allowed, blocked, or unknown where the Permissions API is unavailable).
- Allow starts the camera only after an explicit user action; Keep camera OFF, Escape and clicking the backdrop cancel without starting it.
- Blocked-permission guidance explains how to allow camera access in Chrome site settings.

## 1.0.8 improvements
- Added part-payment-at-checkout for customer sales: the app records the full invoice charge and the amount received as separate customer-ledger entries within the same IndexedDB transaction as stock deduction and sale creation.
- Added part-payment recording for stock purchases: the supplier bill and amount paid are posted together with the purchase and stock/cost update.
- Manual customer receipts and supplier payments are checked against the latest ledger balance and inserted in a single read/write IndexedDB transaction, preventing stale-screen overpayments across tabs.
- Money calculations in the sub-ledger use integer minor units (two decimal places) to avoid floating-point balance drift.
- Return credit notes also adjust balances for part-paid credit sales.
- Backup validation now rejects duplicate record IDs that could overwrite records during restore.
- Receipt and sales/purchase history display amount received/paid and outstanding balances.
- PWA navigation is network-first with cached-page fallback; failed asset requests are no longer incorrectly replaced with index.html.

## 1.0.6 improvements
- Added paid-in-full vs credit status to checkout and stock purchases.
- Credit sales and purchases automatically post their receivable/payable entries in the same IndexedDB transaction as stock and transaction records.
- Credit-sale returns automatically create customer credit notes in the same transaction as stock restoration.

## 1.0.5 improvements
- Added customer and supplier sub-ledgers with validated manual charges, receipts, supplier bills and supplier payments.
- Added account balance summaries, append-only ledger history and CSV export.
- Database upgrades to schema 3 and includes ledger data in backups/restores; older schema 1/2 backups remain accepted.
- The ledger supports manual opening balances and payments; 1.0.6 added automatic posting for credit sales/purchases.

## 1.0.4 improvements
- Fixed a partial-return status bug: an invoice now remains partially returned until every sold unit has actually been returned.
- Added sale integrity checks so saved invoice subtotal, total, discount and cost must agree with their item lines.
- Expanded automated coverage for partial-return status and inconsistent sale totals.

## 1.0.3 improvements
- POS discount, selected customer and payment method now remain selected when cart quantity or items change.
- Profit/revenue calculations exclude collected sales tax; tax is not treated as store income.
- Refund records store their net subtotal and tax separately, and report calculations exclude refunded tax.
- Duplicate product lines and invalid prices/costs are rejected in the atomic sale operation.
- Customers and suppliers linked to historical transactions cannot be deleted accidentally.
- Product search also matches stored barcodes.
- PWA cache version is advanced and previous BookPOS caches are cleaned on activation.

## Included
- Overview dashboard: monthly sales, estimated net profit/loss, today's sales, stock valuation, recent bills and low-stock list.
- POS checkout: search by title/author/ISBN/internal code, cart quantities, discount, tax, customer, payment method, paid/part-paid/credit settlement, and due balance.
- Product catalogue: books and stationery categories, brand/author, ISBN/model, barcode, unit, rack/shelf, cost, price and stock; unique product codes, QR and barcode label print.
- POS Billing has a dedicated continuous scanner that can add multiple scanned items to the cart without refreshing the camera view. Inventory Add/Edit Product has a separate one-shot scanner that fills the barcode field. The two workflows use independent controls and stop handlers.
- The sidebar now has an animated collapse/expand slider button and remembers the selected state on this browser.
- Scanner UI-wiring tests cover the separate POS and inventory flows and sidebar toggle.
- Sales history, invoice search and CSV export.
- Partial or full item returns/refunds; remaining quantities are validated and stock is restored atomically. Repeated/over-quantity returns are blocked.
- Stock purchases with weighted-average cost updates and paid/part-paid/credit settlement, customers, suppliers, expenses, monthly reports, store settings, and validated JSON backup/restore.
- IndexedDB local storage and PWA scaffold.

## v1.2.0 feature set
- **Navigation:** restored delegated sidebar routing for every supported view with role-aware visibility and access checks.
- **Double-entry accounting:** chart of accounts, atomic journals for sales, purchases, returns, expenses and ledger activity; Trial Balance, Income Statement and Balance Sheet; balanced manual journals and a one-time opening-balance entry.
- **Historical migration:** the app upgrades IndexedDB schema 3 to 4, seeds the chart of accounts and backfills journals for compatible historical transactions. Unsupported or incomplete historical rows are reported in the browser console rather than silently guessed.
- **Login and roles:** first-run Administrator setup, PBKDF2-SHA256 password hashes (210,000 iterations), 12-hour browser session, 5-failure/15-minute username lockout, 30-minute idle lock, 12-hour absolute session lifetime, and Administrator/Manager/Cashier page permissions. This is local-device access control—not server-side authentication or encryption of the IndexedDB database.
- **Advanced reports:** 7/30/90-day, year and all-time reporting for net sales, COGS, gross profit, expenses, operating profit, purchases, receivables, payables, top products, low stock, inventory valuation and CSV export.
- **Multi-device sync:** included optional three-way merge client and self-hosted Node.js sync service. It is **not a hosted cloud account**; deploy the service on a persistent server behind HTTPS, use a unique 32+ character token and configure the exact BookPOS origin before syncing between devices. Conflicts stop rather than silently overwrite.
- **Thermal printing:** included WebUSB ESC/POS connector, test print, automatic receipt attempt and browser-print fallback. It requires a compatible USB ESC/POS printer and Chrome/Edge on HTTPS or localhost; serial/Bluetooth/network printer models may need separate support. Physical hardware is not certified by automated tests.
- **Existing workflows preserved:** product and stationery catalogue, independent POS/Inventory/Product Entry barcode scanners, checkout, partial payments, sales history, returns/refunds, weighted-average purchases, customer/supplier ledgers and JSON backup/restore.

## Important deployment and accounting notes
- Keep a current JSON backup before upgrading. IndexedDB is browser-origin-specific; use the same browser and `http://localhost:5173` origin to access the existing local store records. If Vite switches to another port or you use a LAN IP instead of localhost, the browser sees a separate database. Do not clear site data.
- On first login after upgrade, create the Administrator account if no users exist. Use a unique password of at least 10 characters.
- After migration, review Accounting and post **verified opening balances once** for opening cash, bank, stock value, receivables and payables. The app cannot infer historical balances that were never recorded. Use manual journals for later corrections.
- Local PBKDF2 login/roles protect ordinary app navigation on that browser but do not encrypt IndexedDB or defend against someone with unrestricted access to browser developer tools or the device. Do not treat this as server-grade security for a shared/public computer.
- The self-hosted sync server stores JSON snapshots on its host disk. Use HTTPS in production, protect the host filesystem with disk encryption and backups, restrict access to the token, and configure `CORS_ORIGIN` to the exact BookPOS web origin. Users/password hashes are included in the shared store snapshot; browser sessions are not.
- Barcode scanning requires camera permission plus HTTPS or localhost. POS scanning is continuous; Inventory and Add/Edit Product scanning are separate one-shot flows. Zoom/torch and reading distance depend on hardware, focus, lighting and barcode size.
- Thermal-printer compatibility depends on USB interface and ESC/POS support. Connect and test the specific printer before relying on direct print; browser print remains the fallback.
- This package does not include an Android APK, Windows EXE, payment gateway, automatic bank reconciliation, or hosted cloud infrastructure. The production build must be confirmed on the target Windows PC using `npm run build`; hardware and remote cloud deployment require real-device testing.

## First-time checklist
1. Enter shop name, phone, address, currency and tax rate in Settings.
2. Add books with correct purchase cost, selling price and opening stock.
3. Download a backup.
4. Make a sample sale; verify stock decreases and receipt prints.
5. Test a partial and a full refund; verify stock and customer credit balance are restored/adjusted as expected.
6. Test a part-paid customer sale and supplier purchase; confirm the due balance and subsequent manual payment are correct.
7. Back up at the end of each business day.


## v1.1.0 Navigation sidebar
- Navigation slider now turns the full sidebar ON/OFF.
- OFF slides the navigation panel completely out of view and expands the content area.
- A persistent floating Navigation button appears while OFF so the sidebar can be turned ON again.
- Mobile uses a slide-in drawer with backdrop and Escape-to-close behavior.
- Sidebar preference is saved in this browser.


## v1.1.1 camera reliability update
- ZXing modules are statically imported before a camera button click, avoiding an asynchronous module-load delay before requesting camera permission.
- Camera stream startup tries 1080p, 720p, environment-facing and generic webcam constraints in sequence.
- The app explicitly attaches the stream, starts video playback and waits for real video frames before reporting the camera as active.
- Correct ZXing v0.1.5 options-object constructor is used; the live video element is passed to decodeFromVideoElement.
- The native BarcodeDetector API is used as an optional fast path when present; ZXing remains the fallback decoder.
- Common retail formats include EAN/UPC, Code 128/39/93, Codabar, ITF, QR, Data Matrix, PDF417 and Aztec.
- Better scanning status, center guide, continuous autofocus where supported, plus safer stop handling for quick one-shot detections.
- Real camera behavior still needs verification on the target webcam; no software can guarantee a scan distance on every camera/barcode.

- Continuous POS scanning re-arms only after the previous barcode has left the frame, reducing repeated cart additions when a label is held in front of the camera.


## 1.1.3 camera reliability and layout update
- Scanner preview and controls use a responsive aligned grid; the preview uses a consistent 16:9 frame on desktop and an adaptive layout on mobile.
- Added a camera selector when more than one webcam is available, so a green/failed camera can be switched without leaving the scanner.
- Switched the default webcam request to a broadly compatible 720p-first mode, with 640×480 and browser-default fallbacks; rear-camera preference is used on mobile.
- Normal “no barcode in this frame” ZXing results are no longer shown as decoder recovery errors.
- Added a diagnostic for a solid-green camera image with clear troubleshooting guidance.
- Fixed the idle-progress timer and preserved independent POS, Inventory lookup and Product Entry scanner stop handlers.
- Real webcam hardware still needs testing on the target PC. A solid-green feed may originate from the webcam driver, virtual camera, Windows privacy controls or browser video pipeline; selecting another available camera is the first in-app recovery step.


## v1.1.4 premium Sage Green & Warm Ivory UI
- Updated visual system to Deep Ink #192C2A, Sage Green #2F6F62, Warm Ivory #F7F7F2, Muted Brass #D8A85D and Soft Border #E2E7E1.
- Manrope headings and DM Sans interface/body typography.
- Redesigned navigation, page header, dashboard KPIs and sales trend, POS product picker/cart, inventory summary/catalogue and Settings layout.
- Global product/barcode search routes to POS search or Inventory search.
- Existing IndexedDB, sales, stock, returns, ledgers, backup and scanner workflows are retained.


## v1.1.5 Navigation repair

Restored the missing asynchronous `go(nextView)` route handler used by sidebar and dashboard shortcut buttons. The handler validates destinations, stops active scanners, refreshes IndexedDB-backed state, and renders the selected section. The service-worker cache was bumped to ensure the new app shell is loaded.

## v1.2.1 release hardening
- Store Profile updates now merge into existing settings instead of replacing the whole settings record. This preserves device-specific cloud server URL, access token, Store ID and last-sync status when shop details are edited.
- Vite production output splits ZXing scanner, QR-code and barcode-label libraries into separate chunks to reduce the initial application JavaScript payload and improve cache reuse.
- Release metadata and service-worker cache are advanced to v1.2.1.
- Cloud remains optional for a single-computer shop. For multiple devices, deploy the included sync service over HTTPS and configure the same Store ID on each device.


## v1.2.3 launch hardening
- Local browser sessions automatically lock after 30 minutes of inactivity and retain a 12-hour absolute lifetime. A route change refreshes the user record from IndexedDB before access is granted, so role changes or disabled users are rechecked on navigation.
- Sales History now has a Reprint action. It uses the connected ESC/POS printer when available and falls back to the browser receipt dialog.
- Settings now lets the shop choose 58 mm or 80 mm thermal paper; receipt lines wrap product names to the selected paper width.
- Sync server supports per-Store-ID bearer secrets through `BOOKPOS_SYNC_TOKENS_JSON`, security response headers and a per-IP request limit. The single-store `BOOKPOS_SYNC_TOKEN` setting remains compatible.
- Sync server request-size errors now return HTTP 413.
- Release metadata and service-worker cache are advanced to v1.2.3.

## Remaining production prerequisites
- Local login/roles remain browser-local controls, not server-side authorization or encryption. Do not expose a local IndexedDB application as a multi-user internet service.
- Cloud sync is still optional for one-computer operation. For multi-device use, deploy the sync service over HTTPS on persistent encrypted storage, configure a dedicated Store-ID secret, and test with a second physical device before storing real transactions.
- USB ESC/POS printing depends on the specific printer USB interface and browser support. The software can build a receipt and send a test print, but the actual printer model must be paired and tested before relying on it.
- Create a backup, enter verified opening balances, and reconcile the Trial Balance and Balance Sheet against the shop's actual records before go-live.


## v1.2.3 final verification and launch preparation
- Backup export now reads all IndexedDB stores inside one read-only transaction, producing a consistent point-in-time snapshot.
- Restore and erase operations first trigger a downloadable safety backup; erase uses one atomic IndexedDB transaction instead of deleting records one by one.
- USB thermal printer setup now releases an opened device/interface if connection setup fails, and detects incomplete USB transfers instead of silently accepting a partial receipt.
- Added Docker + Caddy deployment files for the optional sync service, including persistent data volume, health check, per-store token configuration and automatic HTTPS reverse proxy. See `sync-server/DEPLOYMENT.md`.
- Release metadata and service-worker cache are advanced to v1.2.3.

## Live launch gates that require the shop owner's real data/accounts/devices
- **Accounting:** enter actual opening cash, bank, inventory value, customer receivables and supplier payables once, then reconcile Trial Balance and Balance Sheet to the shop's books. Do not use made-up opening balances.
- **Cloud:** optional for a single-computer shop. Multi-device use requires a VPS/domain, HTTPS, a private token and a second physical device; deployment templates are included but no hosted account or domain is provisioned by this ZIP.
- **Printer:** connect and test the exact USB ESC/POS model at its configured 58 mm or 80 mm width. Physical print quality/cutting is not verifiable in automated tests.
- **Security:** local login/roles are browser-local access controls, not server-side authentication or database encryption. Use a dedicated trusted device, OS account protection and encrypted backups.
- **Mobile/HTTPS:** test the responsive UI on the actual phone/tablet and deploy the front-end to an HTTPS origin before using its camera there.
- **Build:** run `npm install`, `npm test`, and `npm run build` on the target Windows PC. This workspace could run the Node test suite, but could not resolve npm registry DNS to install Vite for a fresh production build.


## v1.2.4 final hardening
- CSV exports neutralise formula-like untrusted text cells to reduce spreadsheet formula-injection risk while preserving numeric cells.
- Password verification validates PBKDF2 iteration bounds, salt/hash encoding and maximum password length before performing expensive derivation, preventing malformed backup records from requesting unbounded CPU work.
- Manager accounting access is read-only; only an Administrator can create general journals or post opening balances, with role checks repeated at form submission.
- Return processing now reconciles the invoice's remaining amount paid and balance due in the same transaction as stock, return, journal, ledger and audit updates. Legacy return history is reconciled once when a sale first receives a v1.2.4 return; subsequent returns apply incrementally.
- Bill and refund tax calculations round to two decimal minor units before journal posting, avoiding sub-cent debit/credit entries.
- Removed a duplicate, non-atomic audit write from the return UI; the database transaction remains the single audit source.

## v1.2.4 remaining production gates
- Local admin/manager/cashier access remains browser-local and is not server-side authorization or IndexedDB encryption.
- Cloud sync requires owner-provisioned HTTPS hosting and a second device to verify real-network behavior.
- Physical USB ESC/POS printers must be tested for the actual model, paper width, cutter and print quality.
- Opening cash, bank, inventory, customer receivables and supplier payables must be entered from verified shop records, then reconciled by the owner/accountant.
- Real phone/tablet responsive checks and backup restore on a separate browser/device are required before live trading.


## v1.2.4 final verification
- Automated test suite: 112 passed, 0 failed in the development workspace.
- JavaScript syntax checks: all source, test, sync-server and Vite configuration files passed.
- The v1.2.3 production build was confirmed on the user's Windows PC. The v1.2.4 production build must be rerun on the target PC after dependency installation.
- Real shop opening balances, physical printer, HTTPS cloud hosting, second-device synchronization and phone/tablet testing remain deployment-specific go-live gates.


## Mobile / app packaging

BookPOS includes a standalone PWA manifest, app icons and a Capacitor configuration starting point. See `mobile/APP-STORE-PACKAGING.md` for Android and iOS wrapper steps. App-store publication, signing, privacy declarations and device testing remain separate release tasks.

## v1.2.5 customer, supplier and responsive workflow polish
- Login view is centered in the viewport with a single-column mobile form.
- POS checkout uses one compact product finder row with a dedicated billing scanner; product tiles stay hidden until the user searches or scans instead of filling the checkout workspace by default.
- Customer account screens show lifetime sales, receipts, refunds and receivables, with linked invoices, payments and return activity. Automatic sub-ledger entries are not duplicated alongside the invoice/return record in the account timeline.
- Supplier account screens show purchase totals, payments and amounts payable, with linked supplier invoices and a separate supplier receiving barcode scanner. A scanned existing product opens a prefilled purchase form; an unknown code can be registered and then received.
- Editing a product and scanning its existing barcode no longer incorrectly reports the same product as a duplicate.
- Customer/supplier account history remains in local IndexedDB and linked people records cannot be deleted; download and retain full backups. Local browser storage is not a substitute for an independent backup or cloud replication.
- Darker readable text, responsive customer/supplier cards, compact mobile controls, and desktop layouts that use wider screens more effectively.
- PWA manifest/icons and Capacitor starter configuration are included for web installation and Android/iOS wrapper preparation. Store submission/signing is not performed by the web build.

## v1.2.5 final verification gates
- Automated tests: 122 passed, 0 failed in the development workspace.
- JavaScript syntax: app modules, test modules, sync server and Vite config pass `node --check`.
- A fresh Vite production build could not be run in this workspace because npm registry dependency installation timed out. Run `npm install`, `npm test`, and `npm run build` on the target Windows PC.
- Test actual 320px/phone, tablet and desktop viewport sizes; camera and app-store WebView permissions require physical devices.
- Use the same browser origin (`http://localhost:5173`) to access existing IndexedDB records; do not clear site data. Download a full JSON backup before upgrading.


## v1.2.6 branded website QR receipt

- Thermal and browser receipts now print a single QR code that always encodes the store's official website URL configured in Settings. Invoice number remains printed as text; no invoice-ID barcode is printed on receipts.
- Receipt header uses the saved store identity (shop name, address, phone, email and website).
- Each sale records the cashier's logged-in display name and the customer's name at checkout; reprints use the saved sale details rather than whichever user is currently signed in.
- Added cash-tendered and change-due handling for cash sales; accounting still records only the amount applied to the invoice.
- Settings includes official receipt website, store email, slogan and return policy. The website URL is normalized to HTTPS.


## v1.2.7 receipt and supplier-account hardening

- Receipt layout uses stable 58mm/80mm column widths, wraps long names and prints the saved logo and store profile fields.
- POS accepts a separate customer name. Matching named customers are auto-saved from the fifth purchase; credit/part-paid accounts are created immediately, and previous matching anonymous invoices are linked.
- Every supplier-linked purchase now posts the supplier bill and payment records, including paid purchases. Startup backfills older supplier purchase records once.
- Supplier returns that exceed an outstanding payable are reclassified to the Supplier Receivable asset account; refund receipts reduce the receivable, with balance limits.
- Customer/supplier account history remains in local IndexedDB; export independent JSON backups regularly.
