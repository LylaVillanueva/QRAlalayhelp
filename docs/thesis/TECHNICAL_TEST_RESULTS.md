# Technical Test Results

**Evidence snapshot:** 7 December 2026. These are software engineering tests, not participant research results.

## Automated results

| Target | Result | Evidence / limit |
|---|---:|---|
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
| Invitation Edge Functions | `invite-account` v5; `resend-guardian-invitation` v3 | Both active on Project B with `verify_jwt=true` |
| Protected database backup | Archive, checksum, and restore verified | Pre-deployment 2026-12-07 custom-format dump; 964-entry TOC restored in isolated Supabase-compatible PostgreSQL 17 |
| Protected Storage object backup | Copy and manifest verified | Separate local protected copy of 3 private objects, 95,805 bytes total; database dump does not contain object bytes |
| Isolated database recovery rehearsal | Passed with ownership/ACL caveat | 40-migration pre-deployment backup restored; extensions including `pg_cron`, schemas, constraints, functions, RLS policies, Auth references, and data were verified. The scheduler stayed off; Edge Functions and mail services were excluded. Restore used `--no-owner`; archive contained no explicit ACL TOC entries, so exact production owner/ACL recovery remains unverified. |
| Isolated Storage recovery | Passed | All three objects from the separate private copy were uploaded and downloaded through loopback Storage API; each matched its protected SHA-256 and size. Storage API grants were added only to the isolated restore; no RLS policy changed. |
| Designated official profile state | Read-only verified | Active profile, linked confirmed Auth account, profile-photo object metadata present, and 3 active barangay contact rows; no account or contact mutation occurred |
| Production invitation function versions | Verified | `invite-account` v5 and `resend-guardian-invitation` v3 are active; JWT verification is enabled |
| Invitation email delivery | Not tested | No authorized test inbox was provided; no email was sent. Auth `invited_at` and an accepted API response do not prove delivery. |
| Physical-device acceptance | Not run | Checklist remains unexecuted; no phone result is claimed |

## Invitation implementation evidence

Source commit `b404575` contains the updated invitation-context migration and compatible `invite-account` / `resend-guardian-invitation` implementations. Existing unconfirmed Auth accounts are resent using Supabase Auth's confirmation resend path; the code does not issue a second invite for an already-linked Auth account. The migration and function versions are deployed to Project B with JWT verification enabled. Email confirmation and profile eligibility remain separate activation requirements. CI run #142 passed isolated migration and Edge Function tests, but did not exercise the production SMTP provider or prove inbox delivery.

The live database still has two unconfirmed, previously invited guardian accounts. Their `invited_at` metadata indicates an invitation attempt, not successful SMTP delivery. They are linked to residents whose operational status has not been classified, so neither account was resent, removed, or changed.

## Current database inventory and cleanup boundary

The read-only Project B inventory on 2026-12-07 contains 7 resident records and 46 assistance cases. Two resident records are explicitly labelled test-only; their 9 cases are closed/cancelled, their two QR cards are already revoked, and they have no guardian links, assignments, reports, observations, notifications, location coordinates, consent events, historical points, or resident photos. Their 21 case-event rows and 21 audit-log rows were counted; audit logs must be preserved.

The other 5 residents and 37 related cases remain unclassified. One case is in progress. All 5 resident records and all related case records remain untouched. There are also unconfirmed guardian accounts and active Auth-backed test-role profiles linked to this unclassified set. No production cleanup has occurred.

## Location and website evidence

The isolated database/browser coverage verifies consent, location lifecycle, authorization, request/status/cancel behavior, and address pairing with fictional data. Production historical-location retention remains disabled pending documented approval. No location was reconstructed or created in production during this work.

The last separately recorded website verification was Vercel deployment `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` on 6 December 2026. This session did not redeploy or recheck the public site.

## Reproduction and evidence links

- GitHub Actions run [#142](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833992075), consolidated release-candidate commit `be3b49f` (documentation-only changes after code integration commit `559aca7`).
- Source location and consent tests use fictional data; CI does not connect to Project A or Project B.
- Physical tests must be recorded in [Physical Device Acceptance Checklist](PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md) with the actual build, device, date, result, and privacy-safe evidence. Do not mark unexecuted items as passed.
- Never include resident identifiers, real QR credentials, coordinates, OTPs, tokens, private keys, or unrestricted database exports in public thesis materials.
