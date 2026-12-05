# QRAlalay Website

QRAlalay is a **Capstone System Prototype** for community assistance and recipient reunification, developed by the QRAlalay Student Research Team as an Undergraduate Capstone Project at the Technological University of the Philippines (TUP). The study location is Barangay 206, Tondo, Manila, Philippines. This context does not represent TUP or Barangay 206 as an official operator, endorser, or owner. The system is not an official emergency dispatch service or a substitute for professional emergency assistance. Public support and privacy inquiries: [qralalayhelp@gmail.com](mailto:qralalayhelp@gmail.com) · [www.qralalay.app](https://www.qralalay.app). Tagline: “Teknolohiya na may malasakit.”

The QRAlalay Website is the public assistance website served at [www.qralalay.app](https://www.qralalay.app). A Recipient's printed QR card links to `/scan/<token>`. When a bystander scans the card, the website retrieves only the approved minimal public details for that card and provides a short, account-free flow to notify Barangay 206 and the linked guardian.

The website is built with React and Vite as a static site deployed on Vercel. It supports English and Filipino, one-time optional GPS capture, separate explicit consent for temporary live location sharing, confirmed Barangay/911 calling actions, status checking, and mistaken-request cancellation while the server window is open.

## Website flow

1. A bystander scans a Recipient's QR card and opens `/scan/<token>`.
2. The website calls the public `public-qr-view` Edge Function to verify the card and load approved public details (barangay name, confirmed contacts, and optional approved display name/assistance instructions).
3. The bystander may call the confirmed Barangay number or 911, or submit an assistance request with an optional landmark, note, and optional one-time location reading. Location refusal never blocks submission.
4. After submission, the bystander may separately opt in to temporary live location sharing (up to 30 minutes, paused when the tab is hidden, stoppable anytime), check request status, or cancel a mistaken request before the server deadline.

The website is strictly public and bystander-facing. Recipient enrollment, profile management, and staff/guardian accounts live in `QRAlalay-Mobile/`.

## Local development

```sh
cd QRAlalay-Web
npm install
cp .env.example .env.local   # Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (Project B)
npm run dev
```

Never put a Supabase service-role key in a `VITE_*` variable; Vite embeds `VITE_*` values in client bundles and the production build refuses non-publishable keys or non-HTTPS Supabase origins.

### Commands

- `npm run dev` — start the Vite development server.
- `npm run build` — build the production bundle in `dist/` (requires `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`).
- `npm test` — run the 50 Node unit/contract tests (`tests/*.test.cjs`, no network required).
- `npm run test:e2e` — run the Playwright browser integration test (`tests/e2e/public-location-flow.spec.js`) against a local Supabase stack.

## Deployment (Vercel)

This app lives in the `QRAlalay-Web/` subdirectory of the `QRAlalayhelp` monorepo (`.vercelignore` at the repository root excludes mobile, backend, docs, and CI files).

- **Framework preset:** Vite (`vercel.json`)
- **Build command:** `npm run build` · **Output directory:** `dist` · **Node.js:** 24 (`engines` in `package.json`)
- **Required environment variables:** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
- **Supabase Edge Function secrets:** `PUBLIC_WEB_ORIGINS` and `PUBLIC_SITE_ORIGIN` must include `https://www.qralalay.app`.

Direct scan links (`/scan/<token>`) are routed to `index.html` by `vercel.json`, which also applies strict security headers (see [SECURITY.md](SECURITY.md)).

## Folder guide

- `index.html` — HTML entry point with metadata, favicons, and `noindex`.
- `public/branding/` — Web icons, social preview image, and `qralalay-logo.png` (also hotlinked by Supabase Auth email templates).
- `public/robots.txt` — Disallows search-engine indexing of scan pages.
- `src/main.jsx`, `src/App.jsx` — React entry, bundled Poppins fonts, and URL routing (`/`, `/scan/<token>`, `/privacy`, `/terms`, `/about`).
- `src/pages/` — `HomePage.jsx`, `ScanPage.jsx`, and `InfoPage.jsx`.
- `src/components/` — `PageLayout.jsx`, `LocationPanel.jsx`, `Dialog.jsx`, `CallActions.jsx`, `Notice.jsx`, `Icon.jsx`, `BrandDots.jsx`, `CommunityIllustration.jsx`.
- `src/services/` — `api.js` (public Edge Functions & capability storage), `geolocation.js`, `liveLocation.js`, `requestErrors.js`.
- `src/i18n.jsx`, `src/content/legal.js` — English and Filipino UI strings and legal pages.
- `src/styles/tokens.css`, `src/index.css` — Digital Bayanihan tokens and accessible styles.
- `vite.config.js`, `vercel.json`, `playwright.config.js` — Build CSP checks, Vercel headers/rewrites, and E2E test configuration.
- `tests/` — Unit tests (`*.test.cjs`) and Playwright E2E spec (`tests/e2e/`).
