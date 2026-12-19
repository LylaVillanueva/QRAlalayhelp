# Thesis Evidence Index

Use this index to cite the as-built artifact and separate source evidence from deployment, recovery, and physical acceptance.

## Source baseline

- Repository: `LylaVillanueva/QRAlalayhelp`
- Branch: `release-candidate/20261203`
- Invitation/account-management baseline: `b404575cb2cc33f9fac58907f8ff962076b8b70c`; Android release source: `b18c2380a312b5826ce41e2f024fe16d54fdc147`; invitation/APK-link integration: `3a38c16`
- CI evidence commit: `be3b49f`; draft PR #1 remains open, draft, and unmerged
- Release status: Android APK 1.0.1 built; physical-device acceptance remains pending
- Backend migrations: `QRAlalay-Backend/supabase/migrations/`
- Isolated DB tests: `QRAlalay-Backend/supabase/tests/database/`
- Edge Function tests: `QRAlalay-Backend/supabase/functions/`
- Mobile app/tests: `QRAlalay-Mobile/`
- Website/tests: `QRAlalay-Web/`

## Deployed evidence

- Project B ref: `jmzpqfgbjigbxkuofaae`; 41 migrations applied through `20261207170000_invitation_context_and_role_resend.sql`, read-only verified after deployment on 2026-12-07; local and remote histories match.
- As of 2026-12-09, `invite-account` version 7 and `resend-guardian-invitation` version 5 are active with JWT verification enabled. Their metadata and confirmation paths use the current APK URL. No invitations were sent.
- The designated official profile/Auth account remained active and confirmed; photo object metadata and 3 active barangay contact records were present. This was a read-only check.
- Latest Vercel deployment: `dpl_Gmw4yLzcvbZ7oLPAh6w1SSotW2Ub`, READY on 2026-12-09, alias `www.qralalay.app`; `/auth/confirm` returned HTTP 200 and its served bundle contains Project B and the current APK URL.
- Fresh protected database archive and separate private Storage object copy were created before invitation deployment. The 40-migration archive restored into an isolated Supabase-compatible PostgreSQL 17 stack with `pg_cron`; schemas, data, functions, constraints, 20 RLS policies, and 11 validated Auth references were checked. Three Storage objects were read back with matching SHA-256 hashes. Cron execution was disabled and Edge Functions/mail services were excluded.
- Restore caveat: `pg_restore --no-owner` was required for the native event-trigger guard, and the archive TOC contains no explicit ACL entries. Storage API grants were added only in the isolated environment without changing RLS policies; exact production object ownership/ACL restoration remains unverified.

## Automated evidence

- GitHub Actions run [#142](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833992075) on release-candidate commit `be3b49f`: 41 isolated migrations; 774 pgTAP assertions across 23 suites; 43 Edge Function tests; one browser integration. All jobs passed.
- Local regression results: Mobile 234/234, Website 59/59, Edge Functions 43/43; website production build passed.
- Invitation tests use isolated synthetic profiles and mocked Auth responses; no production email was sent, and CI does not prove SMTP inbox delivery.
- No physical-device result is represented as passed.

## Android release evidence — 2026-12-09

- QRAlalay version **1.0.1**, Android `versionCode` **2**, package `app.qralalay.mobile`.
- EAS build `5113f671-c90c-4676-875a-2ca86a71c101`, source commit `b18c2380a312b5826ce41e2f024fe16d54fdc147`; the existing remote Android signing credentials were reused.
- Public APK: [Download QRAlalay 1.0.1](https://expo.dev/artifacts/eas/OG0TWzP9Qnas2NjqAlNYAWnxaMGPo0ON6IPqfzPQZHc.apk). Unauthenticated range request returned HTTP 206; full archive validation passed. Size 162,375,325 bytes; SHA-256 `8100105b342f252f1b8086808b9a4b1cda2dcb21cf2f82649e8fa8c50ae37d5e`.
- Actual bundle inspection found the Project B Supabase host and OpenFreeMap tile host. Physical installation, login, email receipt, OTP completion, push delivery, and location/map behavior on a device remain unverified.
- Focused tests after the APK link integration: 7/7 Deno invitation/resend tests, 5/5 website confirmation tests, and Vite production build passed. No production migration or data modification occurred. PR #1 remains draft and unmerged.

## Physical evidence

`PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md` remains unexecuted. Attach tester-generated, privacy-safe screenshots/log excerpts only after testing. Never include resident identities, real QR credentials, request capabilities, coordinates, email OTPs, tokens, private keys, or unrestricted database exports.

## Policy and privacy evidence

- [Location retention policy](../security/location-retention-policy.md)
- [Controlled retention approval record](../security/controlled-location-retention-approval-record.md) — incomplete; 90 days is proposed only.
- [Privacy and legal review draft](../security/filipino-privacy-legal-review-draft.md) — review draft, not legal advice or proof of compliance.

## Document control

These documents preserve earlier CI and recovery evidence and add the 2026-12-09 APK/deployment supplement. Real invitation delivery and physical acceptance remain unverified. Production cleanup has not occurred; the private record-level deletion manifest is intentionally excluded from thesis documentation.

## Current release evidence — 2026-12-17

- Release report: [Android 1.0.2, website, invitation functions, notification run and regression results](../release/release-candidate-2026-12-17.md).
- EAS build `d2557915-fa88-4d94-b5a9-93fa1fb1c4d8`, version 1.0.2 / Android `versionCode` 3, package `app.qralalay.mobile`, source commit `ad35b97565be99526477cee871043c287371dc6c`.
- Current release integration commit: `65ded3f286780bf5c4d5b942274017ca143ee073`.
- Vercel deployment `dpl_9ADrAGYhyevr11Qvy9DD8h8uY6jf` is READY; live confirmation page and its bundle returned HTTP 200 and include the current APK link and Project B host.
- Project B invitation functions: `invite-account` v9 and `resend-guardian-invitation` v7, both active with `verify_jwt=true`.
- Automated results: Mobile 258/258; Website 68/68 and production build passed; Edge Functions 49/49. Database assertions were not rerun because this release changed no database schema or migrations.
- Notification worker run [#1](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/50083031418): 50 attempts, 3 provider-accepted, 47 awaiting receipt, 74 pending after the run, no recorded provider error code. The owner reported one notification received on a device. Role-wide physical acceptance remains incomplete.
- The APK download returned HTTP 200 without an Expo session and passed ZIP integrity validation. Its SHA-256 is recorded in the release report.
- No authentication email was sent. Physical app installation and the full Official/Guardian/Responder acceptance checklist remain pending.
