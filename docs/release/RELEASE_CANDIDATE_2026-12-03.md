# QRAlalay release candidate — 2026-12-03

## Sources and targets

- Authoritative repository: `QRAlalayhelp`, branch `release-candidate/20261203`.
- Only push destination: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Backend: Supabase Project B, `jmzpqfgbjigbxkuofaae`.
- Website: existing Vercel project and `https://www.qralalay.app`.
- Mobile: Expo SDK 57, Android package `app.qralalay.mobile`, existing EAS project.
- No In-App Messaging feature. Historical precise-location retention remains disabled pending the approved retention policy.

## Verified release work

- GitHub Actions isolated database run [47159155682](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47159155682) passed all 29 migrations on a disposable local Supabase stack, all 16 database suites (461 pgTAP assertions), and all 17 Edge Function tests. No hosted Supabase credentials or production data were used.
- Mobile tests pass **117/117** and website tests pass **24/24** on the release candidate.
- Project B was last verified read-only on 2026-12-03: **27 migrations applied** through `20261203160000_public_contacts_and_profile_notifications.sql`. The local `20261203180000_require_resident_photo.sql` and `20261203190000_record_resident_photo_consent.sql` remain pending. No Project B migration or function has been deployed for this photo release.
- A protected custom-format database dump was created outside Git and sync folders, passed `pg_restore --list`, and was restored into isolated PostgreSQL 17 for a limited check; application table row counts matched the dump. This is not a full Supabase restore test: managed Vault/cron catalog compatibility was not reproduced, and required private Storage objects were not separately backed up. Production deployment remains blocked until the private Storage backup and supported recovery path are verified.
- `notification-worker` v3 is deployed with `verify_jwt=false` and secret-header authorization. The QR functions remain active with JWT verification enabled: `issue-qr-card` v3 and `export-qr-card` v1.
- The existing Project B secrets `QR_CARD_ENCRYPTION_KEY_V1` and `NOTIFICATION_WORKER_SECRET` were preserved. No values were printed or rotated.
- The source release candidate has a protected Git bundle outside Git and cloud-synchronized folders.

## Website and notification status

The website preview was verified, then promoted through the existing Vercel project. Production deployment `dpl_JCMoQ7NRFNSWTE2JBu23LKn8imca` is READY. `https://www.qralalay.app` returned HTTP 200 and its compiled bundle points to Project B; no Project A reference or server-secret markers were found. The SSO-protected preview was checked through Vercel's authenticated request path. The root `.vercelignore` excludes local environment files and unrelated Mobile/Backend trees; the sanitized deployment set contained 137 files and ignored 42, with no environment file included.

The notification workflow runs every five minutes only after it is present on the default branch and the GitHub Actions secret `NOTIFICATION_WORKER_SECRET` is configured to match the existing Project B function secret. It calls Project B only and is serialized. Location cleanup remains a separate existing database schedule. Existing EAS/Firebase FCM V1 configuration and `GOOGLE_SERVICES_JSON` are preserved; actual push delivery still needs physical Android verification.

The mobile candidate replaces the Google Maps SDK with MapLibre Native and OpenFreeMap's public Liberty style. No map API key, Google Cloud billing account, or payment card is required. OpenFreeMap/OpenMapTiles/OpenStreetMap attribution is shown. The service is free without registration or API keys and is provided as-is without an availability guarantee; map-load failure leaves coordinates, requester details, and directions available. Expo Go shows that fallback because MapLibre requires a native EAS build.

## Production data and account safeguards

- No production records or Auth accounts were deleted or created. Account onboarding and record classification remain open; preserve existing operational accounts and records until the protected onboarding and retention checks are complete.
- Some records cannot yet be confirmed as fictional, so no production data cleanup was performed. The affected private Storage objects have not been separately backed up.
- Ten QR samples found in release assets were checked against Project B QR credential hashes; none matched. No hosted QR credential was revoked.
- Barangay 206 is present. Historical precise-location retention remains disabled under the existing pending-review policy.

## Remaining owner actions

1. Back up the private photo object separately and verify a supported full recovery procedure before deploying either pending photo migration.
2. Complete protected-account onboarding through the authorized flow. Review the private record inventory and retention obligations; preserve any record whose test status or deletion eligibility is uncertain.
3. Verify the existing EAS/Firebase FCM V1 setup, `GOOGLE_SERVICES_JSON`, EAS Android signing credentials, and available build capacity in the Expo account. The local EAS CLI/account state was unavailable, so these hosted settings could not be verified.
4. Configure GitHub's `NOTIFICATION_WORKER_SECRET` from the existing Project B secret store only if it is not already configured. Keep notification delivery inactive until the secret is confirmed and the workflow is intentionally enabled.
5. Verify authentication email templates and delivery, protected QR encryption-key recovery, the actual Barangay 206 contact number, and push delivery on an authorized Android device.

The next internal APK command, after EAS credentials and environment are confirmed, is `cd QRAlalay-Mobile && eas build --platform android --profile preview`. No Expo server was started and no APK build was initiated. Keep PR #1 in draft; do not merge until physical acceptance and the remaining release gates are satisfied.
