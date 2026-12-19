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

- The Vercel SPA provides public assistance pages and authenticated website workflows. The last separately verified production deployment was `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` on 2026-12-06; `www.qralalay.app` returned HTTP 200. It used Project B, not Project A. The deployment was not rechecked in this snapshot and does not establish that the current source branch is deployed.
- The Expo application uses Supabase Auth and the public Supabase API. No Express, localhost, Docker, or desktop service is part of the intended hosted request path. The standalone APK is not yet built.
- PostgreSQL schema `qralalay` stores application data. The public Data API exposes deliberately scoped functions; server functions use explicit grants, RLS, role/case checks, and same-barangay scope.
- Public Edge Functions with `verify_jwt=false` rely on short-lived opaque capabilities, request validation, origin rules where applicable, quotas/rate limits, and service-only database RPCs. JWT-protected functions handle authenticated QR, account, and guardian operations.
- Account invitations use authenticated official-only Edge Function requests. A new account uses Supabase Auth invitation; an existing unconfirmed account is resent through Auth's signup-confirmation resend endpoint, preserving the existing Auth user. Email confirmation and profile activation eligibility remain separate requirements. Auth responses are not treated as proof of delivery.
- The invitation context/resend implementation is in source commit `b404575`; migration `20261207170000_invitation_context_and_role_resend.sql` is applied. Project B `invite-account` v5 and `resend-guardian-invitation` v3 are active with JWT verification enabled. CI uses synthetic/mocked Auth responses. No real invitation or email delivery was tested.
- Location map tiles receive only map viewport and coordinate geometry needed to render points. Resident names, request tokens, and capability credentials are not map-provider inputs.
- Supabase Storage keeps resident photos private; access is mediated through authorized application flows and signed access as implemented.
- The notification worker processes outbox records; notification failure does not change case state.
- The notification worker is invoked by the repository’s scheduled workflow using a protected worker secret. Location expiry uses a separate single five-minute `pg_cron` job, not the notification worker.
- Reverse geocoding uses the server-side `location-share` Edge Function only. The production Photon flag is absent, so lookup defaults off; Vercel also built with its lookup flag false. The optional RPCs are service-role-only. If enabled after separate approval, Photon receives only rounded coordinates after explicit consent and capability checks; no identity or bearer credential is sent. Estimate views show OpenStreetMap and Photon attribution.

## Source versus deployed version

Current application integration: release-candidate commit `559aca7`; CI evidence commit: `be3b49f`. The invitation implementation originated at `backend/invitation-email-resend-20261207`, commit `b404575cb2cc33f9fac58907f8ff962076b8b70c`. The draft PR remains open and unmerged. Production website and mobile deployment remain separate from this source branch.

Project B has 41 applied migrations through `20261207170000_invitation_context_and_role_resend.sql`; the live ledger matches the local migration history. The invitation function versions were verified after deployment. GitHub Actions run #142 passed all 41 isolated migrations, 774 database assertions, 43 Edge Function tests, and one browser integration. The last recorded website verification and other function versions are distinguished in the [As-Built System Specification](AS_BUILT_SYSTEM_SPECIFICATION.md).

## External service boundaries

Supabase, Vercel, OpenFreeMap, the Android OS, email delivery, and FCM are external dependencies. Offline assistance to the public web endpoint depends on network availability; public submission is not an official dispatch channel.
