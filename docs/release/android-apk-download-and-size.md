# Android APK size and download handling

## Build configuration

The `release-apk` EAS profile adds only the physical-device ABIs `armeabi-v7a` and `arm64-v8a` through the local Expo config plugin. This avoids bundling emulator-only x86 libraries while retaining 32-bit and 64-bit Android device support. The `preview`, `preview-test`, and AAB `production` profiles do not load this plugin. R8/resource shrinking is intentionally not enabled until a native build verifies MapLibre, Hermes, and Expo Notifications in the release variant.

Do not claim a size reduction until an EAS build finishes and the output APK size is measured. Build commands remain:

```sh
cd QRAlalay-Mobile
eas build --platform android --profile release-apk
```

## Slow or interrupted downloads

Wait until the download completes before opening the APK. If Android reports that the package is invalid, delete the incomplete download and retry on a stable connection. Do not install a partial file.

The current Expo artifact URL is an EAS artifact URL. After rebuilding, consider moving the verified APK to a permanent GitHub Release asset or equivalent hosting that supports authenticated-free HTTP Range requests. Before replacing the centralized Web and invitation URL, verify a fresh unauthenticated range request returns `206 Partial Content`, the `Content-Range` is correct, and a full download's SHA-256 matches the release checksum.

## Push delivery operations after deployment

- Confirm GitHub Actions repository secret `NOTIFICATION_WORKER_SECRET` exists; use `workflow_dispatch` to run the scheduled worker manually and inspect the sanitized result.
- Confirm Supabase Edge Function secrets `NOTIFICATION_WORKER_SECRET` and `EXPO_ACCESS_TOKEN` are available as configured. Do not print values. The worker continues to use the existing Expo access token if configured.
- Confirm the EAS production/release-apk environment has the existing `GOOGLE_SERVICES_JSON` Android service configuration and FCM v1 service-account credentials. Do not rotate or replace them during this code change.
- In Supabase Auth settings, review the Email OTP / Invite expiration period. Keep the actual value consistent with project security policy and avoid an unnecessarily short invitation window; do not change it without authorization.
- Check token registrations without returning full push tokens:

```sql
select barangay_id, user_id, is_active, updated_at,
       left(expo_token, 18) || '…' || right(expo_token, 4) as token_hint
from qralalay.device_tokens
order by updated_at desc;
```

- Inspect retry and provider failure codes:

```sql
select status, last_error_code, count(*)
from qralalay.notification_outbox
group by status, last_error_code
order by status, last_error_code;
```

These queries are read-only. Never paste complete Expo tokens, credentials, or resident data into CI output.
