# Android push setup for QRAlalay

**Status (2026-12-03):** The application registers Expo push tokens for signed-in accounts and the Supabase worker handles queued sends, retry state, receipts, and invalid-device cleanup. The worker and its five-minute GitHub Actions schedule are prepared on the release-candidate branch. The schedule becomes active only after it is merged into `main` and the repository secret below is configured. Firebase/FCM credentials and a native-device delivery test are still outstanding; remote push is not yet verified.

The existing EAS project is `c099fba9-d92a-4fe4-9611-dcd85ea7cb72`, and the Android package is `app.qralalay.mobile`. `QRAlalay-Mobile/app.config.js` continues to read the existing `GOOGLE_SERVICES_JSON` file variable for Firebase. The `preview` profile creates an internal APK suitable for push testing. Native maps use MapLibre with OpenFreeMap tiles; no Google Maps SDK, billing account, payment card, or `GOOGLE_MAPS_ANDROID_API_KEY` is required. The production APK/AAB is not part of this setup.

## Owner setup checklist

1. In Firebase Console, check for an existing QRAlalay Firebase project before creating one. Confirm its Android app uses package `app.qralalay.mobile`; do not create a duplicate project.
2. Download that app's `google-services.json`. In EAS, create a secret file environment variable named `GOOGLE_SERVICES_JSON` for the `preview` environment. Never commit or email the file.
3. In Firebase Project Settings → Service Accounts, create an FCM V1 service-account key. Upload it through `eas credentials` for the existing Android app and the preview profile. Keep the downloaded JSON outside Git and delete the local copy after EAS confirms it was saved.
4. Keep the existing `GOOGLE_SERVICES_JSON`, FCM V1 credential, EAS project, and Android signing credentials unchanged. Do not create replacement Firebase projects or keys. The map renderer does not use these credentials.
5. After the release candidate is accepted and merged to `main`, add the existing Project B Edge Function secret as the GitHub Actions repository secret `NOTIFICATION_WORKER_SECRET`. Copy it securely from the Supabase secret store; do not rotate it, paste it into chat, or put it in a file. The scheduled workflow does not need `EXPO_ACCESS_TOKEN` unless Expo's enhanced push security is enabled.
6. Build only the internal preview APK after the mobile release candidate is accepted. Install it on an authorized test device, sign in, grant notification permission, then test the OpenFreeMap tiles, fallback, marker selection, directions, and foreground/background/app-terminated push delivery. Check Expo tickets/receipts and the QRAlalay inbox; a successful provider receipt is not proof that a person saw a notification.

The scheduled workflow runs every five minutes on standard GitHub-hosted Ubuntu runners. Because this repository is public, those standard runners are free. GitHub may delay or drop scheduled runs during load, and it automatically disables schedules after 60 days without repository activity, so push is supplementary and is not an emergency-delivery guarantee. The separate Project B `pg_cron` job continues to handle location expiry; the notification worker no longer performs location cleanup.

## Do not commit or expose

- `google-services.json` or an FCM V1 service-account JSON file.
- EAS signing material, Supabase service-role credentials, or `NOTIFICATION_WORKER_SECRET`.
- Private resident, case, location, QR, or request-capability data from a physical test.

Official references: [Expo Android push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/), [GitHub scheduled workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows), and [GitHub Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage).
