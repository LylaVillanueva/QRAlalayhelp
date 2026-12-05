# Location consent and readable-address release

**Status: DEPLOYED to Supabase Project B (`jmzpqfgbjigbxkuofaae`), 2026-12-05. Historical retention remains disabled pending documented approval.**

## Production change and verification

- Project B now has all 34 local migrations applied; no local migration remains pending. The deployed migration is `20261205160000_location_consent_and_readable_addresses.sql`.
- The mobile history-load failure was caused by the client calling `public.list_case_location_history_with_addresses(uuid)` before that RPC existed in production. The prior authorized base history RPC existed, but it did not return saved estimated addresses. After deployment, the new RPC is present in the database and visible through PostgREST; an anonymous call reaches it and is rejected with SQLSTATE `42501` rather than a schema-cache miss.
- The RPC is `SECURITY DEFINER`, executable by `authenticated` only, and delegates to the existing same-barangay, case-role, and audited history path. Direct reads of consent/history tables remain denied to `anon` and `authenticated`.
- `submit-assistance-request` is active at version 5 and `location-share` at version 10. Both remain `verify_jwt = false`; capability validation, Origin restrictions, quotas, and ownership checks remain in the handlers.
- The existing `qralalay-location-cleanup` job is still the sole active schedule at `*/5 * * * *`; it now also purges expired unlinked consent events. No duplicate schedule was created.
- The live policy row remains `pending_review`, with no retention duration, approval reference, adviser timestamp, or controller timestamp. The proposed 90-day period is not configured. The repository approval form is still blank.

## Backup and test evidence

- A fresh custom-format database dump and Git bundle are stored in a protected local directory outside Git and cloud-synchronized folders. The database connection succeeded; file mode is 600, directory mode is 700, the SHA-256 sidecar matches, and `pg_restore --list` validated 901 archive entries. This is archive validation, not a restore rehearsal.
- Isolated GitHub Actions run [47526396577](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47526396577) passed 34 migration applications, 19 database suites (645/645 assertions), 31 Edge Function tests, and the public browser test (1/1). This is isolated test evidence, not a production end-to-end test.
- Production checks confirmed the RPC contract and permissions, migration ledger, function versions/JWT settings, retention-policy state, and the single cleanup schedule. Anonymous and ineligible authenticated RPC calls were rejected.

## Retention and remaining acceptance

When an enabled and approved policy exists and a requester separately consents, the database retains eligible initial, accepted intermediate, and latest locations with their paired saved estimates; the role-scoped history RPC returns those rows without a new geocoding lookup. Its query does not filter out a requester merely because the active request count is zero. With the current policy disabled, precise points are cleared on stop/withdrawal/closure and no 90-day history can be created.

The controlled approval record must be completed by the adviser and confirmed responsible controller before retention can be enabled. Do not invent approval details or copy test policy values. Production physical-device acceptance and a successful authenticated history read for a newly consented request remain unverified; no fresh production request was created during this deployment because no designated test QR/capability and notification-safe test path were available.
