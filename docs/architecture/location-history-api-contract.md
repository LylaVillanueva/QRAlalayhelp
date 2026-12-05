# Location lifecycle API contract

The deployed location-history contract includes migrations `20261205160000_location_consent_and_readable_addresses.sql` and `20261205170000_case_location_history_status.sql`. The first adds consent-event enforcement and stored estimated addresses, and extends the existing five-minute cleanup command to purge only pre-request consent rows after their 24-hour expiry. The second preserves a coordinate-free accepted-location timestamp and adds an authenticated per-request history-status RPC. Neither creates another schedule. Project B's `submit-assistance-request` v5 and `location-share` v10 functions are active with `verify_jwt=false`. Public capability endpoints remain unauthenticated by JWT and are protected by hashed capabilities, origin rules, rate limits, and service-only database RPC execution.

## Root causes and integrated corrections

- Previously, initial capture and live sharing were coupled, and foreground transitions could restart tracking. Both clients now use one-shot GPS capture for request submission, require a separate post-submission action for live sharing, and wait for an explicit Resume after backgrounding.
- Initial locations are recorded per request session rather than only on the shared incident. A later requester therefore keeps an independent initial point and capability.
- Accepted live updates still replace the operational latest point. Chronological points are appended only when an approved retention policy is enabled and the requester has separately consented. Production history remains disabled; erased points are not reconstructed.
- The location card shows the stored estimated address directly from `list_case_location_history_with_addresses(uuid)` when authorized history is available. The estimate is stored with its matching coordinate and is not sent to map providers.
- `list_case_location_history_status(uuid)` returns a separate coordinate-free status for each request session, including available history, temporary-only data, no location submitted, retention declined, retention expired, evidence deleted, retention withdrawn, retention disabled, and unclassified history. It performs the same same-barangay role/case authorization and invokes the existing audited history path. The mobile client handles failure of this status call separately from failure of the address-history RPC.
- The database compares device capture time and server sequencing before replacing the latest point. Delayed updates cannot overwrite a newer accepted point.

## Public request submission

`submit-assistance-request` accepts optional `deviceCapturedAt` and a native estimated address paired to the initial fix. Optional latitude/longitude and accuracy remain valid; requests without GPS remain supported. The deployed Edge Function calls `create_public_assistance_request_with_consent`, which preserves existing idempotent request/case-deduplication rules and stores the initial fix and estimate separately for each request session only after matching one-time consent. A pre-request history decision is linked to the resulting case and applied only when the enabled policy version still matches.

Submission never starts live location sharing. It returns the request and location capabilities needed for status, cancellation, and later explicit sharing. It does not return coordinates. Do not call `start` from the submission success handler.

## Explicit start, update, stop, and resume

All actions use `location-share` with POST. `start` and `renew` require `explicitConsent: true`; a missing or false value returns `EXPLICIT_CONSENT_REQUIRED`. Show the user a separate action after the assistance request succeeds. Do not start or resume a watcher when a page becomes visible or the app returns to the foreground.

Start request:

```json
{
  "action": "start",
  "locationToken": "<session capability>",
  "explicitConsent": true,
  "retainLastKnown": true
}
```

`retainLastKnown` continues to represent the existing, separate consent for a last-known point until the current 30-minute session expires. It does not enable longer history.

Update request:

```json
{
  "action": "update",
  "locationToken": "<session capability>",
  "updateId": "<stable UUID for this GPS fix>",
  "latitude": 14.61,
  "longitude": 120.98,
  "accuracyMeters": 12,
  "deviceCapturedAt": "2026-12-04T10:00:00.000Z"
}
```

