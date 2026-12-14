# BookPOS WhatsApp Cloud API setup

WhatsApp is an optional server-side integration. The browser stores customer contact/consent records and sends requests to the BookPOS sync server. **Never put a Meta access token in BookPOS Settings, localStorage, IndexedDB, GitHub Pages, Vercel frontend variables or client-side source.**

## 1. Configure Meta

In Meta for Developers, configure a WhatsApp Business phone number and create/approve the two WhatsApp message templates used by BookPOS:

- `bookpos_invoice`: seven body text parameters in this order: customer name, invoice number, invoice date, total, amount paid, balance due, store name.
- `bookpos_due_reminder`: three body text parameters in this order: customer name, outstanding balance, store name.

The template names can be changed using the server environment variables below. The template language code must exactly match a language approved for each template. Templates must comply with Meta's current WhatsApp Business messaging rules and category requirements.

## 2. Configure the self-hosted sync server

Deploy `sync-server/` to an owner-controlled Node.js host with persistent storage and HTTPS. Keep the existing per-store sync token configuration. Add these environment variables to the server process only:

| Variable | Purpose |
|---|---|
| `BOOKPOS_WHATSAPP_ACCESS_TOKEN` | Meta WhatsApp Cloud API access token |
| `BOOKPOS_WHATSAPP_PHONE_NUMBER_ID` | Meta WhatsApp Business phone-number ID |
| `BOOKPOS_WHATSAPP_GRAPH_VERSION` | Graph API version, for example `v22.0`; use a currently supported version in your Meta app |
| `BOOKPOS_WHATSAPP_INVOICE_TEMPLATE` | Optional; defaults to `bookpos_invoice` |
| `BOOKPOS_WHATSAPP_REMINDER_TEMPLATE` | Optional; defaults to `bookpos_due_reminder` |
| `BOOKPOS_WHATSAPP_TEMPLATE_LANGUAGE` | Optional; defaults to `en` |

Set `CORS_ORIGIN` to the exact frontend origin (scheme and hostname only). For the public GitHub Pages app this origin is `https://brainsparkbyzm-ai.github.io` — do not add `/BookPOS` to the CORS origin. Use the same HTTPS sync server URL, per-store token and Store ID in BookPOS Settings → Cloud sync. The same server endpoint handles snapshot sync and WhatsApp sends.

Restart the server after changing environment values. The `/health` endpoint does not expose secrets or confirm Meta credentials; send a consented test invoice from a test customer to verify the full integration.

## 3. Record customer consent

Edit a customer and enter the full international WhatsApp number (digits with country code). The WhatsApp permission checkbox is off by default. Tick it only after the customer has explicitly agreed to receive invoice and balance messages on WhatsApp. BookPOS records the local consent timestamp and the staff account that recorded it; unticking the box records a revocation. A number by itself is not permission.

## 4. Send and review messages

- After a sale, open Sales History and use **Send invoice on WhatsApp** for an opted-in customer.
- For a customer with an outstanding balance, use **Send due reminder** from the customer list or account.
- BookPOS records an append-only pending event and a sent/failed result in the existing audit store. Audit entries travel with the configured three-way cloud snapshot sync.
- The accepted result includes the Meta message ID. “Accepted” means Meta accepted the API request; it does not confirm delivery or reading. This release does not subscribe to delivery webhooks. A pending event without a final result means the browser/server process may have stopped before recording the outcome; check the Meta WhatsApp Manager and audit log before retrying to avoid duplicate messages.

Only template messages are sent by this implementation. Real delivery requires valid Meta credentials, a registered phone number, approved templates, correct template language, production HTTPS hosting, and customer permission. A recorded checkbox is an operational consent record; it does not independently prove the customer gave permission or replace your legal/privacy obligations.
