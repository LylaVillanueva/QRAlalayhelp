# Thesis Evidence Index

Use this index to cite the as-built artifact and separate source evidence from deployment and physical acceptance.

## Source baseline

- Repository: `LylaVillanueva/QRAlalayhelp`
- Branch: `backend/location-consent-retention-20261205`
- Implementation source commit: `b279f176f795ddff58137f50a9d2f4fdf2f84387`
- Release-candidate ancestor: `fd0d85223cf5f5f8ff19b4e6c554a0ad7b6deb2b`
- Backend migrations: `QRAlalay-Backend/supabase/migrations/`
- Isolated DB tests: `QRAlalay-Backend/supabase/tests/database/`
- Edge Function tests: `QRAlalay-Backend/supabase/functions/`
- Mobile app/tests: `QRAlalay-Mobile/`
- Website/tests: `QRAlalay-Web/`

## Deployed evidence

- Project B ref: `jmzpqfgbjigbxkuofaae`; 36 migrations applied through `20261206120000`.
- Relevant functions: `submit-assistance-request` v5, `location-share` v11, `public-assistance-status` v5, `cancel-assistance-request` v5, `issue-qr-card` v4, `export-qr-card` v2.
- The new external-address consent and initial-point RPCs are service-role-only. Historical retention remains `pending_review`; the Photon flag is absent/default-off.
- Vercel production deployment: `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir`, READY, alias `www.qralalay.app`; domain and JS/CSS returned HTTP 200. The served bundle contains Project B and the disabled-lookup state/API contract from deployed source `e42011c`; it does not contain the current feature-branch location UI changes. Vercel metadata lacks a Git SHA.
- The protected database backup checksum and archive index are valid; this is not a restore test or Storage object backup.

## Automated evidence

- GitHub Actions run #126: [Isolated Supabase database tests](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47662916820).
- Results: 36 isolated migrations, 671 database assertions, 36 Edge Function tests, one browser integration; all passed. The browser and Edge tests use synthetic/mocked address data. Run #125's browser assertion was corrected to match the combined detail row; #126 passed.
- Local Mobile development-branch changes: 212/212 tests passed.
- Local Website development-branch changes: 56/56 tests passed; Vite production build passed with external lookup false.
- Local Edge Functions: 36/36 Deno tests passed; no Edge Function or migration source changed for the UI correction.
- These location UI changes are not part of the deployed production website/mobile acceptance. Production Vercel source remains `e42011c`; run #126 verifies only the pushed feature-branch source in isolated CI.
- Earlier release record: Expo Doctor 21/21 checks passed. See [release candidate record](../release/release-candidate-2026-12-05.md).

## Physical evidence

`PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md` is an unexecuted checklist. Attach tester-generated, privacy-safe screenshots/log excerpts only after testing. Never include resident identifiers, real QR codes, request capabilities, coordinates, email OTPs, tokens, private keys, or unrestricted database exports.

## Policy and privacy evidence

- [Location retention policy](../security/location-retention-policy.md)
- [Controlled retention approval record](../security/controlled-location-retention-approval-record.md) — incomplete; 90 days is proposed only.
- [Privacy and legal review draft](../security/filipino-privacy-legal-review-draft.md) — review draft, not legal advice or proof of compliance.

## Document control

These documents describe implementation source commit `b279f17`, the 36-migration production ledger, isolated CI run #126, and separately recorded post-deployment checks. Physical acceptance and real Photon processing remain unverified. The pre-existing `docs/thesis/` directory was reviewed and preserved while updating this evidence snapshot.
