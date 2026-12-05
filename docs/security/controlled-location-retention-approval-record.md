# Controlled location-retention approval record

**Status: DRAFT — NOT APPROVED — NOT AUTHORITY TO ENABLE PRODUCTION RETENTION**

This is a blank review form, not evidence of approval. Store the completed and signed record in the organization's restricted privacy/compliance repository, not in the public GitHub repository. Do not enable `qralalay.location_retention_policy` until every required decision and approval below is completed and verified.

## Proposed decision for review

The project owner proposes a maximum of **90 days per eligible location point** for historical coordinates and their paired estimated addresses, including eligible points from closed and withdrawn assistance requests. The period would run from the server-side acceptance time for each point and would not restart at stop, withdrawal, or closure. This proposal is not a legal conclusion or a default. The adviser and confirmed responsible controller may approve a shorter period, require a different design, or reject retention.

Applicable retention should be justified by necessity, legitimate purpose, proportionality, a defined disposal process, and the circumstances of this project. Republic Act No. 10173 requires identifiable information not to be kept longer than necessary for its purposes, subject to the Act's stated exceptions. NPC Advisory Opinion No. 2017-024 explains that the Act does not set one universal retention duration. These references do not establish that 90 days is appropriate for QRAlalay. See [Republic Act No. 10173](https://officialgazette.gov.ph/2012/08/15/republic-act-no-10173/) and [NPC Advisory Opinion No. 2017-024](https://privacy.gov.ph/wp-content/uploads/2022/01/NPC_AdvisoryOpinionNo._2017-024.pdf#page=2).

## Required review fields

Complete every field. Use `Not applicable` only with an explanation. Attach supporting material by controlled record identifier; do not attach resident or bystander coordinates to this form.

| Field | Decision/evidence (complete by reviewer) |
| --- | --- |
| Controlled record ID and policy version | **To be assigned by the records owner** |
| Confirmed responsible personal information controller and authority to decide | **Unconfirmed — enter name/organization, role, basis of responsibility, and evidence** |
| Capstone adviser and review authority | **To be completed** |
| Specific operational/research purpose for retaining historical location points in closed or withdrawn cases | **To be completed; explain why case status alone does not meet the purpose** |
| Applicable lawful processing basis and adviser/controller rationale | **To be determined and documented by the responsible reviewer; do not assume consent alone resolves every requirement** |
| Necessity and proportionality analysis | **To be completed; compare 90 days with shorter periods and no historical retention** |
| Exact data in scope | **Confirm or revise:** initial GPS, each accepted live point, accuracy, timestamps, source, and paired estimated address; exclude rejected points and unconsented sessions |
| Data-subject groups and notice coverage | **To be completed** |
| Access roles, case/barangay limits, auditing, and access review cadence | **To be completed** |
| Separate consent wording/version and proof of affirmative action | **To be reviewed in English and Filipino; no preselected choices** |
| Stop, withdrawal, case closure, history-consent withdrawal, and deletion behavior | **Confirm:** stop collection immediately; no new points after stop/withdrawal/closure; eligible history expires per point or is deleted on separate history-consent withdrawal |
| Retention clock and selected period | **Proposed 90 days per accepted eligible point; approve a value or reject** |
| Consent/audit metadata schedule | **Separate decision required. Do not assume coordinate expiry deletes or authorizes indefinite retention of non-coordinate records.** |
| Backups, subprocessors, exports, caches, and deletion propagation | **To be completed, including copies outside the primary database** |
| Data-subject request and exception handling | **To be completed; identify contact/process and any justified limits** |
| Preservation hold conditions and maximum duration | **To be reviewed; holds must be reasoned, limited, audited, and not used to extend routine retention** |
| Disposal method and verification | **To be completed, including expired rows and any derived/cached copies** |
| Review/reassessment date and triggers | **To be completed; include legal, operational, scope, and incident changes** |

## Decision

Select one after review and provide reasons:

- [ ] Approve the proposed 90-day maximum, with the required fields and safeguards above completed.
- [ ] Approve a different maximum: ______ days per point. Rationale and scope: ____________________
- [ ] Reject historical location retention. Rationale: ____________________
- [ ] Defer pending the following evidence or changes: ____________________

## Actual approvals

| Approver | Name and verified role | Decision and rationale | Signed/recorded at (with timezone) | Evidence reference |
| --- | --- | --- | --- | --- |
| Capstone adviser | **Not completed** | **Not approved** | **Not completed** | **Not completed** |
| Confirmed responsible controller | **Not completed** | **Not approved** | **Not completed** | **Not completed** |
| Authorized database administrator (implementation acknowledgment only) | **Not completed** | **Do not enable until both decisions above are verified** | **Not completed** | **Not completed** |

## Implementation acknowledgment (complete only after approval)

- [ ] Completed record is stored in the restricted repository and its ID/reference is verified.
- [ ] Production notice and consent text match the approved policy version and period.
- [ ] The approved data, clock, expiry, withdrawal, role, audit, backup and deletion behavior is tested.
- [ ] Project B's migration ledger, backup, and deployment review have been verified separately.
- [ ] Production policy values and timestamps are taken from this completed record, not copied from a test fixture.
- [ ] Post-deployment checks confirm policy version, expiry, consent gating, authorized access and deletion.

Until the checkboxes and actual approvals above are complete, production historical retention remains disabled.
