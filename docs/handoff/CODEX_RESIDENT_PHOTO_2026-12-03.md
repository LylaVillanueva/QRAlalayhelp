# Handoff: mandatory resident photo and consent record

Claude's design and implementation are preserved on `release-candidate/20261203` in local commits `a154033` and `4826c2e`. The follow-up consent implementation is a forward migration and mobile change; the earlier commits and applied migrations were not rewritten.

## Database changes deployed to Project B

| File | Purpose |
|---|---|
| `QRAlalay-Backend/supabase/migrations/20261203180000_require_resident_photo.sql` | Requires an active resident's photo to exist in private Storage before resident edits or QR issuance. Existing cards are unchanged; archived residents can still have photos removed. |
| `QRAlalay-Backend/supabase/migrations/20261203190000_record_resident_photo_consent.sql` | Adds an append-only consent attestation and audit event, and requires a matching attestation plus a valid stored object before linking a resident photo. |
| `QRAlalay-Backend/supabase/tests/database/20261203_require_resident_photo.test.sql` | Tests photo storage, consent scope, evidence fields, audit, idempotency, access controls, replacement and QR gating. |

The consent record includes resident, photo path, source, confirmation method, notice version, recording official, and server timestamp. The official's record is an attestation of their confirmation; it is not independent proof or a legal determination. No resident photo is returned through public QR resolution.

## Mobile and copy changes

- Resident registration, editing, official profile, and authorized guardian photo paths collect the consent source and method before upload. The server verifies the record and stored object before linking the photo.
- The active-account filter and ordinary English/Filipino labels were restored/completed using the existing translation system.
- English legal content remains the displayed version. A Filipino translation draft is stored separately for human review.
- Website privacy text now reflects MapLibre/OpenFreeMap and external Google Maps directions rather than the retired Google Maps SDK integration.

## Verification status

- Mobile: 117 tests passed.
- Website: 24 tests passed.
- Edge Functions: 17 tests passed.
- Database: GitHub Actions run [47159155682](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47159155682) applied all 29 local migrations to an isolated Supabase stack and passed all 16 suites (461 pgTAP assertions), followed by all 17 Edge Function tests.
- Project B now has 29 applied migrations through `20261203190000_record_resident_photo_consent`; the two photo migrations listed above were applied on 2026-12-04 after the dry run showed exactly those files. The post-deployment ledger matches all 29 local migrations.
- The fresh protected database dump created on 2026-12-04 passed archive-list validation. A PostgreSQL 17 restore check from the earlier dump was limited and did not reproduce managed Vault/cron catalogs; a full Supabase restore is not claimed. The owner waived a separate private Storage object copy. No Storage objects were altered.
- The photo migrations are SQL-only, so no Edge Function redeploy was needed. Current hosted versions remain `issue-qr-card` v4 (`verify_jwt=true`), `export-qr-card` v2 (`verify_jwt=true`), `invite-account` v4 (`verify_jwt=true`), and `notification-worker` v4 (`verify_jwt=false`).
- Post-deployment read-only checks confirmed active resident updates and QR issuance enforce the photo requirement, photo linking requires a consent record, the consent table has RLS with no direct authenticated/service-role table access, and the internal storage helper is not executable by `anon` or `authenticated`.

Follow-up: the isolated workflow remains green at [run 47160244085](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47160244085) (29 migrations, 16 database suites/461 assertions, 17 Edge tests). The deployment backup is protected outside Git/cloud-sync folders and archive-validated; no full managed-Supabase restore is claimed. The owner has confirmed the demonstration records are fictional, but cleanup remains pending until the new official profile is activated and the designated responder completes invitation, email confirmation, and activation. Preserve the currently active official and do not create duplicate accounts. Keep notification delivery inactive during cleanup.
