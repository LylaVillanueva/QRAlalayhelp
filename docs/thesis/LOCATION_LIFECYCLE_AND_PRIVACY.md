# Location Lifecycle and Privacy

## Data types

**Operational location session:** opaque temporary capability, per-requester sharing state, initial point, current/latest point, accuracy/timestamps, estimated address, and session expiry.
**Historical evidence:** initial and accepted intermediate/latest points, with paired saved estimate, only when policy is enabled and the requester separately consents to the active policy version.

The two data classes have different lifecycle and retention rules. A stopped live session does not automatically mean historical consent, and cancelling assistance does not itself mean consent to indefinite retention.

## Collection and consent

1. Show disclosure before a one-time GPS permission/capture: what is collected, purpose, authorized viewers, retention state/period, stop/deletion route.
2. Record an affirmative choice for one-time GPS capture; decline remains a supported request path.
3. Submit assistance explicitly; do not start a live watcher from QR scan or submission success.
4. Offer live sharing as a separate action. Start/resume requires explicit action and a per-request capability.
5. Historical-retention consent is separate. No checkbox is preselected. The currently deployed policy is disabled, so a positive history choice cannot begin collection under a missing/unapproved policy.
6. Show retention/withdrawal disclosure again at stop or request withdrawal. Stopping assistance and withdrawing historical consent are separate decisions.

## Storage and presentation

- Every requester session has its own credentials and location row; one requester cannot overwrite another’s point.
- Initial location is distinct from subsequent accepted live updates.
- Device-estimated address is stored beside the matching point and returned from the protected address-history RPC. Do not substitute a resident home address or send the saved address to a map provider.
- Optional Photon reverse lookup is a separate processing decision, not implied by one-time GPS or live sharing. The server sends at most four-decimal-place coordinates (about 11 m at the equator) only after matching explicit lookup consent and an eligible accepted initial point. A successful estimate is stored with that point; the bystander-entered landmark remains separate. Lookup failure never blocks assistance and leaves coordinate fallback.
- Production lookup is unavailable: `PHOTON_EXTERNAL_LOOKUP_ENABLED` is absent and the Vercel bundle was built with its lookup flag false. The UI states this in English and Filipino. No real participant location has been sent to Photon. The public demo has no availability guarantee or fixed request cap; usage may be throttled or banned. Real use awaits privacy and service approval and a suitable capacity decision.
- Estimate views display `© OpenStreetMap contributors · Geocoding by Photon`. If the feature is enabled later, the geocoder receives the rounded point and QRAlalay server network address, not a name, resident identity, request token, or bearer capability.
- Provider terms reviewed: [Photon project README](https://github.com/komoot/photon/blob/master/README.md) describes the hosted endpoint as a demo with no availability guarantee and says extensive usage may be throttled or banned; a [maintainer discussion](https://github.com/komoot/photon/discussions/598) says there is no hard usage threshold. The [OpenStreetMap attribution guideline](https://osmfoundation.org/wiki/Attribution_Guidelines) calls for visible OpenStreetMap credit in geocoding applications.
- The mobile card renders server-returned initial/update/latest rows, accuracy, device/server timestamps, and state. If no saved estimate exists, it falls back to coordinates; it does not require new geocoding for historical details.
- Map markers are separate points, not a movement path, and are labeled as requester/bystander reports rather than confirmed resident positions.

## Location screens and current implementation correction

- The public submission flow puts one-time GPS before the optional landmark. Coordinates remain visible as a fallback; the landmark is separate. A location submission succeeds without geocoding.
- After submission, a status refresh can confirm only `initialLocationSubmitted` and `initialLocationRetained`; it does not return the point or address. Mobile and web now preserve locally captured details only while that status confirms the temporary point is still available, and clear the local copy when it is not. Server rejection is never shown as a saved location.
- The authenticated case card keeps the selected requester’s estimated address (or coordinate fallback), separate landmark, state, time, accuracy, map and directions in the primary view. Initial/latest points and the lifecycle timeline are disclosed under Location history. It does not infer an initial point from a latest point or combine requesters.
- Current requester locations are read and refreshed separately from historical evidence. An empty history response or disabled retention state does not suppress a valid point returned by the authorized current-location RPC. History/status RPC reads occur when an authorized viewer opens the disclosure and on explicit refresh/reopen, not on every live-location poll.
- The timeline uses only allowlisted withdrawal/closure/reopen event types and timestamps from the existing case-authorized history RPC. It discards actor IDs, reasons, and unrelated events. Expiry appears only when the server returns an actual policy version and expiry timestamp.
- RPC failures remain distinct from no-location, declined, expired, deleted, or policy-disabled states. User-facing text is concise; any attached error code is sanitized. Raw server messages and capability values are not displayed.
- These UI corrections are implemented on the development branch and are not yet part of the production website deployment or a newly accepted mobile build.

## Termination and deletion

Stop, request withdrawal, case closure, expiry, safety stop, or history-consent withdrawal ends the applicable collection session. Only the affected requester session is terminated on partial cancellation; other eligible requesters remain. On final requester cancellation, the approved cancellation RPC applies current case logic.

Temporary precise coordinates are cleared by the existing lifecycle/cleanup rules. Accepted historical points are bounded by approved per-point expiry and can be deleted on a separate history-consent withdrawal where the policy permits. Non-coordinate audit metadata remains according to its distinct schedule. Deleted coordinates are not reconstructed.

## Production approval status

Project B policy row was checked read-only on 2026-12-06:

- status: `pending_review`
- retention period: null
- policy version/reference: unset
- adviser approval: unset
- responsible-controller approval: unset

The proposed 90 days remains unapproved. Do not configure it until the controlled approval record is completed, responsible controller is confirmed, purpose/lawful basis/necessity and rights handling are documented, and the approved notice/version matches production.

## History RPCs and UI states

- `list_case_location_history_with_addresses(uuid)`: authenticated, authorized, audited rows; includes stored point, timestamp, accuracy, and estimate.
- `list_case_location_history_status(uuid)`: authenticated, authorized, coordinate-free per-request status/submission marker.
- Both deny `anon` and `service_role`; the RPC body checks active profile, role, same barangay, and case access.
- The new `record_public_location_consent_decision(...)` and `get_public_initial_address_lookup_point(text)` RPCs from migration `20261206120000` are executable only by `service_role`; production SQL confirmed execution is denied to `anon` and `authenticated`.
- Supported semantic states include history available, temporary location available, no location submitted, retention declined, retention withdrawn, evidence deleted, retention expired, retention disabled, and unclassified/unknown.
- RPC/network/authorization failure is an API failure, not proof of declined consent or missing history. The current mobile implementation keeps eligible current points separate from the history error, distinguishes unauthorized from retrieval failure, and shows only a sanitized code/status; it excludes raw response details. Authenticated device reproduction remains required.

## Verification boundary

Automated isolated tests use fictional data to check accepted/declined consent, address pairing, history/status RPC privileges, authorization, closed-case reads, expiry/deletion labels, and disabled policy. CI run #126 passed 671 database assertions, 36 Edge Function tests, and one browser integration. Browser and Edge tests use synthetic/mocked responses; neither contacts Photon. The deployed website and Project B URL were verified separately. No authenticated production case or physical device was used for this acceptance snapshot. Production historical retention remains off; previously erased history is not recoverable by this feature.
