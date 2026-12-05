# QRAlalay

**“Teknolohiya na may malasakit.”**

QRAlalay is a community assistance and recipient reunification prototype developed by the QRAlalay Student Research Team as an Undergraduate Capstone Project at the Technological University of the Philippines (TUP). Its study location is **Barangay 206, Tondo, Manila, Philippines**.

> **Capstone System Prototype Notice:** The institution and study location describe the academic context; this project does not claim that TUP or Barangay 206 officially operates, endorses, or owns QRAlalay. The designated personal information controller remains subject to confirmation with the capstone adviser. QRAlalay is **not** an official emergency dispatch service or a substitute for professional emergency assistance (call 911 in an immediate emergency).

- **Public website:** [www.qralalay.app](https://www.qralalay.app)
- **Support & privacy contact:** [qralalayhelp@gmail.com](mailto:qralalayhelp@gmail.com)

---

## 1. Purpose and Target Users

QRAlalay helps communities coordinate safe assistance and reunification for vulnerable residents—such as senior citizens and persons with disabilities (PWDs)—using scannable QR assistance cards without exposing private personal information publicly.

- **Bystanders (Public / Unauthenticated):** Scan a Recipient's QR card via phone camera and browser to submit an assistance request, share optional landmarks/notes, optionally share a one-time GPS fix or consent-gated temporary live location, call verified Barangay contacts or 911, and check or withdraw their own request during the cancellation window.
- **Barangay Officials (including Barangay Captain / Secretary / Kagawad):** Enroll and manage Recipients (including private profile photos and consent attestations), issue/re-export/revoke QR cards, invite and manage accounts, approve guardian links, assign or reassign Barangay Responders, review assistance cases and closures, configure verified Barangay contacts, and review/export the Activity Log (CSV/PDF).
- **Barangay Responders:** Accept or decline assigned assistance cases, view authorized case details and location cards (with MapLibre/OpenFreeMap maps and external Google Maps directions), record safety observations, and submit incident reports.
- **Guardians:** Receive alerts for verified linked Recipients, view authorized case details and live/last-known locations, record safety observations, update their linked Recipient's photo, and access emergency calling shortcuts.

---

## 2. Main Features

- **Passwordless Authentication & Role Isolation:** Email OTP sign-in via Supabase Auth, strict barangay scoping, and role-based access control enforced by PostgreSQL `SECURITY DEFINER` RPCs and Row Level Security.
- **Recipient Management & Private Photos:** Recipient registration with required private photo upload (`profile-photos` private bucket, signed time-limited URLs, operator consent attestation) and printable CR80 wallet-size QR cards.
- **Privacy-Preserving Public QR Flow:** High-entropy QR tokens reveal only approved minimal public info (valid card status, barangay name, confirmed barangay phone contacts, and optional approved display name/instructions)—never addresses, phone numbers, medical notes, or photos.
- **Consent-Gated Location Lifecycle:**
  - Location is **never required** to submit an assistance request.
  - Initial GPS capture is strictly one-shot and does not start live tracking.
  - Live location sharing requires separate explicit consent (`Start` / `Resume`), updates at most every 15 seconds while active, pauses automatically when backgrounded/hidden, and expires automatically after 30 minutes (cleaned up by a single 5-minute database schedule).
  - Historical location retention remains **disabled** (`pending_review`) pending documented adviser and personal-information-controller approval.
- **Case Coordination & Activity Log:** Multi-requester aggregation, responder assignment/acceptance, dual safety observations, official case review/closure, paginated Activity Log with CSV/PDF export, push notifications (FCM via Expo + scheduled worker), and full **English and Filipino** localization.

---

## 3. System Architecture & Technology Stack

```text
Bystander Phone Browser ──► QRAlalay-Web (React + Vite on Vercel)
                                   │
                                   ▼  Public Edge Functions (capability/origin/IP-quota protected)
Staff / Guardian Mobile ──► QRAlalay-Mobile (React Native + Expo SDK 57)
                                   │
                                   ▼  Supabase Auth + Authenticated RPCs + Private Storage + Realtime
                            QRAlalay-Backend (Supabase Project B: PostgreSQL + Edge Functions)
                                   │
                                   └──► Notification Worker (GitHub Actions cron → FCM / Expo Push)
```

| Layer | Technology |
|---|---|
| **Mobile App** | React Native, Expo SDK 57, React Navigation, MapLibre Native + OpenFreeMap, Expo Print / Sharing / Camera / Location / Notifications, EAS Build |
| **Public Website** | React 19, Vite 8, Playwright (E2E), Vercel static hosting with strict CSP and security headers |
| **Backend** | Supabase (PostgreSQL 17, Auth, Storage, Realtime, pgTAP), Deno Edge Functions |
| **Notifications & CI** | Firebase Cloud Messaging (Android), GitHub Actions (`database-tests.yml`, `notification-worker.yml`) |

---

## 4. Repository Structure

```text
QRAlalayhelp/
├── .github/workflows/           # CI (isolated Supabase/Deno/Playwright tests) & push worker cron
├── QRAlalay-Mobile/             # Expo Android/iOS app (Official, Guardian, Responder, Public scan)
│   ├── assets/                  # App icons, brand heart, default avatar
│   ├── components/              # Shared UI, case cards, dialogs, modals, role tab bars
│   ├── constants/               # Digital Bayanihan theme tokens, EN/FIL translations, legal copy
│   ├── contexts/                # Live app data & accessibility settings providers
│   ├── hooks/                   # Session, resident profile, notification preferences
│   ├── navigation/              # Stack navigator and role screen registry
│   ├── screens/                 # auth/, official/, guardian/, responder/, shared/
│   ├── services/                # Supabase API adapter, live location, push, storage, exports
│   ├── utils/                   # Models, labels, timeline, audit export, QR HTML, map/history helpers
│   └── tests/                   # Node unit test suites (171 tests)
├── QRAlalay-Web/                # Public bystander website (https://www.qralalay.app)
│   ├── public/branding/         # Web icons, social image, and email-template logo
│   ├── src/                     # Components, pages, services, i18n, styles, legal content
│   └── tests/                   # Node unit tests (50 tests) + Playwright E2E suite
├── QRAlalay-Backend/            # Supabase migrations, Edge Functions, tests, email templates
│   ├── supabase/                # Active migrations (32), functions (11), pgTAP (18), templates (6)
│   ├── docs/                    # Backend architecture, API contracts, ERD, security, deployment
│   └── src/, scripts/, tests/   # Legacy Express backend retained only for documented rollback policy
└── docs/                        # Organized project documentation
    ├── architecture/            # System architecture, ADRs, location contracts, UI spec
    ├── deployment/              # Deployment/maintenance plan, Android FCM setup, rollback plan
    ├── design/email-templates/  # CI-verified invite and sign-in-code HTML email templates
    ├── development/             # Charter, SRS, RTM, dev plan, open decisions
    ├── release/                 # Release candidate integration & verification status
    ├── security/                # Access matrix, threat model, risk assessment, retention policy
    ├── testing/                 # Test evaluation plan & live workflow test guide
    └── archive/                 # Historical handoffs, audits, migration records, design snapshots
```

*(The independent Digital Bayanihan design prototype is maintained outside this repository.)*

---

## 5. Local Development & Environment Setup

### Prerequisites
- **Node.js 24+** and **npm**
- **Supabase CLI 3.4.0** and **Deno 2.x** (optional locally; required only for running local Supabase stack / Edge Function tests)
- **EAS CLI** (required only for Android preview/production APK builds)

### Environment Configuration
Never commit real `.env` files, service-role keys, resident records, database dumps, or signing keystores. Copy the `.env.example` template inside each app folder:

- **Mobile (`QRAlalay-Mobile/.env`):**
  - `EXPO_PUBLIC_BACKEND_MODE=supabase`
  - `EXPO_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co`
  - `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>`
- **Website (`QRAlalay-Web/.env.local`):**
  - `VITE_SUPABASE_URL=https://<project-ref>.supabase.co`
  - `VITE_SUPABASE_PUBLISHABLE_KEY=<publishable-key>`
- **Backend (`QRAlalay-Backend/.env`):** Local-only template in `.env.example` (hosted Supabase secrets are configured exclusively in Supabase Project B).

### Running Locally
```sh
# Mobile app
cd QRAlalay-Mobile
npm install
npm start

# Public website
cd QRAlalay-Web
npm install
npm run dev
```

---

## 6. Testing & Verification

```sh
# Mobile unit tests (no network required)
npm --prefix QRAlalay-Mobile test

# Website unit tests (no network required)
npm --prefix QRAlalay-Web test

# Website production build check (requires VITE_SUPABASE_* env vars)
npm --prefix QRAlalay-Web run build

# Expo configuration health check
cd QRAlalay-Mobile && npx expo-doctor
```

### Automated CI Verification (`.github/workflows/database-tests.yml`)
On pushes and pull requests, GitHub Actions boots an isolated local Supabase stack (using synthetic fixtures only, with zero hosted credentials) and verifies:
1. Email template parity between `QRAlalay-Backend/supabase/templates/` and `docs/design/email-templates/`.
2. Replay of all **32** SQL migrations.
3. All **18** pgTAP database security and workflow suites (**574 assertions**).
4. Deno Edge Function unit tests (**29 tests** across `_shared/` and function handlers).
5. Playwright real-browser public location-sharing E2E test against the local stack.

---

## 7. Deployment & Android APK Build Overview

- **Backend (Supabase Project B — `jmzpqfgbjigbxkuofaae`):** Managed via forward-only migrations in `QRAlalay-Backend/supabase/migrations/` and Edge Functions in `QRAlalay-Backend/supabase/functions/`. See [QRAlalay-Backend/docs/deployment.md](QRAlalay-Backend/docs/deployment.md) and [docs/deployment/deployment-maintenance-plan.md](docs/deployment/deployment-maintenance-plan.md).
- **Public Website (Vercel — `www.qralalay.app`):** Deployed from `QRAlalay-Web/` with `vercel.json` SPA routing and security headers. `.vercelignore` excludes mobile, backend, docs, and CI files.
- **Push Notification Worker:** Runs every 5 minutes via `.github/workflows/notification-worker.yml` against Project B using the `NOTIFICATION_WORKER_SECRET` repository secret.
- **Android APK Build (EAS):** Configure Android FCM credentials per [docs/deployment/android-push-fcm-setup.md](docs/deployment/android-push-fcm-setup.md), then run (when authorized):
  ```sh
  cd QRAlalay-Mobile
  eas build --platform android --profile preview
  ```

---

## 8. Security & Privacy Considerations

- **No Direct Client Table Access:** Clients interact strictly through `SECURITY DEFINER` RPCs (with empty `search_path`) and validated Edge Functions.
- **High-Entropy Capability Tokens:** Public QR scans, request status/cancellation, and temporary location sharing use separate cryptographic bearer capabilities stored as SHA-256 hashes server-side.
- **Strict Website Hardening:** Enforces HTTPS-only Supabase origins at build time, strict Content-Security-Policy, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `noindex`, and self-hosted fonts.
- **Location Privacy Safeguards:** 30-minute session cap, automatic 5-minute purge schedule, explicit consent separation, and historical location retention disabled pending formal approval. See [docs/security/location-retention-policy.md](docs/security/location-retention-policy.md).

---

## 9. Documentation Directory Guide

| Folder / File | Contents |
|---|---|
| [docs/release/release-candidate-2026-12-05.md](docs/release/release-candidate-2026-12-05.md) | Current release-candidate integration status, verification evidence, and acceptance gates |
| [docs/architecture/](docs/architecture/) | System architecture, ADRs, temporary & historical location API contracts, UI specification |
| [docs/development/](docs/development/) | Project charter, SRS, requirements traceability matrix, development plan, open decisions |
| [docs/deployment/](docs/deployment/) | Deployment & maintenance plan, Android FCM setup, rollback plan |
| [docs/security/](docs/security/) | Access control matrix, threat model, privacy/security risk assessment, location retention policy, Filipino legal review draft |
| [docs/testing/](docs/testing/) | Test evaluation plan and live workflow test guide |
| [QRAlalay-Backend/docs/](QRAlalay-Backend/docs/) | Active Supabase backend API contracts, ERD, architecture, security, and deployment runbook |
| [docs/archive/](docs/archive/) | Preserved historical handoffs, baseline audits, migration catalog evidence, and design snapshots |

---

## 10. Current Project Limitations & Open Acceptance Gates

- **Capstone Prototype Scope:** Not an official emergency dispatch system; personal information controller and formal data retention periods remain subject to capstone adviser and stakeholder confirmation.
- **Pending Acceptance Gates:** Physical-device acceptance testing (including live push notification and auth email delivery), QR encryption-key recovery verification, official Barangay 206 contact confirmation, and EAS signing/FCM credential verification before release APK distribution.
- **Historical Location Retention:** Intentionally disabled in production (`pending_review`) until documented approval is recorded.
- **Legacy Rollback Code:** The retired Express/Node source under `QRAlalay-Backend/{src,scripts,tests}` and the mobile legacy fallback branch in `QRAlalay-Mobile/services/api.js` remain preserved per the documented rollback policy until full live acceptance sign-off.
