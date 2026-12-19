# QRAlalay Android release and notification verification — 2026-12-17

## Release artifacts

- Release branch: `release-candidate/20261203`.
- APK source commit: `ad35b97565be99526477cee871043c287371dc6c`.
- APK: QRAlalay **1.0.2**, Android `versionCode` **3**, package `app.qralalay.mobile`.
- EAS build: `d2557915-fa88-4d94-b5a9-93fa1fb1c4d8`, status **FINISHED**. Existing remote Android signing credentials and the `release-apk` profile were used.
- Public APK: [Download QRAlalay 1.0.2](https://expo.dev/artifacts/eas/1IVT0kVjPLB6kZnHBFYld3zq7YqAcZIVdXvecXqNBbs.apk). An unauthenticated request returned HTTP 200. The downloaded archive passed `unzip -tq`.
- Size: **86,221,452 bytes** (82.23 MiB); SHA-256: `08a0fb557a3d82486636f950920d7b0a9615396fe24c9351f8973a52f9faa489`.
- Compared with APK 1.0.1 (162,375,325 bytes), the artifact is 76,153,873 bytes (72.63 MiB, 46.9%) smaller.
- EAS reported the free plan, no build overage, and zero estimated overage charges.

## Website and invitation integration

- Source commit `65ded3f286780bf5c4d5b942274017ca143ee073` centralizes the 1.0.2 download URL in the public site and invitation/resend metadata.
- Vercel production deployment `dpl_9ADrAGYhyevr11Qvy9DD8h8uY6jf` is **READY** and aliased to `https://www.qralalay.app`.
- Live verification on 2026-12-17: `/auth/confirm` returned HTTP 200; its JavaScript bundle returned HTTP 200 and contains both the current public APK URL and Project B configuration.
- Project B (`jmzpqfgbjigbxkuofaae`) functions deployed: `invite-account` **v9**, `resend-guardian-invitation` **v7**. Both are active with `verify_jwt=true`. No migrations, Auth settings, SMTP settings, or email templates were changed in this release. No invitation emails were sent.

## Automated and hosted verification

- Mobile regression suite: **258 passed**.
- Website regression suite: **68 passed**; Vite production build passed.
- Edge Function suite: **49 passed**.
- APK public download and ZIP integrity checks passed. This release changed no database migration or schema, so the database assertion suites were not rerun for this artifact-only update.
- GitHub Actions manual notification run [#1](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/50083031418) completed against Project B: 50 push attempts, 3 provider-accepted tickets, and 47 awaiting receipt at the check. The post-run read-only query found 74 pending outbox rows and no recorded `last_error_code` values. No second batch was run.
- On 2026-12-17, the owner reported receiving a notification on a device. This confirms one observed delivery only; it does not establish delivery across all account roles or complete physical acceptance.

## Remaining acceptance work

- Install the APK on physical Android devices and complete the role-specific acceptance checklist for Official, Guardian, and Responder accounts.
- Verify authentication email receipt, confirmation, and OTP login with an authorized test inbox; none was sent during this release.
- Confirm push receipt for the remaining intended test roles and devices. Provider acceptance is not the same as device receipt.
- Continue to keep historical precise-location retention disabled until the documented authorization is complete.
- PR #1 remains draft and unmerged. No Project A change, account change, cleanup, or final distribution APK rebuild beyond this approved build occurred.
