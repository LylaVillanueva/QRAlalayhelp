# Location session and historical retention

## Current Project B behavior

The last recorded hosted verification showed 32 applied migrations, including `20261204110000_location_lifecycle_history_evidence.sql` and `20261205120000_location_lifecycle_status_ordering.sql`. It reported the singleton `qralalay.location_retention_policy` as `pending_review`; hosted state was not queried during this implementation. Those applied migrations did not backfill or reconstruct coordinates.

The local migration `20261205160000_location_consent_and_readable_addresses.sql` is still pending and was not deployed during this implementation. It adds explicit, versioned location-consent events and stores device-estimated addresses with their matching coordinates. A 90-day history period is a proposal for adviser and responsible-controller review, not an approval. The hosted policy must stay disabled until the controlled approval record, responsible controller, lawful purpose, and bounded schedule are verified.

Initial and current latest coordinates are operational session data, not general incident history. A request's first point is stored separately from later live updates. Each request has its own location session and capability, including when it joins an existing case. The existing session lasts no longer than 30 minutes. A requester must explicitly consent before live sharing; a separate last-known-location choice governs whether an authorized viewer can continue to see the latest point after live sharing stops. Cancellation, case closure, expiry, or retention withdrawal terminates the applicable session and clears precise coordinates according to the existing rules. Cleanup remains on the existing single five-minute schedule. Under the pending consent migration, unlinked consent decisions expire after 24 hours and are purged by that same cleanup job; decisions linked to assistance cases remain as non-coordinate audit records.

`case_location_update_receipts` contains only short-lived, coordinate-free update IDs and timestamps used for idempotency, ordering, throttling, and the 120-update session limit. `case_location_history_points` is append-only only while a policy is enabled and that requester has explicitly consented to its matching policy version. An isolated test enabled a fictional policy and verified initial/baseline and subsequent update recording; production remains disabled. No historical evidence is collected under a missing, disabled, or mismatched policy, and previous points are never reconstructed.

## Approval gate

Do not enable expanded history for real residents or bystanders until the capstone adviser and responsible personal information controller review the purpose, legal basis, retention period, access roles, privacy-rights handling, preservation process, and disposal schedule. The controller designation remains subject to confirmation. Record the written decision in a controlled administrative record, then have an authorized database administrator set the policy version, bounded retention days, reference, and both approval timestamps. The database rejects an enabled policy without those fields.

Example administrator operation, only after approvals are recorded:

```sql
update qralalay.location_retention_policy
set status = 'enabled',
    policy_version = :'approved_policy_version',
    retention_days = :approved_retention_days,
    policy_reference = :'controlled_approval_record_identifier',
    adviser_approved_at = :'actual_adviser_approval_timestamp'::timestamptz,
    controller_approved_at = :'actual_controller_approval_timestamp'::timestamptz,
    updated_at = now()
where singleton = true;
```

Supply those psql variables only from a verified controlled approval record. The command intentionally fails until actual values are provided; do not invent dates, identifiers, controller designation, or retention duration. No runtime client can change the policy row. The proposed 90-day period is documented in the [draft approval record](controlled-location-retention-approval-record.md), not as a verified or approved setting.

## Access, privacy requests, and audit

Authorized historical reads use `public.list_case_location_history_with_addresses(uuid)` after its migration is applied. It delegates coordinates to the existing authorized and audited history RPC and returns each saved estimate beside its matching point; direct table reads remain revoked. Public QR, request-status, and cancellation endpoints do not return precise coordinates or historical records. Public request status exposes only whether the initial point was submitted and whether it remains temporarily available.

Cancellation and case closure stop new collection and remove temporary precise points. Separately consented historical evidence and its saved estimates remain only under the enabled policy's bounded expiry and can be erased by separate history-consent withdrawal. The cleanup worker erases expired evidence in bounded batches, subject to a valid, time-limited preservation hold. Holds are reasoned, audited, and cannot broaden case access. Ordinary Activity Log and general exports exclude precise coordinates and addresses. Estimated addresses are protected alongside coordinates and are not sent to map tile providers.

## Verification and release state

The earlier isolated GitHub Actions run [47508447033](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47508447033) passed 634 assertions. The current isolated run [47510821920](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47510821920) applied all 34 migration files, passed all 19 database suites (644/644 assertions), all 31 Edge Function tests, and the public browser workflow (1/1). The temporary Supabase stack was stopped. Project A and Project B were not used. Local Mobile tests passed 191/191; Web tests passed 52/52 and its production build completed. The location migrations remain pending for production; no production deployment was performed. The last recorded production check found one active `qralalay-location-cleanup` job on `*/5 * * * *`; do not change its schedule as part of ordinary client deployment.
