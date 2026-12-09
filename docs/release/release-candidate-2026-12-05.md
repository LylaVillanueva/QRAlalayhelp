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

## Release update — 2026-12-09

This dated supplement supersedes the APK, invitation-link, and latest-website status above.

- Release APK: **QRAlalay 1.0.1**, Android `versionCode` **2**, package `app.qralalay.mobile`; EAS build `5113f671-c90c-4676-875a-2ca86a71c101`, status **FINISHED**. The build used source commit `b18c2380a312b5826ce41e2f024fe16d54fdc147` and the existing EAS Android signing credentials. No credentials were generated or rotated.
- Public APK: [Download QRAlalay 1.0.1](https://expo.dev/artifacts/eas/OG0TWzP9Qnas2NjqAlNYAWnxaMGPo0ON6IPqfzPQZHc.apk). An unauthenticated request returned HTTP 206 with the APK ZIP signature. The downloaded 162,375,325-byte artifact passed ZIP integrity validation; SHA-256: `8100105b342f252f1b8086808b9a4b1cda2dcb21cf2f82649e8fa8c50ae37d5e`.
- The compiled APK contains the Project B Supabase host and OpenFreeMap tile host. The package identifier and EAS project are unchanged. Physical installation and acceptance are still pending.
- Invitation and resend functions now use the new public APK URL in their email metadata. `invite-account` v7 and `resend-guardian-invitation` v5 are active on Project B with `verify_jwt=true`; unauthenticated POST requests returned HTTP 401. No invitation email was sent.
- The Project B confirmation template now includes the optional APK download link while retaining its confirmation URL. The Auth config push reported only `auth.email.template.confirmation.content`; a follow-up reports Auth config up to date. SMTP, redirect URLs, subjects, secrets, and the other templates were left unchanged.
- Vercel production deployment `dpl_Gmw4yLzcvbZ7oLPAh6w1SSotW2Ub` is **READY** and aliased to [www.qralalay.app](https://www.qralalay.app). `/auth/confirm` returned HTTP 200; its served JavaScript contains both the new APK URL and Project B host. The existing Git integration and production branch were not changed.
- Tested source integration commit: `3a38c16` on `release-candidate/20261203`. APK source commit: `b18c238`. No PR merge or `main` update was performed; PR #1 remains draft. No migration or production data was changed.
- Targeted verification: website confirmation tests **5/5**, invitation email/resend tests **7/7**, and Vite production build **passed**. Email receipt, OTP sign-in, and all physical-device acceptance remain unverified.
