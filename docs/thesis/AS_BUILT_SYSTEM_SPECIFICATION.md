# QRAlalay As-Built System Specification

**Evidence snapshot:** 7 December 2026
**Source branch / commit:** `backend/invitation-email-resend-20261207` / `b404575cb2cc33f9fac58907f8ff962076b8b70c`
**Repository:** `LylaVillanueva/QRAlalayhelp`
**Release:** No final release tag or APK is recorded; draft PR remains unmerged.
**Classification:** Undergraduate capstone system prototype

## System identity and purpose

QRAlalay is a community assistance and resident reunification capstone system prototype developed by the QRAlalay Student Research Team at the Technological University of the Philippines. Its study context is Barangay 206, Tondo, Manila, Philippines. The system uses QR cards to help bystanders submit assistance requests and coordinate authorized follow-up with officials, guardians, and responders. It is not an official emergency dispatch service and does not replace professional emergency assistance. This document makes no claim that TUP or Barangay 206 operates, owns, or endorses the system.

## As-built boundary

- **Mobile:** React Native / Expo Android application; role-scoped authenticated screens, public QR assistance flow, MapLibre map, and Supabase client.
- **Website:** React/Vite public application; public QR lookup and assistance request/status/cancellation flows.
- **Backend:** Supabase Auth, PostgreSQL, PostgREST RPCs, Row-Level Security, private Storage, Edge Functions, scheduled cleanup, and notification outbox/worker.
- **Notifications:** FCM v1 is integrated through `notification-worker`; scheduling is configured in the repository. Actual physical-device push delivery is not verified in this snapshot.
- **Maps:** MapLibre with OpenFreeMap tiles and attribution; external directions open Google Maps URLs. Google Maps SDK billing is not required by the mobile map implementation.
- **Estimated address lookup:** Photon is optional and disabled in production. The production flag is absent/default-off and the last verified Vercel build used the disabled flag. GPS submission and coordinate fallback remain independent. Real participant location data has not been sent to Photon.
- **Data boundary:** Public capabilities support a limited unauthenticated request lifecycle. Case history, resident data, coordinates, and addresses are protected by server-side role, case, and barangay checks.

## Authentication and invitation lifecycle

Public self-registration remains disabled. Authorized officials provision account profiles through scoped server operations. New accounts receive a Supabase Auth invitation; email confirmation does not by itself activate a profile. The application additionally checks that the linked profile is active and role-eligible before granting resident, guardian, responder, or official access.

The invitation correction resends an existing unconfirmed Auth account through the confirmation-resend route instead of creating a duplicate Auth user. Invitation context is limited to an authorized official in the same barangay, and resend attempts are audited and rate-limited. The migration is deployed to Project B. `invite-account` version 5 and `resend-guardian-invitation` version 3 are active with JWT verification enabled. No invitation was sent during this preparation; actual SMTP delivery remains untested because no test inbox was authorized.

## Production versus source

The Project B migration ledger was read after deployment on 2026-12-07: **41 applied migrations**, latest `20261207170000_invitation_context_and_role_resend.sql`. The remote ledger matches the local migration history; no migration remains pending. Before deployment, the dry run showed only this approved migration. The two updated invitation functions were separately listed and verified active with JWT verification enabled.

The last separately verified production website deployment was Vercel `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir`, READY with `www.qralalay.app` returning HTTP 200 on 2026-12-06. No site deployment or fresh HTTP verification occurred for this evidence snapshot. Vercel's previously inspected metadata did not expose a Git SHA.

The designated official profile and linked Auth account remain active and email-confirmed. Read-only checks found profile-photo object metadata and three active barangay contact rows. No account, profile, photograph, contact, or Auth setting was changed.

## Data inventory and cleanup status

The read-only inventory on 2026-12-07 found 7 resident records and 46 assistance cases. Two residents are explicitly labelled test-only and have 9 closed/cancelled cases in total; their two QR cards were already revoked. Five other resident records and 37 associated cases remain unclassified, including one in-progress case. The latter records are not included in the proposed deletion set. Two unconfirmed guardian accounts and active test-role accounts are linked to unclassified records and must not be removed until their disposition and the linked resident data are confirmed.

No cleanup, account deletion, photo deletion, QR mutation, or other production data modification occurred. The exact private test-only deletion manifest is presented separately to the owner for confirmation and is intentionally excluded from thesis materials.

## Backup and recovery evidence

A fresh protected Project B custom-format database dump and a separate protected copy of private Storage object bytes were created outside the repository before deployment. The checksum and 964-entry archive index validated. The pre-deployment backup restored successfully into an isolated native Supabase-compatible PostgreSQL 17 stack with `pg_cron` and required extensions. The scheduler setting `cron.launch_active_jobs=off` was verified before and after restore; the stack excluded Edge Functions and mail services, and the restored active scheduled job had no notification, email, push, or HTTP-send command. Restored schema, constraints, functions, RLS policies, Auth foreign-key references, and migration ledger were checked. All three separately backed-up Storage objects were restored and read back through the loopback Storage API with matching SHA-256 hashes.

