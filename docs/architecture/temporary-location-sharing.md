# Temporary bystander location sharing

## Scope and consent

The location belongs to the person scanning a QR card; it is not claimed to be the resident's exact position. A request can be submitted with a manual landmark and without location permission. The web and mobile public-request screens require an explicit opt-in before the device location is requested. A visible control allows the bystander to stop sharing, and a later session requires a new capability and fresh consent.

Location watching runs only in the visible website page or while the mobile app is foregrounded. The browser stops its watcher while the tab is hidden; the Expo location watcher is foreground-only. Neither client requests background tracking. Updates are throttled and the UI reports paused, stale, unavailable, and stopped states separately.

## Backend lifecycle and access

The public client uses random request and location capabilities kept separately. The Edge Function hashes each capability before calling a service-only RPC. Renewal rotates the location capability; a stopped capability cannot start or update another session. Only the existing authorized case-detail RPC can return the current location. Case RLS and the existing `can_view_case` authorization remain in force.

Each session expires after 30 minutes. The notification worker calls `cleanup_expired_location_shares`; its next run erases expired live coordinates and one-time QR scan coordinates captured more than 30 minutes ago, while retaining the manually entered landmark and audit events. Manual stop, request cancellation, case closure, and eligible independent safety observations erase live coordinates immediately. Expiration is enforced synchronously on status reads and updates, and the worker performs the scheduled cleanup for inactive sessions. Location sharing does not close or cancel a case. No location history is created; each request has one replaceable latest location row.

The location details RPC reports active, stale, stopped, expired, or unavailable. Case screens poll it every 20 seconds while open. The public client polls its capability status so a server-side stop is reflected even when the device has not moved.

## Map, address, and privacy

The mobile case screen uses MapLibre Native (`@maplibre/maplibre-react-native`) with the OpenFreeMap Liberty style. The EAS profiles use `https://tiles.openfreemap.org/styles/liberty`; this public tile service currently requires no account, API key, billing setup, or payment card. Its public service is provided as-is without an availability guarantee. The map displays OpenFreeMap, OpenMapTiles, and OpenStreetMap attribution. Expo Go does not include this native module, so Expo Go displays the location list and directions fallback; the interactive map appears in an EAS/native build.

The map renders requester points on-device. Tile requests reveal the viewing device's network metadata and approximate visible map area to OpenFreeMap; QRAlalay does not add resident names, request identifiers, ownership capabilities, or other credentials to those requests. Existing location authorization is enforced before a staff screen receives points. If style or tile loading fails, the UI retains the independent location list, live/stale/last-known states, accuracy, timestamps, coordinates, and external directions, with a retry control.

The mobile app uses the device platform's reverse-geocoding service where available. The returned address is displayed on the authorized user's device only and is not stored by QRAlalay. Android reverse geocoding may require foreground location permission; the app does not request an official's own location just to obtain an address, so address lookup may fail on devices without the permission. In that case the UI falls back to the map, coordinates, and any manually entered landmark.

OpenFreeMap receives only ordinary style and tile requests for the map viewport, not the public bystander location updates. The viewport may expose the approximate area displayed to the map tile provider. No resident identity, request token, request ID, or case details are sent to that provider. The app does not send live location updates to OpenFreeMap. Google Maps is used only when an authorized staff member explicitly taps external Directions; that URL contains the selected coordinates, as required for navigation.

## Android APK configuration

MapLibre v11 requires React Native's new architecture and a native build; the app uses Expo SDK 57 / React Native 0.86 and explicitly enables the new architecture. The MapLibre Expo config plugin is applied during EAS native builds. The `preview` EAS profile still builds an internal APK and the `production` profile still builds an app bundle. `EXPO_PUBLIC_MAP_STYLE_URL` is restricted to HTTPS OpenFreeMap style URLs and falls back to Liberty if the value is missing or invalid.

No Google Maps SDK key or Google Cloud billing configuration is required to render the interactive map. External Google Maps directions remain available without embedding a Google Maps SDK. The existing Firebase `GOOGLE_SERVICES_JSON`, FCM V1 setup, Expo project, and Android signing credentials are preserved. OpenFreeMap's public instance is free to use without registration or API keys, but is provided as-is and may change or become unavailable; the app's map fallback preserves coordinates and directions. See [OpenFreeMap quick start and attribution](https://openfreemap.org/quick_start/) and its [terms](https://openfreemap.org/tos/).
