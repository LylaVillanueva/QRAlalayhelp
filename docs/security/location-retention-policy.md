# Location session and historical retention

## Current Project B behavior

Project B has 32 applied migrations, including `20261204110000_location_lifecycle_history_evidence.sql` and `20261205120000_location_lifecycle_status_ordering.sql`. The singleton `qralalay.location_retention_policy` remains `pending_review`, and historical collection is disabled. These migrations did not backfill or reconstruct coordinates.

Initial and current latest coordinates are operational session data, not general incident history. A request's first point is stored separately from later live updates. Each request has its own location session and capability, including when it joins an existing case. The existing session lasts no longer than 30 minutes. A requester must explicitly consent before live sharing; a separate last-known-location choice governs whether an authorized viewer can continue to see the latest point after live sharing stops. Cancellation, case closure, expiry, or retention withdrawal terminates the applicable session and clears precise coordinates according to the existing rules. Cleanup remains on the existing single five-minute schedule.

`case_location_update_receipts` contains only short-lived, coordinate-free update IDs and timestamps used for idempotency, ordering, throttling, and the 120-update session limit. `case_location_history_points` is append-only only while a policy is enabled and that requester has explicitly consented to its matching policy version. An isolated test enabled a fictional policy and verified initial/baseline and subsequent update recording; production remains disabled. No historical evidence is collected under a missing, disabled, or mismatched policy, and previous points are never reconstructed.

## Approval gate

Do not enable expanded history for real residents or bystanders until the capstone adviser and responsible personal information controller review the purpose, legal basis, retention period, access roles, privacy-rights handling, preservation process, and disposal schedule. The controller designation remains subject to confirmation. Record the written decision in a controlled administrative record, then have an authorized database administrator set the policy version, bounded retention days, reference, and both approval timestamps. The database rejects an enabled policy without those fields.

Example administrator operation, only after approvals are recorded:

```sql
update qralalay.location_retention_policy
set status = 'enabled',
    policy_version = 'approved-policy-version',
    retention_days = 30,
    policy_reference = 'controlled approval record identifier',
    adviser_approved_at = '2026-12-02T00:00:00Z',
    controller_approved_at = '2026-12-02T00:00:00Z',
    updated_at = now()
where singleton = true;
```

Use the approved period and actual evidence dates; the values above are placeholders. Never enable this example as-is. No runtime client can change the policy row. The 30-day value is a proposal in [the retention review document](../archive/architecture/location-retention-proposal.md), not an approved setting.

## Access, privacy requests, and audit

Authorized historical reads use `public.list_case_location_history(case_id)`. The RPC restricts access to same-barangay officials, assigned responders, and verified linked guardians, and writes a non-coordinate case-scoped audit record. Direct table reads are revoked. Public QR, request-status, and cancellation endpoints do not return precise coordinates or historical records. Public request status exposes only whether the initial point was submitted and whether it remains temporarily available.

Cancellation and history-consent withdrawal erase that requester's precise historical evidence and retain non-coordinate audit history. The cleanup worker erases expired evidence in bounded batches, subject to a valid, time-limited preservation hold. Holds are reasoned, audited, and cannot broaden case access. Ordinary Activity Log and general exports exclude precise coordinates. Resolved addresses remain on the authorized device and are not sent to the backend or map tile provider.

## Verification and release state

The 2026-12-05 isolated CI run applied all 32 migrations and passed the location history authorization, ordering, lifecycle, and retention tests using fictional data. Production was verified with `history_enabled=false` and one active `qralalay-location-cleanup` job on `*/5 * * * *`. Do not change the policy or cleanup schedule as part of ordinary client deployment.
