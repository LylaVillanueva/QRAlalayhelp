# Supabase migration state

## Verified Project B ledger

Read-only verification of Supabase Project B (`jmzpqfgbjigbxkuofaae`) on 2026-12-03 found **27 applied migrations**, from `20261124171158_qralalay_foundation` through `20261203160000_public_contacts_and_profile_notifications`. The remote ledger is the deployment source of truth; local files alone do not mean a migration is deployed.

The local repository has two later migrations that were not present in that verified remote ledger:

1. `20261203180000_require_resident_photo.sql`
2. `20261203190000_record_resident_photo_consent.sql`

Do not alter or reapply any of the 27 applied migrations. Both pending migrations require a passing isolated database workflow, a fresh recoverable production backup, separate backup of private Storage objects, a review of affected legacy photo records, and a reviewed dry run before production deployment. No Project B migration was applied as part of the verification recorded here.

## Resident photo requirements

- `20261203180000` checks that an active resident's photo path resolves to a non-empty supported image object in the private `profile-photos` bucket before resident edits or QR issuance. It leaves existing QR cards unchanged and permits removal for archived residents.
- `20261203190000` records an operator attestation before a resident photo upload. The append-only record identifies the resident and planned private path, consent source, confirmation method, notice version, recording official, and server timestamp; it adds an audit event. The RPC is scoped by the active profile, barangay, and existing photo authorization. Direct client table access is revoked.
- The consent record documents the operator's confirmation; it is not independent evidence, does not establish legal validity, and does not assign a personal information controller.
- The public QR response does not include resident photos. The existing privacy-request photo removal path for archived residents remains available.

## Isolated release test workflow

`.github/workflows/database-tests.yml` applies every local migration to a disposable Supabase stack on a GitHub-hosted runner and runs all database suites and Edge Function tests. The currently declared totals are **29 migrations, 16 database suites, and 461 pgTAP assertions**. The workflow uses no hosted Supabase credentials and must pass before any production deployment.

The workflow temporarily delays the Barangay label migration until it seeds its required fictional baseline. That baseline is created only in the disposable test database. Do not copy production data into this test environment.
