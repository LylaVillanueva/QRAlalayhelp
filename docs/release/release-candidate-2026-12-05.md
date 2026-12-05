# QRAlalay release candidate — final integration status (2026-12-05)

## Scope and targets

- Authoritative repository: `QRAlalayhelp`, branch `release-candidate/20261203`.
- Only Git push destination: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Backend: Supabase Project B, `jmzpqfgbjigbxkuofaae`.
- Website: existing Vercel project, [www.qralalay.app](https://www.qralalay.app).
- Mobile: Expo SDK 57, Android package `app.qralalay.mobile`, existing EAS project.
- Keep PR #1 in draft and unmerged. No Project A changes, production data cleanup, Expo server, or APK build.

## Location lifecycle integration

The five website commits and approved mobile location implementation are integrated with backend commit `6c31b75`. Project B has all 32 migrations applied, including `20261204110000_location_lifecycle_history_evidence.sql` and `20261205120000_location_lifecycle_status_ordering.sql`.

- Initial GPS capture is one-shot. Request submission does not start live tracking; Start and Resume require explicit user consent. Foreground transitions do not restart tracking.
- Initial and live locations are scoped to each request session. The server rejects duplicate, throttled, over-limit, and out-of-order updates with machine-readable results. Public status returns no precise coordinates.
- Capability status includes current sharing state, expiry, termination time, and termination reason. Location coordinates and request credentials are not returned in the public status response.
- Authorized history uses `public.list_case_location_history`; direct table reads remain revoked and case access is scoped to same-barangay officials, assigned responders, and verified linked guardians.
- Production historical collection remains disabled (`pending_review`). No historic coordinates were backfilled or reconstructed. The existing single five-minute cleanup schedule remains enabled.
- MapLibre/OpenFreeMap remains the mobile map implementation. No Google Maps billing key is required. Attribution and external Google Maps directions are preserved.

## Verification

- GitHub Actions run [47468091544](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47468091544): 32 isolated migrations; 18 database suites and **574 pgTAP assertions passed**; **29 Edge Function tests passed**; **1 real-browser integration test passed** against a local isolated Supabase stack using fictional data.
- Latest local mobile suite: **171/171 passed**. Website suite: **50/50 passed**; production build passed. Expo Doctor: **21/21 checks passed**.
- The browser flow verified request submission, explicit live consent, refresh without automatic watcher restart, and manual stop. Database/Edge tests cover session termination, consent-gated history, update ordering/idempotency, rate limits, and authorization boundaries.
- Production migration ledger was verified at **34 applied migrations**. The location-history address RPC is now present and visible through PostgREST. Project B functions `submit-assistance-request` v5 and `location-share` v10 are active with `verify_jwt=false`; capability, origin, and rate-limit checks remain in their handlers. The RPC is authenticated-only and direct history/consent table reads remain revoked.
- Production website deployment `dpl_Ft9zYunVqD91z11rbggbi7BA5S7B` is READY. `www.qralalay.app` returns HTTP 200 and serves the bundle configured for Project B; no Project A reference was present in that bundle.

## Backup and recovery

A fresh protected custom-format Project B dump and source Git bundle are stored outside Git and cloud-synchronized folders. The dump is 919,511 bytes with mode 600 in a mode-700 directory; its SHA-256 sidecar matches and `pg_restore --list` validated 901 archive entries. This is archive validation only; a full Supabase restore rehearsal was not performed. The source bundle passed `git bundle verify`.

## Remaining acceptance gates

- Complete physical-device acceptance, including actual push-notification and authentication-email delivery.
- Confirm protected QR encryption-key recovery and the Barangay 206 contact number.
- Verify EAS signing credentials and FCM assignment in the account before the APK build.
- Keep expanded historical-location retention disabled until adviser and responsible-controller approval is documented.
- Production physical-device acceptance of a new consented location request remains open. The current Project B policy is `pending_review` with no duration or approval timestamps, so stopped/closed temporary points are removed and no historical retention can be tested in production yet.

The existing Firebase/Expo project configuration, signing keystore, SMTP setup, QR key, notification configuration, accounts, and production records were not changed during this location release. No APK build was started. When authorized, the preview APK command is `cd QRAlalay-Mobile && eas build --platform android --profile preview`.
