# Location evidence retention proposal — pending review

## Status

This is a technical proposal for adviser and responsible personal information controller review. It does not assign a controller, claim legal compliance, or enable production retention. The hosted `qralalay.location_retention_policy` must remain `pending_review` until the capstone adviser and responsible controller approve a written policy and version.

## Proposed 90-day option for review

The project owner proposes retaining eligible, separately consented initial and accepted live location points, including their saved estimated addresses, for 90 days in closed and withdrawn cases. The period runs from each point's server-side eligibility or acceptance time and does not restart when sharing stops, a requester withdraws, or a case closes. This is a proposal only; the controller and adviser must decide whether it is necessary and proportionate, and may select a shorter period or reject it. No production policy is enabled by this document.

## Proposed handling

| Data | Proposed retention | Access and deletion |
| --- | --- | --- |
| Initial reported GPS and each accepted live point | Proposed maximum 90 days per point from server receipt, only with separate affirmative consent and an approved enabled policy version | Same authorized case roles; erase on each point's expiry or separate history-consent withdrawal |
| Manually reported landmark | Keep with the assistance record under the project’s separately reviewed case-record schedule | Same case authorization; never replace it with a resident home address |
| Update idempotency receipts | No longer than the corresponding 30-minute location session | Coordinate-free, capability-free; delete at session expiry |
| Access and deletion audit | Under the separately reviewed non-coordinate audit schedule | Store actor, case, session correlation, action, result, and timestamp only; never coordinates |

The proposed 90-day limit is not an approved production setting. The adviser and confirmed controller must document why this period is needed, assess a shorter period, identify a lawful purpose and applicable basis, specify access and rights handling, and approve disposal. The Data Privacy Act and NPC guidance tie identifiable data retention to necessity; they do not make 90 days automatically appropriate. Do not retain precise coordinates indefinitely.

## Consent, cancellation, and closed cases

The requester first consents to sharing a location for the temporary assistance request. A separate affirmative choice is required for longer chronological retention, shown only when an approved policy version is enabled. Consent applies to that request session and policy version. No historical points are backfilled, and the system does not reconstruct coordinates that were erased earlier.

Stopping live sharing ends new collection. An eligible latest point may remain under the existing temporary 30-minute rule. A case closure ends all live sessions; only evidence already retained under a valid policy version and consent remains until its scheduled expiry. Cancelling a request or closing a case stops collection and removes temporary points. If the requester separately consented to eligible history under an enabled approved policy, points may remain only until their individual expiry or separate history-consent withdrawal, which deletes that request's precise history. Non-coordinate consent and audit records require their own documented schedule.

## Preservation holds and access review

Only an active official in the case's barangay can set or clear a hold. A hold needs a reason and a fixed expiry no more than 365 days away; it does not change the retention policy, grant broader access, or apply to another requester's points. The hold action is audited without coordinates. Review held points before the hold expires and clear unnecessary holds promptly.

Reads remain limited to same-barangay officials, assigned responders, and verified linked guardians through the authenticated history RPC. Access attempts are audited with case and actor metadata. Public QR, public request-status, and cancellation operations never expose retained points. Map tiles receive only ordinary viewport requests; reverse-geocoded addresses remain on the authorized device and are not persisted.

## Expiry and approval gate

The existing five-minute cleanup schedule remains the only location cleanup schedule. It clears temporary session locations and deletes expired historical rows in bounded batches, unless a valid preservation hold remains active. Before production enablement, the policy version, duration, adviser and controller approvals, written reference, consent text, withdrawal wording, closed/withdrawn case handling, and separate audit/consent metadata schedule must be reviewed and entered in the controlled approval record. See [the blank review form](../../security/controlled-location-retention-approval-record.md). For primary references, see [Republic Act No. 10173](https://officialgazette.gov.ph/2012/08/15/republic-act-no-10173/) and [NPC Advisory Opinion No. 2017-024](https://privacy.gov.ph/wp-content/uploads/2022/01/NPC_AdvisoryOpinionNo._2017-024.pdf#page=2). This project record is not legal advice or a finding of compliance.
