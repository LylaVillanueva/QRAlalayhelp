# Thesis Evidence Index

Use this index to cite the as-built artifact and separate source evidence from deployment, recovery, and physical acceptance.

## Source baseline

- Repository: `LylaVillanueva/QRAlalayhelp`
- Branch: `backend/invitation-email-resend-20261207`
- Source commit: `b404575cb2cc33f9fac58907f8ff962076b8b70c`
- Consolidated release-candidate branch: `release-candidate/20261203`, commit `559aca7` (fast-forwarded; no force push)
- Release status: no final tag or APK; draft PR remains unmerged
- Backend migrations: `QRAlalay-Backend/supabase/migrations/`
- Isolated DB tests: `QRAlalay-Backend/supabase/tests/database/`
- Edge Function tests: `QRAlalay-Backend/supabase/functions/`
- Mobile app/tests: `QRAlalay-Mobile/`
- Website/tests: `QRAlalay-Web/`

## Deployed evidence

- Project B ref: `jmzpqfgbjigbxkuofaae`; 40 migrations applied through `20261207150000_barangay_contact_normalization_and_facebook_seed`, read-only verified on 2026-12-07.
- `20261207170000_invitation_context_and_role_resend.sql` is the only migration pending from the source snapshot. No production migration or Edge Function update was deployed. Current function versions could not be checked because the local CLI had no Management API token.
- The designated official profile/Auth account remained active and confirmed; photo object metadata and 3 active barangay contact records were present. This was a read-only check.
- Latest separately verified Vercel deployment: `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir`, READY on 2026-12-06, alias `www.qralalay.app`. It was not redeployed or rechecked in this snapshot.
- Fresh protected database archive and separate private Storage object copy created on 2026-12-07. Archive checksum/TOC and Storage copy manifest validated. The isolated database restore rehearsal failed on missing local `pg_cron`; archive validation is not a successful restore test.

## Automated evidence

- GitHub Actions run [#140](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833176600) on consolidated release-candidate commit `559aca7`: 41 isolated migrations; 774 pgTAP assertions across 23 suites; 43 Edge Function tests; one browser integration. All jobs passed.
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

These documents describe implementation source commit `b404575`, consolidated release-candidate commit `559aca7`, the read-only Project B 40-migration ledger, CI run #140, and current backup/recovery evidence. The production invitation migration/functions remain undeployed; real email delivery and physical acceptance remain unverified. The private record-level deletion manifest is intentionally excluded from thesis documentation.
