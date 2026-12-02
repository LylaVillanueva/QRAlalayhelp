# Location session and historical retention

## Current production behavior

Live requester locations remain operational data in `qralalay.case_location_shares`. The session expires after 30 minutes, updates from stopped or expired sessions are rejected, and the existing five-minute cleanup job clears expired session coordinates and old initial scan points. Stopping live updates does not keep the watcher running. The current public/mobile disclosure accurately describes this limit.

Longer-term historical location retention is disabled by default. Migration `20261202210000_policy_gated_historical_location_records.sql` creates a private singleton policy in `pending_review` state and an isolated latest-point table. It does not backfill existing location data. A historical snapshot is made only when all of these are true:

- The policy is enabled with a version and bounded retention period.
- The requester explicitly consents to that policy version using the location-session capability.
- The requester has a latest successfully shared coordinate and has not cancelled or withdrawn location retention.
- The session ends through an ordinary stop, session expiry, or case closure.

The archive contains one latest point per requester session, accuracy, timestamp, any landmark supplied for that request, case/session references, policy version, termination reason, expiry and any approved time-bounded preservation hold. It stores no request or location bearer token and does not record movement history.

## Approval gate

Do not enable a policy for real residents or bystanders until the capstone adviser and the responsible personal information controller have reviewed the purpose, legal basis, retention period, access roles, privacy-rights handling, preservation process and disposal schedule. Controller designation is still pending confirmation. Record the written decision in a controlled administrative record, then have an authorized database administrator set the policy version, retention days, reference, and both approval timestamps. The table constraint rejects `approved` or `enabled` status without those fields.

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

Use the actual approved period and evidence dates; the values above are placeholders. Never enable this example as-is. No runtime client or `service_role` can change the policy row.

## Access, privacy requests and holds

Historical reads go through `public.list_case_historical_locations`. The function checks existing case scope for same-barangay officials, assigned responders, and verified linked guardians; it returns only unexpired points (or a point with a valid time-bounded hold) and logs successful case reads without coordinates. The public QR/status endpoints do not return historical locations.

Request cancellation and location-retention withdrawal erase that requester's historical point and write a non-coordinate audit record. The normal cleanup worker also erases points when the approved retention expires. An authorized official may set or clear a reasoned preservation hold for up to 365 days at a time; each operation is audited. A hold must be renewed only when the documented need remains valid. Preserve non-sensitive case history and do not reconstruct coordinates already erased.

Tests use synthetic coordinates and enable a fictional policy inside a rolled-back database test transaction. They do not enable policy in production.
