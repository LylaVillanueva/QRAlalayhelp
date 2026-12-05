# Location consent and readable-address release plan

**Status: PREPARATION ONLY — no production migration, function deployment, or retention-policy enablement has been performed.**

## Release contents

The isolated source contains these forward migrations, in order:

1. `20261205140000_separate_location_history_withdrawal_and_audit.sql`
2. `20261205160000_location_consent_and_readable_addresses.sql`

The second migration stores each device-estimated address beside its matching accepted location record, adds consent events and an authorized case-history RPC, and extends the existing location cleanup job. It does not enable production historical retention. Updated `submit-assistance-request` and `location-share` functions preserve their capability authorization and `verify_jwt = false` configuration; their function contract and origin/rate/token checks must be rechecked before deployment.

## Preconditions

- The isolated GitHub Actions workflow for the release branch passes all 34 migration applications, 19 database suites and 644 planned assertions, 31 Edge Function tests, and the isolated public website browser test.
- The Mobile and Web unit suites and the Web production build pass on the same source commit.
- Create and verify a fresh recoverable Project B backup, including any required private Storage objects, using the approved protected backup procedure. Keep the recovery copy outside Git and synchronized folders; do not call archive validation a restore test.
- Read the current Project B migration ledger and compare checksums/source. Stop on an unexpected migration, checksum conflict, or unrelated pending migration.
- Review the exact SQL/function diffs, existing cleanup job definition, function JWT settings, RLS/execute grants, and current policy row. Do not apply unrelated pending work.
- Confirm the completed controlled adviser/controller record and approved consent text before enabling historical retention. Until then the policy remains `pending_review` with `retention_days = NULL`.

## Production sequence (not executed)

From `QRAlalayhelp/QRAlalay-Backend`, use the authenticated Supabase CLI session only after the preconditions above are met:

```sh
supabase link --project-ref jmzpqfgbjigbxkuofaae
supabase migration list --remote
supabase db push --remote --dry-run
```

Review the dry-run output. If the only unapplied migrations are the two listed above, and they are in order, the owner-approved migration step is:

```sh
supabase db push --remote
```

If any other migration would be applied, or the ledger/checksum differs, stop and resolve the discrepancy before pushing. Do not use `--include-all`, reset, repair migration history, or modify applied migration files to bypass a conflict.

After verifying both migration IDs in the remote ledger and checking that the singleton policy is still disabled, deploy only the reviewed functions:

```sh
supabase functions deploy submit-assistance-request --remote=jmzpqfgbjigbxkuofaae --no-verify-jwt
supabase functions deploy location-share --remote=jmzpqfgbjigbxkuofaae --no-verify-jwt
```

The `--no-verify-jwt` setting is required for these public capability endpoints; authorization remains enforced inside each handler. Verify the deployed function configuration/version and exercise positive and negative capability, origin, rate-limit, consent, and ownership cases. Do not deploy unrelated functions or alter secrets, SMTP, QR encryption, or worker settings.

Deploy the compatible Mobile/Web release only through its separately approved release process. Do not enable historical retention as part of migration or function deployment. A later, separately controlled policy update is permitted only after the completed approval record is verified; derive the policy version, exact duration, reference and approval timestamps from that record. If the record is incomplete or the controller remains unconfirmed, stop with production retention disabled.

The commands use the current Supabase CLI `--remote` target syntax. Supabase's current CLI reference documents `db push --dry-run` and function deployment's `--no-verify-jwt`; the CLI v3 migration guide says the older `--linked` target flag is deprecated. See [CLI reference](https://supabase.com/docs/reference/cli/introduction) and [CLI v3 migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3).

## Recovery and verification

- If migration dry run or ledger verification fails, do not apply anything. Preserve logs and resolve the migration discrepancy.
- If a post-deploy function or application check fails, stop new rollout, disable the affected application path if necessary, and use a reviewed forward repair or code rollback. Do not restore an older backup over newer production data.
- Verify saved initial/intermediate/latest addresses by record ID and coordinates using fictional isolated data; verify authorized case details retrieve those stored values without calling a geocoder. Confirm unauthorized roles are rejected and public status/QR responses contain no coordinates or addresses.
- Verify one 90-day test policy only in the isolated database. Production remains `pending_review` until the controlled approvals are complete; never copy test approval timestamps or references into Project B.
