# QRAlalay Public Website: Security Overview

The public website (`www.qralalay.app`) is the page a bystander's browser opens after scanning a Recipient's QRAlalay card. It requires no login by design so a bystander can request help immediately. Security is enforced by strict server-side authorization, high-entropy capability tokens, minimal public disclosure, and browser hardening.

## How a scan works

1. Each printed QR card encodes a URL: `https://www.qralalay.app/scan/<token>`.
2. The website sends `<token>` to the `public-qr-view` Supabase Edge Function and renders only the minimal approved public card details.
3. The bystander may call a confirmed Barangay number or 911, submit an assistance request (with optional landmark, note, and optional one-time GPS reading), separately opt in to temporary live location sharing (up to 30 minutes), check status, or cancel a mistaken request before the server deadline.

All access, rate-limit, and lifecycle rules are enforced server-side in Supabase Edge Functions and PostgreSQL `SECURITY DEFINER` RPCs so they hold even if a caller bypasses the web UI.

## Threats and protections

| Risk | Protection | Where |
|---|---|---|
| **Guessing a card's link** | Cryptographic random QR tokens hashed with SHA-256 server-side; invalid lookups are subject to per-IP quotas. | `QRAlalay-Backend/supabase/functions/issue-qr-card/`, `public-qr-view/`, `_shared/http.ts` |
| **A lost or stolen card** | Revoking or replacing a card invalidates the previous token hash immediately; inactive cards return `not active`. | `QRAlalay-Backend/supabase/migrations/` (`revoke_qr_card`, `get_public_qr_view`) |
| **Revealing private data** | `public-qr-view` returns only active card confirmation, barangay name, confirmed contacts, and optional official-approved display name/assistance instructions. Never addresses, phone numbers, medical notes, or private photos. | `QRAlalay-Backend/supabase/functions/public-qr-view/` |
| **Flooding the system with fake requests** | Public Edge Functions enforce per-IP hashed-bucket quotas, and repeated requests for the same Recipient attach to the open assistance case instead of creating duplicates. | `QRAlalay-Backend/supabase/functions/_shared/http.ts`, `submit-assistance-request/` |
| **Unauthorized cancellation or spoofed location** | Request status, cancellation, and live location sharing use separate browser-generated high-entropy capability tokens stored as SHA-256 hashes server-side. Cancellation expires automatically; location sessions expire after 30 minutes and stop on cancellation or case closure. | `QRAlalay-Backend/supabase/functions/cancel-assistance-request/`, `location-share/`, `public-assistance-status/` |
| **Eavesdropping** | HTTPS-only: production builds refuse non-HTTPS or non-`*.supabase.co` URLs; Vercel sends HSTS headers; browsers require HTTPS for Geolocation. | `QRAlalay-Web/vite.config.js`, `QRAlalay-Web/vercel.json` |
| **Cross-Site Scripting (XSS)** | Strict Content-Security-Policy restricts scripts to `'self'` and network connections to the configured Project B origin. Fonts are self-hosted (`@fontsource/poppins`). | `QRAlalay-Web/vite.config.js` |
| **Clickjacking** | `X-Frame-Options: DENY` and `frame-ancestors 'none'`. | `QRAlalay-Web/vercel.json` |
| **Token leakage via Referer** | `Referrer-Policy: no-referrer` prevents the `/scan/<token>` URL from leaking to external sites. | `QRAlalay-Web/index.html`, `QRAlalay-Web/vercel.json` |
| **Search-engine indexing** | `noindex` meta tag and `Disallow: /` in `robots.txt`. | `QRAlalay-Web/index.html`, `QRAlalay-Web/public/robots.txt` |
| **Cross-origin abuse** | Public Edge Functions validate the `Origin` header against `PUBLIC_WEB_ORIGINS`. | `QRAlalay-Backend/supabase/functions/_shared/http.ts` |
| **Unneeded browser permissions** | `Permissions-Policy` permits `geolocation=(self)` and blocks camera, microphone, payment, and USB. | `QRAlalay-Web/vercel.json` |
| **Misconfigured production deploys** | `vite build` fails if `VITE_SUPABASE_URL` or `VITE_SUPABASE_PUBLISHABLE_KEY` is missing, non-HTTPS, localhost, or a service-role key. | `QRAlalay-Web/vite.config.js` |

## Known limits

- **Anyone holding a physical card can open its public scan page.** This is intentional so a bystander can help; therefore the public payload is strictly minimized.
- **QR URLs appear in hosting access logs.** Only the hosting account owner can access those logs.
- **A person with a real card could submit a false request.** Every request is reviewed by Barangay Officials, requires responder/guardian workflow confirmation, and allows mistaken-request withdrawal within the server cancellation window.
