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

The source commit includes a correction that resends an existing unconfirmed Auth account through the confirmation-resend route instead of creating a duplicate Auth user. Invitation context is limited to an authorized official in the same barangay, and resend attempts are audited and rate-limited. Supabase Auth accepting a request is not treated as proof that SMTP delivered the message. The implementation passed isolated CI tests but its migration and function changes remain undeployed to Project B; no real email test was sent.

## Production versus source

The Project B migration ledger was read directly on 2026-12-07: **40 applied migrations**, latest `20261207150000_barangay_contact_normalization_and_facebook_seed`. The only migration file pending from this source snapshot is `20261207170000_invitation_context_and_role_resend.sql`. No production migration or function was changed during this work. The current Supabase CLI lacked a Management API access token, so the live function list and updated invitation function versions could not be verified or deployed. The previous CLI dry run for Project B showed only the invitation migration; a fresh dry run was not possible in this session.

The last separately verified production website deployment was Vercel `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir`, READY with `www.qralalay.app` returning HTTP 200 on 2026-12-06. No site deployment or fresh HTTP verification occurred for this evidence snapshot. Vercel's previously inspected metadata did not expose a Git SHA.

The designated official profile and linked Auth account remain active and email-confirmed. Read-only checks found profile-photo object metadata and three active barangay contact rows. No account, profile, photograph, contact, or Auth setting was changed.

## Data inventory and cleanup status

The read-only inventory on 2026-12-07 found 7 resident records and 46 assistance cases. Two residents are explicitly labelled test-only and have 9 closed/cancelled cases in total; their two QR cards were already revoked. Five other resident records and 37 associated cases remain unclassified, including one in-progress case. The latter records are not included in the proposed deletion set. Two unconfirmed guardian accounts and active test-role accounts are linked to unclassified records and must not be removed until their disposition and the linked resident data are confirmed.

No cleanup, account deletion, photo deletion, QR mutation, or other production data modification occurred. The exact private test-only deletion manifest is presented separately to the owner for confirmation and is intentionally excluded from thesis materials.

## Backup and recovery evidence

A fresh protected Project B custom-format database dump and a separate protected copy of private Storage object bytes were created outside the repository. The database archive checksum and 964-entry archive index validated. An isolated restore attempt did **not** pass: the local PostgreSQL environment lacks Supabase's `pg_cron` extension. No successful recovery test is claimed, and destructive cleanup remains blocked until an isolated environment with the required Supabase extensions can complete a restore rehearsal.

## Location retention state

Production historical retention remains `pending_review`; the retention period and adviser/controller approval fields are unset. The proposed 90-day period is not configured. Temporary precise points remain governed by the current bounded cleanup rules. Previously erased coordinates were not reconstructed. See [Location Lifecycle and Privacy](LOCATION_LIFECYCLE_AND_PRIVACY.md).

## Verification labels

| Claim | Evidence state |
|---|---|
| 40 Project B migrations are applied through `20261207150000` | Deployed and read-only ledger verified on 2026-12-07 |
| Invitation migration and function updates | Implemented in source commit `b404575`; CI verified; production not deployed |
| Isolated GitHub Actions run | Run #140 on release-candidate commit `559aca7`: 41 migrations, 774 database assertions, 43 Edge Function tests, and one browser integration; all passed |
| Local Mobile, Website, and Edge suites | Mobile 234/234, Website 59/59, Edge 43/43; website production build passed |
| Production account preservation | Designated official profile/Auth confirmation/photo metadata and active contact row count checked read-only; no mutation |
| Production invitation delivery | Not tested; no authorized test inbox provided and no email sent |
| Production website | Last separate verification on 2026-12-06; not redeployed or rechecked here |
| Protected backup archive | Checksum and archive table-of-contents validated; restore rehearsal failed due to unavailable `pg_cron` |
| Physical-device acceptance | Not run; see the unexecuted checklist |
| Historical location retention | Disabled/pending approval; no production activation |

This is an as-built evidence snapshot, not a promise of legal compliance, service availability, or field performance. See [Technical Test Results](TECHNICAL_TEST_RESULTS.md) and [Known Limitations](KNOWN_LIMITATIONS.md).
