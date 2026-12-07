# Thesis Evidence Index

Use this index to cite the as-built artifact and separate source evidence from deployment, recovery, and physical acceptance.

## Source baseline

- Repository: `LylaVillanueva/QRAlalayhelp`
- Branch: `backend/invitation-email-resend-20261207`
- Source commit: `b404575cb2cc33f9fac58907f8ff962076b8b70c`
- Consolidated release-candidate branch: `release-candidate/20261203`; CI evidence commit `be3b49f`; application integration commit `559aca7` (fast-forwarded; no force push)
- Release status: no final tag or APK; draft PR remains unmerged
- Backend migrations: `QRAlalay-Backend/supabase/migrations/`
- Isolated DB tests: `QRAlalay-Backend/supabase/tests/database/`
- Edge Function tests: `QRAlalay-Backend/supabase/functions/`
- Mobile app/tests: `QRAlalay-Mobile/`
- Website/tests: `QRAlalay-Web/`

## Deployed evidence

- Project B ref: `jmzpqfgbjigbxkuofaae`; 41 migrations applied through `20261207170000_invitation_context_and_role_resend.sql`, read-only verified after deployment on 2026-12-07; local and remote histories match.
- `invite-account` version 5 and `resend-guardian-invitation` version 3 are active with JWT verification enabled. No invitations were sent during this work.
- The designated official profile/Auth account remained active and confirmed; photo object metadata and 3 active barangay contact records were present. This was a read-only check.
- Latest separately verified Vercel deployment: `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir`, READY on 2026-12-06, alias `www.qralalay.app`. It was not redeployed or rechecked in this snapshot.
- Fresh protected database archive and separate private Storage object copy were created before invitation deployment. The 40-migration archive restored into an isolated Supabase-compatible PostgreSQL 17 stack with `pg_cron`; schemas, data, functions, constraints, 20 RLS policies, and 11 validated Auth references were checked. Three Storage objects were read back with matching SHA-256 hashes. Cron execution was disabled and Edge Functions/mail services were excluded.
- Restore caveat: `pg_restore --no-owner` was required for the native event-trigger guard, and the archive TOC contains no explicit ACL entries. Storage API grants were added only in the isolated environment without changing RLS policies; exact production object ownership/ACL restoration remains unverified.

## Automated evidence

- GitHub Actions run [#142](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833992075) on release-candidate commit `be3b49f`: 41 isolated migrations; 774 pgTAP assertions across 23 suites; 43 Edge Function tests; one browser integration. All jobs passed.
- Local regression results: Mobile 234/234, Website 59/59, Edge Functions 43/43; website production build passed.
- Invitation tests use isolated synthetic profiles and mocked Auth responses; no production email was sent, and CI does not prove SMTP inbox delivery.
- No physical-device result is represented as passed.

## Physical evidence

`PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md` remains unexecuted. Attach tester-generated, privacy-safe screenshots/log excerpts only after testing. Never include resident identities, real QR credentials, request capabilities, coordinates, email OTPs, tokens, private keys, or unrestricted database exports.

## Policy and privacy evidence

- [Location retention policy](../security/location-retention-policy.md)
- [Controlled retention approval record](../security/controlled-location-retention-approval-record.md) — incomplete; 90 days is proposed only.
- [Privacy and legal review draft](../security/filipino-privacy-legal-review-draft.md) — review draft, not legal advice or proof of compliance.

## Document control

These documents describe invitation source commit `b404575`, application integration commit `559aca7`, CI evidence commit `be3b49f`, the Project B 41-migration ledger, CI run #142, and isolated backup/recovery evidence. This snapshot is refreshed in a separate documentation-only commit. Real invitation delivery and physical acceptance remain unverified. Production cleanup has not occurred; the private record-level deletion manifest is intentionally excluded from thesis documentation.
