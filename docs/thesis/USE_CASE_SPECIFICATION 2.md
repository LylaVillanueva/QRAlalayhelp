# Use Case Specification

## UC-01 — Public QR assistance request

**Actor:** Bystander. **Precondition:** QR resolves to an active, approved card.
**Flow:** scan/open QR → view minimal approved information → review assistance/location disclosures → optionally consent to one-time GPS → submit once → receive request ownership capability → view status or cancel within server eligibility.
**Rules:** scanning alone does not submit, capture location, start live sharing, or escalate. Idempotency and rate limiting are server-side. GPS can be declined. A bystander location is not represented as a confirmed resident location.

## UC-02 — Optional live location

**Actor:** Requester holding the location capability. **Precondition:** valid active request and location session.
**Flow:** user explicitly chooses Start → consent validated → server validates start → client watches only while allowed → each accepted update has a stable update ID → user chooses Stop or the session expires.
**Rules:** no automatic watcher on submit or app foreground; session is per requester, expires within its configured window, and is stopped by cancellation, case closure, safety stop, expiry, or retention withdrawal. A retry of the same update ID does not append a duplicate.

## UC-03 — Official resident and guardian management

**Actor:** Active official. **Precondition:** official profile is active and scoped to the same barangay.
**Flow:** create/update resident → preserve omitted fields on patch → record photo/consent fields where applicable → select an eligible existing guardian or invite a new one → explicitly confirm relationship → backend records approving official/time → guardian completes email/account activation separately.
**Alternative:** review a historical pending link; approval updates the existing relationship rather than inserting a duplicate.
**Rules:** same-barangay foreign keys/authorization apply. Invitation does not equal identity verification or account activation.

## UC-04 — Responder assignment and acceptance

**Actor:** Official and responder. **Precondition:** active case and eligible profiles in same barangay.
**Flow:** official assigns responder → responder sees assigned case and accepts or declines → accepted responder records permitted observations and report → official reviews report and closes with reason/outcome.
**Rules:** one pending/accepted assignment at a time; replacing an active assignment requires a reason; responder cannot close the case.

## UC-05 — Guardian safety observation

**Actor:** Verified guardian. **Precondition:** active eligible guardian link and authorized case.
**Flow:** guardian records safe/not-safe/unable-to-verify with basis and optional note → server records observer and time → official reviews combined evidence.
**Rules:** observation is evidence, not automatic closure or dispatch.

## UC-06 — Case closure

**Actor:** Authorized official. **Precondition:** case available for closure and required review/report state satisfied.
**Flow:** review observations, assignment/report and history → supply closure reason/outcome → server validates case version and authorization → case becomes closed and event/audit are retained.
**Rules:** only the approved workflow changes official case status; safety or requester count alone does not mark a resident safe.

An authorized official may reopen a closed case only with a nonblank reason and the expected case version; reopening returns it to `in_progress` and records event/audit history.

## UC-07 — Authorized location history read

**Actor:** Same-barangay official, verified linked guardian, or responder permitted for the case. **Precondition:** authenticated account and role/case authorization.
**Flow:** mobile requests current per-request locations, address-bearing history, and coordinate-free status → server validates role and scope → response includes only allowed points/status → UI groups by requester and shows stored estimate, timestamp, accuracy, map point, or fallback.
**Alternative:** no location, declined consent, expiry, deletion, or disabled retention gets a distinct status; RPC failure is shown as a data-fetch error.
**Current acceptance:** automated tests cover this contract. Authenticated production read and phone UI acceptance remain open.

## UC-08 — Notifications and history

**Actors:** Authorized account. **Flow:** retrieve own inbox/audit scope → view or mark read → use supported exports. Worker delivery is asynchronous and does not alter case state.
**Current acceptance:** implementation/tests exist; actual notification delivery and physical PDF/CSV behavior remain acceptance items.
