# Technical Test Results

**Evidence snapshot:** 9 December 2026. These are software engineering tests, not participant research results.

## Automated results

| Target | Result | Evidence / limit |
|---|---:|---|
| Latest isolated Supabase CI | Passed | GitHub Actions run [#144](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47842592588), commit `4c00d670b59b2e6ead4f4ff63547933cec9f087d`; migration application, 23 pgTAP suites (774 assertions), all configured Edge Function tests, and real-browser integration passed on a GitHub-hosted isolated stack. No hosted Project A or B was used. |
| Draft release pull request | Verified open and draft | PR #1 remains open, unmerged, and draft; head is `release-candidate/20261203` at `4c00d670b59b2e6ead4f4ff63547933cec9f087d` (read from GitHub on 2026-12-08). |
| Isolated Supabase migration application | 41 migrations applied | GitHub Actions run #142 on consolidated release-candidate commit `be3b49f`; fresh isolated stack, not Project A or B |
| Database assertions | 774 passed | 23 database suites in run #142 |
| Edge Function tests | 43 passed | Run #142; invitation tests use mocked Auth responses |
| Browser integration | 1 passed | Run #142 against isolated Supabase with fictional data |
| Mobile tests | 234/234 passed | `npm test --prefix QRAlalay-Mobile` on the consolidated release-candidate source |
| Website tests | 59/59 passed | `npm test --prefix QRAlalay-Web` on the consolidated release-candidate source |
| Website build | Passed | `npm run build --prefix QRAlalay-Web`; Vite production build completed |
| Local Edge Function tests | 43/43 passed | `deno test` over the Supabase Edge Function tree |
| Production migration ledger | 41 applied through `20261207170000` | Post-deployment read-only `supabase migration list`; remote and local histories match |
| Invitation migration dry run and deployment | Passed; only `20261207170000` was applied | Dry run showed the sole expected migration; post-deploy ledger has no pending migrations |
| Invitation Edge Functions | `invite-account` v7; `resend-guardian-invitation` v5 | Both active on Project B with `verify_jwt=true`; unauthenticated POSTs returned HTTP 401 |
| Protected database backup | Archive, checksum, and restore verified | Pre-deployment 2026-12-07 custom-format dump; 964-entry TOC restored in isolated Supabase-compatible PostgreSQL 17 |
| Protected Storage object backup | Copy and manifest verified | Separate local protected copy of 3 private objects, 95,805 bytes total; database dump does not contain object bytes |
| Isolated database recovery rehearsal | Passed with ownership/ACL caveat | 40-migration pre-deployment backup restored; extensions including `pg_cron`, schemas, constraints, functions, RLS policies, Auth references, and data were verified. The scheduler stayed off; Edge Functions and mail services were excluded. Restore used `--no-owner`; the full database archive had no explicit ACL TOC entries, so exact production owner/ACL recovery remains unverified. |
| Project B ownership and ACL capture | Captured and protected | Read-only, schema-only capture on 2026-12-08 covers `qralalay`, `auth`, and `storage`: 94 ACL archive entries, 6 default-ACL archive entries, 0 table-data entries, 132 object-owner statements, 142 GRANT statements, 31 REVOKE statements, 18 default-privilege statements, and metadata for 16 roles / 22 memberships. The capture omits role password hashes. Files are mode 0600 in a mode 0700 local protected backup directory outside Git and cloud-synced folders; a SHA-256 manifest is included. |
| Exact owner/ACL restore and comparison | Blocked / not verified | The isolated local PostgreSQL listener was reachable, but the configured local password was rejected. The installed Supabase CLI reported no managed stack for this rehearsal. No ownership, grants, default privileges, or memberships were replayed, and no production permission was changed. The protected capture is not evidence of a successful exact-privilege restore. |
| Isolated Storage recovery | Passed | All three objects from the separate private copy were uploaded and downloaded through loopback Storage API; each matched its protected SHA-256 and size. Storage API grants were added only to the isolated restore; no RLS policy changed. |
| Designated official profile state | Read-only verified | Active profile, linked confirmed Auth account, profile-photo object metadata present, and 3 active barangay contact rows; no account or contact mutation occurred |
| Production invitation function versions | Verified | `invite-account` v7 and `resend-guardian-invitation` v5 are active; JWT verification is enabled |
| Invitation email delivery | Not tested | No authorized test inbox was provided; no email was sent. Auth `invited_at` and an accepted API response do not prove delivery. |
| Invitation and confirmation link regression | Passed | 7/7 Deno invitation/resend assertions; current APK URL is present in invite metadata and the confirmation email template. No email was sent. |
| Confirmation page regression and build | Passed | 5/5 focused website tests; Vite production build passed after adding the current APK download action. |
| Android release build | Passed | EAS build `5113f671-c90c-4676-875a-2ca86a71c101`, QRAlalay 1.0.1, Android `versionCode` 2, package `app.qralalay.mobile`, source commit `b18c2380a312b5826ce41e2f024fe16d54fdc147`. Existing remote signing credentials were reused. |
| APK artifact availability and integrity | Passed | Public artifact returned HTTP 206 without an Expo session; 162,375,325 bytes; ZIP integrity passed; SHA-256 `8100105b342f252f1b8086808b9a4b1cda2dcb21cf2f82649e8fa8c50ae37d5e`. Compiled bundle contains the Project B Supabase host and OpenFreeMap tile host. |
| Project B Auth confirmation template | Passed | Supabase CLI reported only `auth.email.template.confirmation.content` changed; a follow-up reported Auth config up to date. No SMTP, redirect, subject, secret, or other template setting changed. |
| Invitation function authorization | Passed | Both deployed functions remain `verify_jwt=true`; no-JWT POST requests returned HTTP 401. No invitation was sent. |
| Physical-device acceptance | Not run | Checklist remains unexecuted; no phone result is claimed |

## Recovery ownership and permission capture

The 2026-12-08 protected capture contains a schema-only archive for the application, Auth, and Storage schemas, expanded owner/ACL SQL for review, and role-attribute/membership metadata. It contains no table rows and excludes role password hashes. `MANIFEST.txt` records sizes and SHA-256 checksums. The private recovery material is intentionally not committed to this repository.

Exact replay still requires an isolated Supabase-compatible database with the required platform roles provisioned by its supported setup. Restore the database backup first, then apply captured owner assignments and ACL/default-privilege statements in isolation and compare catalog ownership, effective privileges, default ACLs, and memberships with the capture. Do not create privileged stand-in roles or grant superuser/BYPASSRLS to make a comparison pass. Supabase-managed Auth/Storage owners and service roles may have privileges that ordinary local PostgreSQL cannot reproduce; for a managed recovery, use Supabase's supported restore path so the platform recreates those roles, then apply only supported application grants. Do not change Project B permissions to match a local rehearsal.

The current isolated rehearsal could not reach the replay stage because its configured local credential failed and the installed CLI did not recognize a managed stack. The operating system's process command line was not used as a credential source. The next recovery attempt must use a supported isolated-stack startup and its own protected connection configuration. Until it completes, ownership/ACL fidelity and restored authorized-versus-unauthorized access remain unverified.

## Acceptance evidence status

- **Automated:** Run #144 passed the isolated database, Edge Function, and browser-integration steps described above.
- **Hosted:** For the 2026-12-09 release, `/auth/confirm` returned HTTP 200 with the Project B host and current APK URL in the served bundle; no-JWT invitation function calls returned HTTP 401. No email confirmation token was exercised and no invitation email was sent.
- **Physical device:** PHT-01 through PHT-44 remain **Not run**. The checklist now includes invitation/resend guidance and a concise execution order; those instructions are not test evidence.
- **Cleanup:** No deletion manifest was approved or executed. Account invitations and account changes were not made.

## Invitation implementation evidence

Source commit `b404575` contains the updated invitation-context migration and compatible `invite-account` / `resend-guardian-invitation` implementations. Existing unconfirmed Auth accounts are resent using Supabase Auth's confirmation resend path; the code does not issue a second invite for an already-linked Auth account. The migration and function versions are deployed to Project B with JWT verification enabled. Email confirmation and profile eligibility remain separate activation requirements. CI run #142 passed isolated migration and Edge Function tests, but did not exercise the production SMTP provider or prove inbox delivery.

The live database still has two unconfirmed, previously invited guardian accounts. Their `invited_at` metadata indicates an invitation attempt, not successful SMTP delivery. They are linked to residents whose operational status has not been classified, so neither account was resent, removed, or changed.

## Current database inventory and cleanup boundary

The read-only Project B inventory on 2026-12-07 contains 7 resident records and 46 assistance cases. Two resident records are explicitly labelled test-only; their 9 cases are closed/cancelled, their two QR cards are already revoked, and they have no guardian links, assignments, reports, observations, notifications, location coordinates, consent events, historical points, or resident photos. Their 21 case-event rows and 21 audit-log rows were counted; audit logs must be preserved.

The other 5 residents and 37 related cases remain unclassified. One case is in progress. All 5 resident records and all related case records remain untouched. There are also unconfirmed guardian accounts and active Auth-backed test-role profiles linked to this unclassified set. No production cleanup has occurred.

## Location and website evidence

The isolated database/browser coverage verifies consent, location lifecycle, authorization, request/status/cancel behavior, and address pairing with fictional data. Production historical-location retention remains disabled pending documented approval. No location was reconstructed or created in production during this work.

The 2026-12-09 website release verification is recorded below. It did not exercise an actual email confirmation token or send an invitation.

## Reproduction and evidence links

- GitHub Actions run [#142](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833992075), consolidated release-candidate commit `be3b49f` (documentation-only changes after code integration commit `559aca7`).
- Source location and consent tests use fictional data; CI does not connect to Project A or Project B.
- Physical tests must be recorded in [Physical Device Acceptance Checklist](PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md) with the actual build, device, date, result, and privacy-safe evidence. Do not mark unexecuted items as passed.
- Never include resident identifiers, real QR credentials, coordinates, OTPs, tokens, private keys, or unrestricted database exports in public thesis materials.

## Android 1.0.2 and notification supplement — 2026-12-17

See [the dated release evidence](../release/release-candidate-2026-12-17.md) for the current APK build, public artifact integrity, Vercel deployment and live confirmation-page verification, deployed Project B invitation function versions, and regression results. The focused results were Mobile 258/258, Website 68/68 plus a successful production build, and Edge Functions 49/49. No database migration changed, so database assertions were not rerun for this artifact-only release.

The manual notification worker completed 50 attempts (3 provider-accepted tickets, 47 awaiting receipt); 74 rows remained pending and no `last_error_code` was recorded. The owner subsequently reported one notification received on a device. Treat that as one user-reported physical delivery, not role-wide FCM acceptance evidence. The physical acceptance checklist remains incomplete; no authentication email was sent.

## Android release and hosted confirmation verification — 2026-12-09

- Release APK source commit: `b18c2380a312b5826ce41e2f024fe16d54fdc147`; integration source commit: `3a38c16` on `release-candidate/20261203`.
- Version: QRAlalay **1.0.1**, Android `versionCode` **2**, package `app.qralalay.mobile`.
- EAS build: `5113f671-c90c-4676-875a-2ca86a71c101`, **FINISHED**. Public download: [QRAlalay 1.0.1 APK](https://expo.dev/artifacts/eas/OG0TWzP9Qnas2NjqAlNYAWnxaMGPo0ON6IPqfzPQZHc.apk).
- A no-session ranged download returned HTTP 206 and the expected ZIP signature. The full artifact ZIP check passed. The compiled app points at Project B; no backend migration was applied for this release.
- Invitation functions are active as `invite-account` v7 and `resend-guardian-invitation` v5 (`verify_jwt=true`). Project B's Auth confirmation template and the Vercel confirmation page include the same current APK URL. The production page deployment is `dpl_Gmw4yLzcvbZ7oLPAh6w1SSotW2Ub`, READY and aliased to `www.qralalay.app`; an unauthenticated GET of `/auth/confirm` returned HTTP 200 and its delivered JavaScript includes the Project B host and APK URL.
- Focused checks: website tests 5/5, Deno invitation/resend tests 7/7, website build passed; production function no-JWT checks returned 401. These checks do not establish inbox delivery, OTP success, or physical installation.
- Physical-device acceptance remains **Not run**. No PR merge or `main` update was performed; PR #1 remains draft.
