# Technical Test Results

**Evidence snapshot:** 7 December 2026. These are software engineering tests, not participant research results.

## Automated results

| Target | Result | Evidence / limit |
|---|---:|---|
| Isolated Supabase migration application | 41 migrations applied | GitHub Actions run #140 on consolidated release-candidate commit `559aca7`; fresh isolated stack, not Project A or B |
| Database assertions | 774 passed | 23 database suites in run #140 |
| Edge Function tests | 43 passed | Run #140; invitation tests use mocked Auth responses |
| Browser integration | 1 passed | Run #140 against isolated Supabase with fictional data |
| Mobile tests | 234/234 passed | `npm test --prefix QRAlalay-Mobile` on the consolidated release-candidate source |
| Website tests | 59/59 passed | `npm test --prefix QRAlalay-Web` on the consolidated release-candidate source |
| Website build | Passed | `npm run build --prefix QRAlalay-Web`; Vite production build completed |
| Local Edge Function tests | 43/43 passed | `deno test` over the Supabase Edge Function tree |
| Production migration ledger | 40 applied through `20261207150000` | Read-only query against Project B on 2026-12-07; target migration `20261207170000` is not applied |
| Invitation migration dry run | One migration only | The prior CLI dry run for Project B reported only `20261207170000`; a fresh CLI dry run could not run in this session because the local CLI had no Management API access token |
| Protected database backup | Archive and checksum verified | Fresh 2026-12-07 custom-format dump; `pg_restore --list` parsed 964 TOC entries. This is not a successful restore test. |
| Protected Storage object backup | Copy and manifest verified | Separate local protected copy of 3 private objects, 95,805 bytes total; database dump does not contain object bytes |
| Isolated recovery rehearsal | **Failed / blocked** | Temporary PostgreSQL restore stopped because the isolated local server lacks Supabase's `pg_cron` extension. No restore success is claimed; do not delete production data. |
| Designated official profile state | Read-only verified | Active profile, linked confirmed Auth account, profile-photo object metadata present, and 3 active barangay contact rows; no account or contact mutation occurred |
| Production invitation function versions | Not verified | CLI session lacks an access token; no Edge Function deployment or production function listing occurred |
| Invitation email delivery | Not tested | No authorized test inbox was provided; no email was sent. Auth `invited_at` and an accepted API response do not prove delivery. |
| Physical-device acceptance | Not run | Checklist remains unexecuted; no phone result is claimed |

## Invitation implementation evidence

Source commit `b404575` contains the updated invitation-context migration and compatible `invite-account` / `resend-guardian-invitation` implementations. Existing unconfirmed Auth accounts are resent using Supabase Auth's confirmation resend path; the code does not issue a second invite for an already-linked Auth account. JWT verification remains enabled by default for these authenticated official operations. Email confirmation and profile eligibility remain separate activation requirements. CI run #140 passed the isolated migration and Edge Function tests, but did not exercise the production SMTP provider or prove inbox delivery.

The live database still has two unconfirmed, previously invited guardian accounts. Their `invited_at` metadata indicates an invitation attempt, not successful SMTP delivery. They are linked to residents whose operational status has not been classified, so neither account was resent, removed, or changed.

## Current database inventory and cleanup boundary

The read-only Project B inventory on 2026-12-07 contains 7 resident records and 46 assistance cases. Two resident records are explicitly labelled test-only; their 9 cases are closed/cancelled, their two QR cards are already revoked, and they have no guardian links, assignments, reports, observations, notifications, location coordinates, consent events, historical points, or resident photos. Their 21 case-event rows and 21 audit-log rows were counted; audit logs must be preserved.

The other 5 residents and 37 related cases remain unclassified. One case is in progress. All 5 resident records and all related case records remain untouched. There are also unconfirmed guardian accounts and active Auth-backed test-role profiles linked to this unclassified set. No production cleanup has occurred.

## Location and website evidence

The isolated database/browser coverage verifies consent, location lifecycle, authorization, request/status/cancel behavior, and address pairing with fictional data. Production historical-location retention remains disabled pending documented approval. No location was reconstructed or created in production during this work.

The last separately recorded website verification was Vercel deployment `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` on 6 December 2026. This session did not redeploy or recheck the public site.

## Reproduction and evidence links

- GitHub Actions run [#140](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833176600), consolidated release-candidate commit `559aca7`.
- Source location and consent tests use fictional data; CI does not connect to Project A or Project B.
- Physical tests must be recorded in [Physical Device Acceptance Checklist](PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md) with the actual build, device, date, result, and privacy-safe evidence. Do not mark unexecuted items as passed.
- Never include resident identifiers, real QR credentials, coordinates, OTPs, tokens, private keys, or unrestricted database exports in public thesis materials.