Generate one UUID per point and reuse that UUID for network retries of the same point. The server accepts one point per session every 15 seconds, up to 120 accepted points. An update response includes `accepted`, `sharing`, `duplicate`, `reason`, `updateId`, `sequence`, `serverReceivedAt`, and an optional retry hint. It never returns the coordinate or capability. Machine-readable reasons include `accepted`, `duplicate`, `too_soon`, `session_limit`, `device_timestamp_unavailable`, `out_of_order`, `session_not_found`, `not_started`, `session_stopped`, `session_expired`, `request_cancelled`, `case_closed`, `safety_stopped`, and `retention_withdrawal`. A repeated update ID is acknowledged without replacing its original point. Clients keep sharing active when the server reports `sharing: true`, including on `too_soon`, and retry using the server hint.

The capability-scoped `status` action returns `sharing`, `expiresAt`, `terminatedAt`, and `terminationReason`. It does not return coordinates or resident/request details. Supported termination reasons distinguish manual stop, expiry, request cancellation, case closure, safety stop, retention withdrawal, and other stops. Unknown capabilities return an unavailable state.

Stop request:

```json
{ "action": "stop", "locationToken": "<session capability>" }
```

Resume after a stopped or expired session requires a fresh random location capability, the request capability, and explicit confirmation:

```json
{
  "action": "renew",
  "requestToken": "<request capability>",
  "locationToken": "<new random location capability>",
  "explicitConsent": true
}
```

After renewal succeeds, call `start` with the new location token and explicit confirmation, then create the watcher. Keep the existing foreground-only watcher cleanup. A background-to-foreground transition must show a paused state and wait for the requester to tap Resume.

## Authorized case reads

Continue using `list_case_request_locations(case_id)` for one row per requester, current sharing state, active request count, latest point, accuracy, timestamp, and expiry. Use the authenticated `list_case_location_history_with_addresses(case_id)` for initial and retained chronological evidence with the saved estimate returned beside each point. Call `list_case_location_history_status(case_id)` separately for per-request state when no point rows exist. The history list does not filter records based on active-request count, so authorized retained points remain readable after withdrawal. It returns:

- `record_id`, `update_id`, `request_session_id`, and `location_session_id`.
- `requester_number`, `active_request_count`, `record_type`, and sequence.
- Coordinates, accuracy, device capture time, server receipt time, and source.
- The request-specific manual landmark, saved `estimated_address`, policy version, and expiry where available.
- `record_state`: `initial`, `live`, `stale`, `last_known`, or `historical`.

There is no row for a requester without a location; use `list_case_request_locations` for `unavailable` status. Sort history using `server_received_at`, then sequence and update ID. Device time is descriptive only. Label all bystander points as reported requester locations, not confirmed resident locations. The public assistance-status endpoint separately returns only the booleans `initialLocationSubmitted` and `initialLocationRetained`; it never returns precise coordinates.

The history and status RPCs are restricted to same-barangay officials, assigned responders, and verified linked guardians. Anonymous clients cannot call them. The status RPC returns no coordinates, addresses, credentials, or resident fields. Do not expose either response through public QR profile, request status, cancellation, logs, exports, or map tile requests. Precise coordinates stay out of ordinary Activity Log and general export fields.

## Address display

The requester device may resolve a reported point using its native platform geocoder. Store an accepted estimate only beside its corresponding coordinate. The deployed `list_case_location_history_with_addresses(uuid)` RPC returns it through the same role, case, and barangay checks and view audit as the protected coordinates. Do not send the address to map tile providers or merge it with the manually reported landmark. Show a stored estimate before attempting a new device lookup; never substitute the resident's registered home address.

## Integrated client behavior and verification

- Web uses `navigator.geolocation.getCurrentPosition`; mobile uses Expo one-shot capture. Neither request submission nor a foreground transition starts a watcher.
- Start and Resume are explicit user actions. A stopped or expired session is renewed with a fresh capability before a new watcher starts.
- Requesters and their markers/history are grouped by independent request session. The map shows only server-returned, role-authorized points.
- Isolated GitHub Actions run [47529574261](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47529574261) passed 35 migration applications, 657 database assertions, all 31 Edge Function tests, and 1 browser integration. These are isolated tests; they do not establish a successful authenticated production read or physical-device acceptance.
