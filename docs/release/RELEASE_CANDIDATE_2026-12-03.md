# QRAlalay release candidate — 2026-12-03

## Sources and targets

- Authoritative repository: `QRAlalayhelp`, branch `release-candidate/20261203`.
- Only push destination: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Backend: Supabase Project B, `jmzpqfgbjigbxkuofaae`.
- Website: existing Vercel project and `https://www.qralalay.app`.
- Mobile: Expo SDK 57, Android package `app.qralalay.mobile`, existing EAS project.
- No In-App Messaging feature. Historical precise-location retention remains disabled pending the approved retention policy.

## Verified release work

- GitHub Actions isolated database run [47062593344](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47062593344) passed all 15 database suites (429 pgTAP assertions) and all Edge Function tests. It applied the 27 migration files only to a disposable local Supabase stack with synthetic data.
- A fresh Project B custom-format dump was stored outside Git and cloud-synchronized folders. Its checksum and archive list validate; this was not a restore rehearsal.
- The two forward migrations `20261203140804_responder_case_report_details.sql` and `20261203160000_public_contacts_and_profile_notifications.sql` were dry-run, listed exactly, and applied with Vault updates skipped. The remote ledger now matches all 27 local migrations.
- `notification-worker` v3 is deployed with `verify_jwt=false` and secret-header authorization. The QR functions remain active with JWT verification enabled: `issue-qr-card` v3 and `export-qr-card` v1.
- The existing Project B secrets `QR_CARD_ENCRYPTION_KEY_V1` and `NOTIFICATION_WORKER_SECRET` were preserved. No values were printed or rotated.
- The source release candidate has a protected Git bundle outside Git and cloud-synchronized folders.

## Website and notification status

The website preview was verified, then promoted through the existing Vercel project. Production deployment `dpl_JCMoQ7NRFNSWTE2JBu23LKn8imca` is READY. `https://www.qralalay.app` returned HTTP 200 and its compiled bundle points to Project B; no Project A reference or server-secret markers were found. The SSO-protected preview was checked through Vercel's authenticated request path. The root `.vercelignore` excludes local environment files and unrelated Mobile/Backend trees; the sanitized deployment set contained 137 files and ignored 42, with no environment file included.

The notification workflow runs every five minutes only after it is present on the default branch and the GitHub Actions secret `NOTIFICATION_WORKER_SECRET` is configured to match the existing Project B function secret. It calls Project B only and is serialized. Location cleanup remains a separate existing database schedule. Existing EAS/Firebase FCM V1 configuration and `GOOGLE_SERVICES_JSON` are preserved; actual push delivery still needs physical Android verification.

The mobile candidate replaces the Google Maps SDK with MapLibre Native and OpenFreeMap's public Liberty style. No map API key, Google Cloud billing account, or payment card is required. OpenFreeMap/OpenMapTiles/OpenStreetMap attribution is shown. The service is free without registration or API keys and is provided as-is without an availability guarantee; map-load failure leaves coordinates, requester details, and directions available. Expo Go shows that fallback because MapLibre requires a native EAS build.

## Remaining owner actions

1. Configure the GitHub Actions repository secret `NOTIFICATION_WORKER_SECRET` from the existing Supabase secret store. Do not rotate it or paste it into chat.
2. Apply the reviewed invite and OTP email templates through Authentication → Email Templates or the partial Auth configuration Management API. Preserve SMTP, sender, redirects, confirmation, and rate limits. Provide an authorized test inbox for real delivery verification.
3. Verify existing EAS/Firebase FCM V1 and `GOOGLE_SERVICES_JSON` configuration remains intact, then test actual push delivery on an authorized device. Do not create replacement signing or Firebase credentials.
4. Confirm the existing QR encryption key has a protected recovery copy in the approved secret manager. Never generate or replace it during this release.
5. Have an authorized official configure and verify the real Barangay 206 contact number. The public contact feature must remain unconfigured until a number is approved.

Do not start Expo automatically or build the final production APK until release-candidate acceptance and physical testing are complete.
