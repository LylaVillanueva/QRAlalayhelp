# QRAlalay Location Summary — Approval Record

**Status: DRAFT — NOT APPROVED. Production retention remains disabled.**

## Proposed policy for decision

For each assistance requester, retain for **90 days per point** only:

1. The accepted initial reported location.
2. The last successfully accepted live-shared location, if one exists.

Keep each point's corresponding estimated address (if resolved) and timestamps. Retain no intermediate GPS updates or movement route. Expiry runs from each point's server receipt; separate history-consent withdrawal deletes the retained points. One-time GPS and optional live-sharing choices remain separate. This is a proposal; 90 days is not approved merely by appearing here.

## Decision details to complete

- **Actual purpose after withdrawal or closure:** ____________________________________
- **Why these two points are needed, and why 90 days rather than a shorter period or no retention:** ____________________________________
- **Lawful basis and controller's rationale:** ____________________________________
- **Confirmed personal information controller organization and its authorized representative:** ____________________________________
- **Controller contact for the notice and privacy requests:** ____________________________________
- **Approved notice/consent version and decision:** ____________________________________
- **Decision:** [ ] Approve 90 days  [ ] Approve ____ days  [ ] Reject  [ ] Defer
- **Controlled record ID / policy version:** ____________________________________

The responsible controller must complete the purpose, lawful-basis, necessity, transparency, rights, and disposal decisions. The Data Privacy Act requires lawful processing, a specified legitimate purpose, proportionality, clear information including controller identity/contact and storage period, and retention no longer than necessary. It does not automatically justify 90 days. [RA 10173, §§ 11, 12, 16](https://privacy.gov.ph/DATA-PRIVACY-ACT/) · [IRR, Rules 18–19](https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/).

## Required authorization under the current project gate

| Sign-off | Name, authority, decision, actual timestamp/timezone, record reference |
| --- | --- |
| Capstone adviser — existing internal safeguard | ____________________________________ |
| Confirmed controller's authorized representative | ____________________________________ |

The adviser sign-off is an internal project safeguard, not a statutory two-signature requirement. The deployed database currently requires both approval timestamps before `approved` or `enabled`. The simplest current route is to complete these two genuine sign-offs. If the responsible organization formally decides to remove the adviser gate, it must document that governance decision and authorize a tested migration that changes the database constraint. Do not populate the adviser field without that sign-off or bypass the constraint.

## Administrator activation — only after approval

Last read-only verification on 2026-12-07: Project B policy was `pending_review`; duration, version, reference, and both approval timestamps were unset. No historical consent decisions or retained summary points existed. The two-point migration is already applied. No migration or feature change is needed for activation.

An authorized DBA uses the **actual** record values in an authenticated `psql` session. First record the approved decision while keeping runtime retention off. Run `BEGIN` and the `UPDATE` separately, inspect that exactly one returned row matches the signed record, then issue `COMMIT`; otherwise issue `ROLLBACK`:

```sql
BEGIN;
UPDATE qralalay.location_retention_policy
SET status = 'approved',
    policy_version = '<approved policy version>',
    retention_days = 90,
    policy_reference = '<controlled record ID>',
    adviser_approved_at = '<actual adviser timestamp with timezone>'::timestamptz,
    controller_approved_at = '<actual controller timestamp with timezone>'::timestamptz,
    updated_at = clock_timestamp()
WHERE singleton = true AND status = 'pending_review'
RETURNING status, policy_version, retention_days, policy_reference,
          adviser_approved_at, controller_approved_at;
```

After the controller authorizes go-live and confirms the production notice/consent match the signed version, activate in a second transaction. Again inspect the returned row before separately committing; otherwise roll back:

```sql
BEGIN;
UPDATE qralalay.location_retention_policy
SET status = 'enabled', updated_at = clock_timestamp()
WHERE singleton = true
  AND status = 'approved'
  AND policy_reference = '<same controlled record ID>'
RETURNING status, policy_version, retention_days, policy_reference;
```

Do not use CI's synthetic approval values. Do not commit either update if the row count or values differ from the genuine record. `approved` remains runtime-disabled; only `enabled` starts collecting separately consented summaries.

## After activation

Use newly created, clearly synthetic assistance requests. Confirm initial capture; optional live sharing and last-point capture; affirmative historical consent; withdrawal and case closure; retrieval of only initial and last shared points with saved addresses/timestamps; closed-event map; role-scoped authorized access and unauthorized denial; and automatic expiry. Verify the policy response reports the approved version and 90 days. Do not reconstruct previously deleted locations. Keep the signed approval record in the responsible organization's restricted repository, not this public repository.
