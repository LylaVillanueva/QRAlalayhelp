# QRAlalay Backend

Supabase Project B (`jmzpqfgbjigbxkuofaae`) is the active backend for QRAlalay. It uses Supabase PostgreSQL, Auth, private Storage, Realtime, hardened `SECURITY DEFINER` RPCs, and Deno Edge Functions. The mobile application and public website live in the sibling `QRAlalay-Mobile/` and `QRAlalay-Web/` directories of this repository.

## Current state (2026-12-05)

- **Migrations:** All **32** forward SQL migrations in `supabase/migrations/` (`20261124171158_qralalay_foundation.sql` through `20261205120000_location_lifecycle_status_ordering.sql`) are verified on Project B and replayed cleanly in isolated CI. Never modify previously applied migrations; use forward migrations only.
- **Edge Functions:** **11** active functions in `supabase/functions/`:
  - Public (`verify_jwt = false`, capability/origin/IP-quota protected): `public-qr-view`, `submit-assistance-request`, `public-assistance-status`, `cancel-assistance-request`, `location-share`
  - Scheduled worker (`verify_jwt = false`, secret-header protected): `notification-worker`
  - Authenticated (`verify_jwt = true`): `issue-qr-card`, `export-qr-card`, `invite-account`, `resend-guardian-invitation`, `resolve-resident-qr`
- **Automated Tests:** **18** pgTAP suites (**574 assertions**) in `supabase/tests/database/`, **8** Deno Edge Function test files (**29 tests**) in `supabase/functions/`, and **1** Playwright E2E integration fixture in `supabase/tests/integration/`.
- **Legacy Express Rollback Reference:** The retired Express implementation (`src/`, `scripts/`, `tests/`) remains preserved per the archive policy below until full live acceptance and recovery sign-off.

## Repository map

```text
QRAlalay-Backend/
├── docs/                         Architecture, ERD, API contracts, deployment, security, testing
├── supabase/
│   ├── functions/                11 Edge Functions, _shared/ helpers, and Deno tests
│   ├── migrations/               32 tracked forward SQL migrations + migration ledger README
│   ├── templates/                6 Supabase Auth HTML email templates
│   ├── tests/                    18 pgTAP database suites + Playwright integration fixture
│   ├── snippets/                 Read-only database review queries
│   ├── legacy_reference/         Historical SQL and Express reference documentation
│   ├── config.toml               Supabase CLI project configuration
│   └── supabase.lock             Pinned Supabase lockfile
├── scripts/                      Legacy Express scripts (retained for rollback policy)
├── src/                          Legacy Express backend (retained for rollback policy)
├── tests/                        Legacy Express tests (retained for rollback policy)
├── package.json                  Installed Supabase CLI (3.4.0) and legacy Express scripts
└── .env.example                  Local-only template; never commit secrets to Git
```

See [architecture](docs/architecture.md), [API contracts](docs/api-contracts.md), [database ERD](docs/database-erd.md), [security](docs/security.md), [deployment](docs/deployment.md), and [testing](docs/testing.md).

## Requirements and startup

Use the pinned Supabase CLI 3.4.0 (installed in `package.json` or via GitHub Actions `supabase/setup-cli@v3`). No Docker image is required for hosted read-only checks, migration dry runs, or Docker-free function deployment.

```sh
./node_modules/.bin/supabase --version
./node_modules/.bin/supabase config validate
```

The hosted Supabase backend has no long-running local API server to start. Mobile and website builds connect directly to Project B using the publishable key. `npm run dev` starts only the legacy Express fallback; do not run it against an unverified database target.

## Deployment and backups

Review [deployment steps](docs/deployment.md) and [docs/release/release-candidate-2026-12-05.md](../docs/release/release-candidate-2026-12-05.md). Hosted database writes, secret changes, and function deployments require the Project B owner's explicit approval. Never use Project A for this backend. Database dumps in `db-backups/` are gitignored and protected.

## Archive policy

Keep the legacy Express source, migrations, tests, package files, and recovery data until full physical-device, notification, QR recovery, and live acceptance gates are signed off. See the [legacy reference](supabase/legacy_reference/README.md).
