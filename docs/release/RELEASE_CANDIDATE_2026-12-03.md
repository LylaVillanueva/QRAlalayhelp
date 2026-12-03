# QRAlalay release candidate — 2026-12-03 (status updated 2026-12-04)

## Sources and targets

- Authoritative repository: `QRAlalayhelp`, branch `release-candidate/20261203`.
- Only push destination: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Backend: Supabase Project B, `jmzpqfgbjigbxkuofaae`.
- Website: existing Vercel project and `https://www.qralalay.app`.
- Mobile: Expo SDK 57, Android package `app.qralalay.mobile`, existing EAS project.
- No In-App Messaging feature. Historical precise-location retention remains disabled pending the approved retention policy.

## Verified release work

- GitHub Actions isolated database run [47160244085](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47160244085) passed all 29 migrations on a disposable local Supabase stack, all 16 database suites (461 pgTAP assertions), and all 17 Edge Function tests. No hosted Supabase credentials or production data were used.
- Mobile tests pass **117/117** and website tests pass **24/24** on the release candidate.
- Project B's hosted ledger was read-only verified on 2026-12-04: **29 migrations applied** through `20261203190000_record_resident_photo_consent.sql`. Migrations `20261203180000_require_resident_photo.sql` and `20261203190000_record_resident_photo_consent.sql` were applied after a dry run listed exactly those two files. No Vault secret, custom role, seed data, or other migration was changed.
- A fresh protected custom-format database dump was created outside Git and sync folders on 2026-12-04 and passed `pg_restore --list`. An earlier PostgreSQL 17 restore check was limited: managed Vault/cron catalogs were not reproduced, so a full Supabase restore was not verified. The owner waived a separate private Storage object copy; no Storage object was changed or deleted.
- Deployed Edge Function versions are `issue-qr-card` v4 (`verify_jwt=true`), `export-qr-card` v2 (`verify_jwt=true`), `invite-account` v4 (`verify_jwt=true`), and `notification-worker` v4 (`verify_jwt=false`). The photo changes are database-only; no Edge Function redeploy was required. Existing authorization settings were preserved.
- The Project B secret names `QR_CARD_ENCRYPTION_KEY_V1` and `NOTIFICATION_WORKER_SECRET` are present. Secret values were not displayed, read back, or rotated; exact cross-system value equality was not independently verified.
- The source release candidate has a protected Git bundle outside Git and cloud-synchronized folders.

## Website and notification status

The website preview was verified, then promoted through the existing Vercel project. Production deployment `dpl_JCMoQ7NRFNSWTE2JBu23LKn8imca` is READY. `https://www.qralalay.app` returned HTTP 200 and its compiled bundle points to Project B; no Project A reference or server-secret markers were found. The SSO-protected preview was checked through Vercel's authenticated request path. The root `.vercelignore` excludes local environment files and unrelated Mobile/Backend trees; the sanitized deployment set contained 137 files and ignored 42, with no environment file included.

The notification workflow runs every five minutes only after it is present on the default branch and the GitHub Actions secret `NOTIFICATION_WORKER_SECRET` is configured to match the existing Project B function secret. It calls Project B only and is serialized. Location cleanup remains a separate existing database schedule. Existing EAS/Firebase FCM V1 configuration and `GOOGLE_SERVICES_JSON` are preserved; actual push delivery still needs physical Android verification.

The mobile candidate replaces the Google Maps SDK with MapLibre Native and OpenFreeMap's public Liberty style. No map API key, Google Cloud billing account, or payment card is required. OpenFreeMap/OpenMapTiles/OpenStreetMap attribution is shown. The service is free without registration or API keys and is provided as-is without an availability guarantee; map-load failure leaves coordinates, requester details, and directions available. Expo Go shows that fallback because MapLibre requires a native EAS build.

## Production data and account safeguards

- No production records or Auth accounts were deleted or created. The owner has confirmed the demonstration records are fictional; cleanup remains pending until the designated new accounts are usable through the normal activation flow.
- Read-only account verification found the new official profile is email-confirmed, has signed in, and is assigned to Barangay 206, but its profile is inactive. The designated responder has no Auth account, profile, or invitation record. The existing active official remains operational. No duplicate account or invitation was created.
- Ten QR samples found in release assets were checked against Project B QR credential hashes; none matched. No hosted QR credential was revoked.
- Barangay 206 is present. Historical precise-location retention remains disabled under the existing pending-review policy.

## Remaining owner actions

1. In the existing official app session, activate the already registered, confirmed official profile; then invite the designated responder through Add User. Complete email confirmation and official activation before considering either account usable. Keep the current active official in place.
2. After both accounts are usable, remove only the now-confirmed fictional demonstration records using the approved dependency-aware cleanup, while preserving required audit history and disabling unintended notification delivery.
3. Verify the existing Expo/Firebase FCM V1 assignment, Android signing credentials, and available build capacity in the Expo account. The preview environment variable name `GOOGLE_SERVICES_JSON` is present; its value was not read. Signing/FCM assignment and free build capacity were not independently verified.
4. Verify actual authentication email and push delivery on authorized devices, protected QR encryption-key recovery, and the Barangay 206 contact number.

EAS CLI authentication and the existing Expo project link were verified; the preview profile is configured for an APK and MapLibre requires no Google Maps billing key. Once the remaining credential and physical acceptance gates are complete, the command is `cd QRAlalay-Mobile && eas build --platform android --profile preview`. No Expo server was started and no APK build was initiated. Keep PR #1 in draft; do not merge until physical acceptance and the remaining release gates are satisfied.
