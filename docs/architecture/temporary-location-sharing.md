# Temporary bystander location sharing

## Scope and consent

Location points represent the device of the person requesting assistance. They are not confirmed resident locations. Assistance can be submitted without GPS and with a manually entered landmark.

The initial GPS fix is captured once when the requester explicitly chooses to include it. It is attached to that request's own session and is not a live watcher. Submitting the request does not start continuous sharing. A separate post-submission action must start live sharing. The browser and mobile client must stop local watchers while hidden or backgrounded and must never restart them automatically when the page or app becomes visible again. Resume requires an explicit user action; an ended session requires a newly rotated capability and fresh confirmation.

Location watching remains foreground-only. The existing session expiry is 30 minutes. The server accepts at most one update every 15 seconds and 120 updates per session. A stable update UUID makes retries idempotent; the first accepted point for an ID wins. Server receipt time and sequence define chronological order; device capture time is reported separately and is not treated as authoritative.

## Request and live-session lifecycle

The public assistance request Edge Function calls `create_public_assistance_request_with_location`. That wrapper retains the existing idempotency, active-case deduplication, QR-state validation, ownership credentials, and cancellation rules. It stores an optional initial fix per requester, even when the request joins an existing case. It never starts a location session. Raw QR, request, and location capabilities are hashed before database RPCs and are not stored in the evidence or update-receipt tables.

`location-share` keeps `verify_jwt=false`, Origin restrictions, IP quotas, and capability validation. `start` and `renew` require `explicitConsent: true`. Updates call the server-throttled `record_public_location_update` RPC and return acceptance metadata, not coordinates. Existing clients that omit an update UUID remain accepted through a server-generated UUID, but the client must provide the same UUID on retries to guarantee idempotency.

Stopping sharing ends new collection. A requester cancellation clears only that request's initial, current, receipt, and retained history data. Case closure stops all remaining sessions and clears temporary precise coordinates. The existing scheduled `cleanup_expired_location_shares` job continues to clear expired temporary initial points, latest points, and coordinate-free receipts. It also expires retained history under the existing approved policy and preservation-hold controls.

## Historical location evidence

The short-lived initial point and current latest point are operational session data, available only to a user authorized for that case. Every requester has a separate session identifier. Independent accepted updates are appended to `qralalay.case_location_history_points` only if the historical retention policy is enabled and that requester has explicitly consented to the matching policy version. The production policy remains `pending_review`; the migration does not backfill or reconstruct old coordinates.

Historical evidence includes record and update IDs, request and location session references, sequence, latitude, longitude, accuracy, device capture time where supplied, server receipt time, source, request-specific landmark, policy version, expiry, and an optional reasoned preservation hold. The separate coordinate-free update receipt table contains only update IDs, session and case references, sequence, timestamps, and expiry. Neither table stores capabilities or authentication credentials.

`public.list_case_location_history` is authenticated and role-scoped. It requires same-barangay case access for an official, an assigned responder, or a verified linked guardian. Each read creates a rate-limited audit record with case and actor identifiers, never coordinates. Public QR, request-status, and cancellation endpoints do not read or expose history. Existing current-location and legacy snapshot RPCs remain available for older clients.

Precise history remains unavailable when the policy is disabled. Cancellation, retention withdrawal, expiry, and case permissions continue to control visibility. A cancellation or withdrawal erases only the affected request's precise evidence; non-coordinate case and audit history remains.

## Map, address, and privacy

The mobile case screen uses MapLibre Native (`@maplibre/maplibre-react-native`) with the OpenFreeMap Liberty style. The EAS profiles use `https://tiles.openfreemap.org/styles/liberty`; the public tile service currently requires no account, API key, billing setup, or payment card. Its public service is provided as-is without an availability guarantee. The map displays OpenFreeMap, OpenMapTiles, and OpenStreetMap attribution. Expo Go does not include this native module, so Expo Go displays the location list and directions fallback; the interactive map appears in an EAS/native build.

The map renders authorized requester points on-device. Tile requests reveal the viewing device's network metadata and approximate visible map area to OpenFreeMap; QRAlalay does not add resident names, request identifiers, ownership capabilities, or other credentials to those requests. OpenFreeMap does not receive bystander location updates. If style or tile loading fails, the UI retains the independent location list, live/stale/last-known states, accuracy, timestamps, coordinates, and external directions, with a retry control.

The mobile app uses the device platform's reverse-geocoding service where available. The resolved address is displayed on the authorized user's device only and is not stored by QRAlalay. The historical location card must display an available resolved address before a status label; a manually entered landmark remains visible separately. If address lookup is unavailable, the UI falls back to the reported coordinates and landmark. It must never substitute the resident's home address.

Google Maps is used only when an authorized staff member explicitly taps external Directions. The URL contains only the selected coordinates needed for navigation. No resident identity, request token, request ID, or case details are sent to a map provider.

## Android APK configuration

MapLibre v11 requires React Native's new architecture and a native build; the app uses Expo SDK 57 / React Native 0.86 and explicitly enables the new architecture. The MapLibre Expo config plugin is applied during EAS native builds. The `preview` EAS profile still builds an internal APK and the `production` profile still builds an app bundle. `EXPO_PUBLIC_MAP_STYLE_URL` is restricted to HTTPS OpenFreeMap style URLs and falls back to Liberty if the value is missing or invalid.

No Google Maps SDK key or Google Cloud billing configuration is required to render the interactive map. External Google Maps directions remain available without embedding a Google Maps SDK. The existing Firebase `GOOGLE_SERVICES_JSON`, FCM V1 setup, Expo project, and Android signing credentials are preserved. OpenFreeMap's public instance is free to use without registration or API keys, but is provided as-is and may change or become unavailable; the app's map fallback preserves coordinates and directions. See [OpenFreeMap quick start and attribution](https://openfreemap.org/quick_start/) and its [terms](https://openfreemap.org/tos/).
