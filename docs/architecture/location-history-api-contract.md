# Location lifecycle API contract for frontend integration

This contract describes the forward backend changes in migration `20261204110000_location_lifecycle_history_evidence.sql`. Claude can integrate it after the shared frontend components are ready. Existing public capability endpoints remain unauthenticated by JWT and protected by hashed capabilities, origin rules, rate limits, and the service-only database RPC boundary.

## Confirmed causes in the current UI/backend

- Web `ScanPage.jsx` calls `startLocationSharing` from request success when location was selected, so one-time GPS and live tracking are coupled. Its visibility handler also starts the watcher again automatically when the tab becomes visible.
- Mobile `BystanderPublicWeb.js` starts sharing in `submitRequest` and restarts it automatically on foreground `AppState`. Mobile uses Expo's one-shot capture API. The web helper currently simulates one-time capture with `watchPosition` followed by `clearWatch`; replace it with the browser's `getCurrentPosition` API and leave the continuous watcher stopped until the separate action.
- The first request's initial point was stored only on the case row. A later request joining an active case had no per-request initial coordinate. Stopping or the 30-minute cleanup clears the case point, so older requests correctly become unavailable after their temporary window.
- Live updates overwrite the single latest point in `case_location_shares`. The former history table stores at most one consented latest snapshot; because production historical retention is disabled, there are no intermediate records to retrieve and previously erased coordinates cannot be reconstructed.
- The mobile case location card resolves addresses on the authorized device and does not persist them. Its rendering order checks the historical status before the resolved `address`, so it can hide a locally available address behind the status label.

## Public request submission

`submit-assistance-request` accepts the existing request fields plus optional `deviceCapturedAt` as an ISO 8601 timestamp with a timezone. Optional latitude/longitude and accuracy remain valid; requests without GPS remain supported. The Edge Function calls `create_public_assistance_request_with_location`, which applies the existing idempotent request/case-deduplication rules and stores the initial fix separately for each request session.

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

Generate one UUID per point and reuse that UUID for network retries of the same point. The server accepts one point per session every 15 seconds, up to 120 accepted points. A repeated update ID is acknowledged without replacing its original point. An update response includes `accepted`, `sharing`, `duplicate`, `updateId`, `sequence`, `serverReceivedAt`, and an optional retry hint. It never returns the coordinate or capability. Clients should keep sharing active on a throttled response where `sharing` is true.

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

Continue using `list_case_request_locations(case_id)` for one row per requester, current sharing state, active request count, latest point, accuracy, timestamp, and expiry. Use the new authenticated `list_case_location_history(case_id)` for initial and retained chronological evidence. It returns:

- `record_id`, `update_id`, `request_session_id`, and `location_session_id`.
- `requester_number`, `active_request_count`, `record_type`, and sequence.
- Coordinates, accuracy, device capture time, server receipt time, and source.
- The request-specific manual landmark, policy version, and expiry where available.
- `record_state`: `initial`, `live`, `stale`, `last_known`, or `historical`.

There is no row for a requester without a location; use `list_case_request_locations` for `unavailable` status. Sort history using `server_received_at`, then sequence and update ID. Device time is descriptive only. Label all bystander points as reported requester locations, not confirmed resident locations.

The RPC is restricted to same-barangay officials, assigned responders, and verified linked guardians. Anonymous clients cannot call it. Do not expose the response through public QR profile, request status, cancellation, logs, exports, or map tile requests. Precise coordinates stay out of ordinary Activity Log and general export fields.

## Address display

The current authorized mobile device may resolve a displayed point locally when platform geocoding is available. Do not store or send the resolved address to QRAlalay's backend or map tile provider. Keep the manually reported landmark separate. Show a resolved address when present; use an availability label only when no address is available. Never substitute the resident's registered home address.

## Current frontend changes needed

- Web and mobile request success handlers must not call `startLocationSharing`.
- Use one-shot GPS capture (`navigator.geolocation.getCurrentPosition` on web; Expo `getCurrentPositionAsync` on mobile); do not use a watcher for the initial fix.
- Start a watcher only from an explicit post-submission action.
- Clear watchers on hide/background and do not automatically recreate them on visibility/AppState changes.
- Require a fresh confirmation for Resume; renew a stopped/expired capability before starting its new session.
- Display independently keyed requester markers and historical event points without mixing sessions.
- In `CaseLocationCard`, display a locally resolved historical address before a historical status label.
