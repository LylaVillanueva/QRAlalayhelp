# QRAlalay release candidate — final integration status (2026-12-05)

## Scope and targets

- Authoritative repository: `QRAlalayhelp`; current location correction branch `backend/location-consent-retention-20261205` (not merged to `main`).
- Only Git push destination: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Backend: Supabase Project B, `jmzpqfgbjigbxkuofaae`.
- Website: existing Vercel project, [www.qralalay.app](https://www.qralalay.app).
- Mobile: Expo SDK 57, Android package `app.qralalay.mobile`, existing EAS project.
- Keep PR #1 in draft and unmerged. No Project A changes, production data cleanup, Expo server, or APK build.

## Location lifecycle integration

The current location correction adds backend commits through `b9993ab`. Project B now has all 35 migrations applied, including `20261205160000_location_consent_and_readable_addresses.sql` and `20261205170000_case_location_history_status.sql`.

- Initial GPS capture is one-shot. Request submission does not start live tracking; Start and Resume require explicit user consent. Foreground transitions do not restart tracking.
- Initial and live locations are scoped to each request session. The server rejects duplicate, throttled, over-limit, and out-of-order updates with machine-readable results. Public status returns no precise coordinates.
- Capability status includes current sharing state, expiry, termination time, and termination reason. Location coordinates and request credentials are not returned in the public status response.
- Authorized history uses `public.list_case_location_history`; direct table reads remain revoked and case access is scoped to same-barangay officials, assigned responders, and verified linked guardians.
- The mobile history-load error originally matched a production mismatch: the client called `list_case_location_history_with_addresses(uuid)` before it existed on Project B. That RPC and the coordinate-free `list_case_location_history_status(uuid)` are now deployed and visible through PostgREST. Anonymous calls are denied; authenticated history reads still need a physical-device acceptance check.
- Production historical collection remains disabled (`pending_review`). No historic coordinates were backfilled or reconstructed. The existing single five-minute cleanup schedule remains enabled.
- MapLibre/OpenFreeMap remains the mobile map implementation. No Google Maps billing key is required. Attribution and external Google Maps directions are preserved.

## Verification

- GitHub Actions run [47529574261](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47529574261): **35 isolated migrations**, **19 database suites and 657/657 pgTAP assertions**, **31 Edge Function tests**, and **1 browser integration test** passed against the isolated Supabase stack.
- Latest local mobile suite: **192/192 passed**. Website suite: **52/52 passed**; production build passed. Expo Doctor: **21/21 checks passed**.
- The browser flow verified request submission, explicit live consent, refresh without automatic watcher restart, and manual stop. Database/Edge tests cover session termination, consent-gated history, update ordering/idempotency, rate limits, and authorization boundaries.
- Production migration ledger was verified at **35 applied migrations**. Both location-history RPCs are present; `authenticated` can execute them, while `anon` cannot. The status RPC also denies `service_role` execution. Project B functions `submit-assistance-request` v5 and `location-share` v10 remain active with `verify_jwt=false`; capability, origin, and rate-limit checks remain in their handlers. Direct history/consent table reads remain revoked.
- Production website deployment `dpl_Ft9zYunVqD91z11rbggbi7BA5S7B` is READY. `www.qralalay.app` returns HTTP 200 and serves the bundle configured for Project B; no Project A reference was present in that bundle.

## Backup and recovery

A fresh protected custom-format Project B dump for the status migration and source Git bundle are stored outside Git and cloud-synchronized folders. The dump is 962,425 bytes with mode 600 in a mode-700 directory; its SHA-256 sidecar matches and `pg_restore --list` validated 945 archive entries. This is archive validation only; a full Supabase restore rehearsal was not performed. The source bundle is refreshed after the final documentation commit and passes `git bundle verify`.

## Remaining acceptance gates

- Complete physical-device acceptance, including actual push-notification and authentication-email delivery.
- Confirm protected QR encryption-key recovery and the Barangay 206 contact number.
- Verify EAS signing credentials and FCM assignment in the account before the APK build.
- Keep expanded historical-location retention disabled until adviser and responsible-controller approval is documented.
- Production physical-device acceptance of a new consented location request remains open. The current Project B policy is `pending_review` with no duration or approval timestamps, so stopped/closed temporary points are removed and no historical retention can be tested in production yet.
- An authenticated production history read for a designated fictional request remains unverified. Production policy status is `pending_review`, `retention_days=NULL`; do not enable the proposed 90-day period until the adviser/controller approval record is completed.

The existing Firebase/Expo project configuration, signing keystore, SMTP setup, QR key, notification configuration, accounts, and production records were not changed during this location release. No APK build was started. When authorized, the preview APK command is `cd QRAlalay-Mobile && eas build --platform android --profile preview`.
