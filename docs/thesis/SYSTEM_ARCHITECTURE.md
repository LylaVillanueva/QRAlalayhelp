# System Architecture

## Deployment view

```mermaid
flowchart LR
  Bystander["Bystander browser / phone"] -->|QR lookup, request, status, cancel| Web["Vercel website<br/>React + Vite"]
  Official["Official / guardian / responder"] --> Mobile["Expo React Native app"]
  Web -->|HTTPS REST / RPC| SB["Supabase Project B"]
  Mobile -->|HTTPS REST / RPC| SB
  SB --> Auth["Supabase Auth<br/>OTP / invitation"]
  SB --> PG["PostgreSQL<br/>RLS + RPC + audit"]
  SB --> Storage["Supabase Storage<br/>private resident photos"]
  SB --> EF["Supabase Edge Functions"]
  PG --> Cron["pg_cron cleanup"]
  PG --> Outbox["Notification outbox"]
  Outbox --> Worker["notification-worker"]
  Worker --> FCM["Firebase Cloud Messaging"]
  Mobile -->|Map tiles, no identity/request token| Tiles["OpenFreeMap"]
  Mobile -->|External directions URL| Maps["Google Maps app/site"]
  Web -->|External directions URL| Maps
  Web -->|Separate consent; rounded point only; disabled in production| Photon["Photon public demo geocoder"]
  Mobile -.->|No direct geocoding call| Photon
```

## Components and contracts

- The Vercel SPA provides public assistance pages and authenticated website workflows. Production deployment `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` is READY; `www.qralalay.app` returned HTTP 200. Its served JS contains the Project B reference, not Project A, plus the disabled-lookup copy and resolver contract from deployed source `e42011c`; it does not include the current feature-branch location UI changes.
- The Expo application uses Supabase Auth and the public Supabase API. No Express, localhost, Docker, or desktop service is part of the intended hosted request path. The standalone APK is not yet built.
- PostgreSQL schema `qralalay` stores application data. The public Data API exposes deliberately scoped functions; server functions use explicit grants, RLS, role/case checks, and same-barangay scope.
- Public Edge Functions with `verify_jwt=false` rely on short-lived opaque capabilities, request validation, origin rules where applicable, quotas/rate limits, and service-only database RPCs. JWT-protected functions handle authenticated QR, account, and guardian operations.
- Location map tiles receive only map viewport and coordinate geometry needed to render points. Resident names, request tokens, and capability credentials are not map-provider inputs.
- Supabase Storage keeps resident photos private; access is mediated through authorized application flows and signed access as implemented.
- The notification worker processes outbox records; notification failure does not change case state.
- The notification worker is invoked by the repository’s scheduled workflow using a protected worker secret. Location expiry uses a separate single five-minute `pg_cron` job, not the notification worker.
- Reverse geocoding uses the server-side `location-share` Edge Function only. The production Photon flag is absent, so lookup defaults off; Vercel also built with its lookup flag false. The optional RPCs are service-role-only. If enabled after separate approval, Photon receives only rounded coordinates after explicit consent and capability checks; no identity or bearer credential is sent. Estimate views show OpenStreetMap and Photon attribution.

## Source versus deployed version

Current implementation under test: `backend/location-consent-retention-20261205`, commit `b279f176f795ddff58137f50a9d2f4fdf2f84387`. This branch descends from release-candidate commit `fd0d85223cf5f5f8ff19b4e6c554a0ad7b6deb2b`; the draft PR remains unmerged. Production website and mobile deployment remain separate from this source branch.

Project B has 36 applied migrations through `20261206120000`. `location-share` is active at v11 with `verify_jwt=false`, matching its capability-based endpoint. The Vercel deployment ID, production verification, and source-provenance limitation are recorded in the [As-Built System Specification](AS_BUILT_SYSTEM_SPECIFICATION.md).

## External service boundaries

Supabase, Vercel, OpenFreeMap, the Android OS, email delivery, and FCM are external dependencies. Offline assistance to the public web endpoint depends on network availability; public submission is not an official dispatch channel.