The restore used `pg_restore --no-owner` because the native Supabase event-trigger guard rejected ownership replay. The archive TOC had no explicit ACL entries, so Storage API grants were added only to the isolated restore to exercise object recovery; RLS policies were not changed. This verifies database and Storage data recovery, but it does not prove exact production object ownership or ACL recovery. No production cleanup has occurred; the exact deletion manifest still requires owner approval.

## Location retention state

Production historical retention remains `pending_review`; the retention period and adviser/controller approval fields are unset. The proposed 90-day period is not configured. Temporary precise points remain governed by the current bounded cleanup rules. Previously erased coordinates were not reconstructed. See [Location Lifecycle and Privacy](LOCATION_LIFECYCLE_AND_PRIVACY.md).

## Verification labels

| Claim | Evidence state |
|---|---|
| 41 Project B migrations are applied through `20261207170000` | Deployed and read-only ledger verified on 2026-12-07; no pending local migration |
| Invitation migration and functions | Deployed; as of 2026-12-09, `invite-account` v7 and `resend-guardian-invitation` v5 active with `verify_jwt=true` |
| Isolated GitHub Actions run | Run #142 on release-candidate commit `be3b49f`: 41 migrations, 774 database assertions, 43 Edge Function tests, and one browser integration; all passed |
| Local Mobile, Website, and Edge suites | Mobile 234/234, Website 59/59, Edge 43/43; website production build passed |
| Production account preservation | Designated official profile/Auth confirmation/photo metadata and active contact row count checked read-only; no mutation |
| Production invitation delivery | Not tested; no authorized test inbox provided and no email sent |
| Production website | Vercel deployment `dpl_Gmw4yLzcvbZ7oLPAh6w1SSotW2Ub` READY on 2026-12-09; public confirmation route returned HTTP 200 |
| Protected database and Storage recovery | Isolated restore and three-object Storage round trip passed; exact production ownership/ACL replay remains unverified because the archive has no explicit ACL TOC entries |
| Physical-device acceptance | Not run; see the unexecuted checklist |
| Historical location retention | Disabled/pending approval; no production activation |

This is an as-built evidence snapshot, not a promise of legal compliance, service availability, or field performance. See [Technical Test Results](TECHNICAL_TEST_RESULTS.md) and [Known Limitations](KNOWN_LIMITATIONS.md).

## Android APK and invitation link update — 2026-12-09

The release APK is QRAlalay **1.0.1**, Android `versionCode` **2**, package `app.qralalay.mobile`. EAS build `5113f671-c90c-4676-875a-2ca86a71c101` used source commit `b18c2380a312b5826ce41e2f024fe16d54fdc147` and the existing remote signing credentials. Its public artifact is [available here](https://expo.dev/artifacts/eas/OG0TWzP9Qnas2NjqAlNYAWnxaMGPo0ON6IPqfzPQZHc.apk). The built bundle contains the Project B Supabase host and OpenFreeMap tile host; physical installation remains unverified.

The Project B invitation functions are `invite-account` v7 and `resend-guardian-invitation` v5, both active with `verify_jwt=true`. New invitation metadata, resend confirmation metadata, the Auth confirmation template, and the public confirmation page use the current APK URL. The Auth configuration push changed only the confirmation template content and then reported the declared Auth configuration up to date. SMTP settings, authentication redirect configuration, email subjects, and other templates were not changed. No invitation email was sent; actual delivery, email confirmation, and OTP login remain unverified.

The public website is served by Vercel deployment `dpl_Gmw4yLzcvbZ7oLPAh6w1SSotW2Ub`, status READY, aliased to `www.qralalay.app`. The public `/auth/confirm` route returned HTTP 200; the served JavaScript contains Project B and the current APK URL. Focused tests passed (website 5/5, invitation/resend 7/7; production build passed). PR #1 remains draft and unmerged; no database migration or production data change was part of this APK release.

## Current Android release — 2026-12-17

The current artifact is QRAlalay **1.0.2**, Android `versionCode` **3**, package `app.qralalay.mobile`, EAS build `d2557915-fa88-4d94-b5a9-93fa1fb1c4d8`, built from commit `ad35b97565be99526477cee871043c287371dc6c`. Its public APK link, measured size and checksum are recorded in [the 2026-12-17 release evidence](../release/release-candidate-2026-12-17.md). The site now serves the same link from Vercel deployment `dpl_9ADrAGYhyevr11Qvy9DD8h8uY6jf`; the confirmation route and bundle returned HTTP 200 and the bundle contains Project B configuration.

Project B `invite-account` v9 and `resend-guardian-invitation` v7 are active with JWT verification enabled and include the current APK link. The owner reported one push notification received on a device after the manual worker run; role-wide notification acceptance and the remaining physical-device checklist are not complete. No invitation email was sent. Historical location retention remains disabled pending documented authorization.
