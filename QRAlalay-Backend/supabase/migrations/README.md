# Supabase migration state

## Project B ledger before the 2026-12-04 Activity Log release

Read-only verification of Supabase Project B (`jmzpqfgbjigbxkuofaae`) on 2026-12-04 found **29 applied migrations**, from `20261124171158_qralalay_foundation` through `20261203190000_record_resident_photo_consent`. The remote ledger is the deployment source of truth; local files alone do not mean a migration is deployed.

The two photo migrations were applied after an explicit dry run listed exactly those files:

1. `20261203180000_require_resident_photo.sql`
2. `20261203190000_record_resident_photo_consent.sql`

The post-deployment ledger check confirms all 29 local migrations are applied. The command used `--skip-vault`; it did not update Vault secrets, custom roles, seed data, or any other hosted configuration. Do not alter or reapply any applied migration. Use forward migrations only.

## Resident photo requirements

- `20261203180000` checks that an active resident's photo path resolves to a non-empty supported image object in the private `profile-photos` bucket before resident edits or QR issuance. It leaves existing QR cards unchanged and permits removal for archived residents.
- `20261203190000` records an operator attestation before a resident photo upload. The append-only record identifies the resident and planned private path, consent source, confirmation method, notice version, recording official, and server timestamp; it adds an audit event. The RPC is scoped by the active profile, barangay, and existing photo authorization. Direct client table access is revoked.
- The consent record documents the operator's confirmation; it is not independent evidence, does not establish legal validity, and does not assign a personal information controller.
- The public QR response does not include resident photos. The existing privacy-request photo removal path for archived residents remains available.

## Final refinement and Activity Log deployment (2026-12-04)

Project B now has all **30** local migrations applied through `20261204090000_paginated_audit_history_and_escalation_log.sql`. Before applying it, the remote ledger showed 29 migrations through `20261203190000`; the CLI dry run listed only this one migration. A fresh custom-format database archive was stored outside Git and cloud-synchronized folders, mode 600, and `pg_restore --list` validated its archive entries. Archive validation was not a full restore test.

GitHub Actions run [47199001792](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47199001792) replayed all 30 migrations in an isolated Supabase stack and passed all **17 database suites (494 pgTAP assertions)** plus all **17 Edge Function tests**. No hosted resident data was used.

Hosted post-deployment checks confirmed the RPC is `SECURITY DEFINER` with an empty `search_path`; only `authenticated` may execute it, while `anon` may not. The active-official role check and barangay scoping passed in isolated tests. The escalation trigger is not directly executable by `anon` or `authenticated`; it attributes only same-barangay officials/responders and leaves other roles/system changes without a staff actor.

## Earlier isolated release test workflow

GitHub Actions run [47160244085](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47160244085) applied all **29 migrations** to a disposable Supabase stack and passed all **16 database suites (461 pgTAP assertions)** and **17 Edge Function tests**. The workflow uses no hosted Supabase credentials or production resident data.

The workflow temporarily delays the Barangay label migration until it seeds its required fictional baseline. That baseline is created only in the disposable test database. Do not copy production data into this test environment.

## Location lifecycle and status ordering deployment (2026-12-05)

Project B has all **32** local migrations applied through `20261204110000_location_lifecycle_history_evidence.sql` and `20261205120000_location_lifecycle_status_ordering.sql`.

GitHub Actions run [47468091544](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47468091544) replayed all 32 migrations in an isolated Supabase stack and passed all **18 database suites (574 pgTAP assertions)**, **29 Edge Function tests**, and **1 real-browser Playwright integration test** using synthetic fixtures only. Production historical location retention remains disabled (`pending_review`), no historic coordinates were backfilled, and the single 5-minute cleanup schedule remains active. See [docs/release/release-candidate-2026-12-05.md](../../../docs/release/release-candidate-2026-12-05.md) for full release verification details.
