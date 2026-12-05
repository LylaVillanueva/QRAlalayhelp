# Location evidence retention proposal — pending review

## Status

This is a technical proposal for adviser and responsible personal information controller review. It does not assign a controller, claim legal compliance, or enable production retention. The hosted `qralalay.location_retention_policy` must remain `pending_review` until the capstone adviser and responsible controller approve a written policy and version.

## Recommended handling

| Data | Proposed retention | Access and deletion |
| --- | --- | --- |
| Initial reported GPS and current latest point | Original 30-minute session only | Same-barangay official, assigned responder, or verified linked guardian; clear on expiry, cancellation, withdrawal, or case closure |
| Intermediate accepted updates | Recommend a 30-day maximum from each server receipt, only with separate explicit history consent and an enabled policy version | Same authorized case roles; erase on expiry, cancellation, or withdrawal |
| Manually reported landmark | Keep with the assistance record under the project’s separately reviewed case-record schedule | Same case authorization; never replace it with a resident home address |
| Update idempotency receipts | No longer than the corresponding 30-minute location session | Coordinate-free, capability-free; delete at session expiry |
| Access and deletion audit | Under the separately reviewed non-coordinate audit schedule | Store actor, case, session correlation, action, result, and timestamp only; never coordinates |

The 30-day historical limit is a conservative recommendation for adviser/controller consideration, not an approved production setting. Use the shortest documented period that satisfies the capstone's operational and research needs. Do not retain precise coordinates indefinitely.

## Consent, cancellation, and closed cases

The requester first consents to sharing a location for the temporary assistance request. A separate affirmative choice is required for longer chronological retention, shown only when an approved policy version is enabled. Consent applies to that request session and policy version. No historical points are backfilled, and the system does not reconstruct coordinates that were erased earlier.

Stopping live sharing ends new collection. An eligible latest point may remain under the existing temporary 30-minute rule. A case closure ends all live sessions; only evidence already retained under a valid policy version and consent remains until its scheduled expiry. Cancelling a request or withdrawing history consent immediately deletes that request's precise history, including its initial point, while preserving non-coordinate case and audit records.

## Preservation holds and access review

Only an active official in the case's barangay can set or clear a hold. A hold needs a reason and a fixed expiry no more than 365 days away; it does not change the retention policy, grant broader access, or apply to another requester's points. The hold action is audited without coordinates. Review held points before the hold expires and clear unnecessary holds promptly.

Reads remain limited to same-barangay officials, assigned responders, and verified linked guardians through the authenticated history RPC. Access attempts are audited with case and actor metadata. Public QR, public request-status, and cancellation operations never expose retained points. Map tiles receive only ordinary viewport requests; reverse-geocoded addresses remain on the authorized device and are not persisted.

## Expiry and approval gate

The existing five-minute cleanup schedule remains the only location cleanup schedule. It clears temporary session locations and deletes expired historical rows in bounded batches, unless a valid preservation hold remains active. The policy version, approved duration, adviser approval, controller approval, written reference, consent text, withdrawal wording, case-closure handling, and audit period must all be reviewed before enabling history in production.
