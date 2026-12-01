# Temporary bystander location sharing

## Scope and consent

The location belongs to the person scanning a QR card; it is not claimed to be the resident's exact position. A request can be submitted with a manual landmark and without location permission. The web and mobile public-request screens require an explicit opt-in before the device location is requested. A visible control allows the bystander to stop sharing, and a later session requires a new capability and fresh consent.

Location watching runs only in the visible website page or while the mobile app is foregrounded. The browser stops its watcher while the tab is hidden; the Expo location watcher is foreground-only. Neither client requests background tracking. Updates are throttled and the UI reports paused, stale, unavailable, and stopped states separately.

## Backend lifecycle and access

The public client uses random request and location capabilities kept separately. The Edge Function hashes each capability before calling a service-only RPC. Renewal rotates the location capability; a stopped capability cannot start or update another session. Only the existing authorized case-detail RPC can return the current location. Case RLS and the existing `can_view_case` authorization remain in force.

Each session expires after 30 minutes. The notification worker calls `cleanup_expired_location_shares`; its next run erases expired live coordinates and one-time QR scan coordinates captured more than 30 minutes ago, while retaining the manually entered landmark and audit events. Manual stop, request cancellation, case closure, and eligible independent safety observations erase live coordinates immediately. Expiration is enforced synchronously on status reads and updates, and the worker performs the scheduled cleanup for inactive sessions. Location sharing does not close or cancel a case. No location history is created; each request has one replaceable latest location row.

The location details RPC reports active, stale, stopped, expired, or unavailable. Case screens poll it every 20 seconds while open. The public client polls its capability status so a server-side stop is reflected even when the device has not moved.

## Map, address, and privacy

The mobile case screen uses Expo SDK 57's `react-native-maps`. Expo Go includes the module. The native map renders the latest available point, reports its accuracy and update time, and opens directions in the navigation app. If an address cannot be resolved, the map and coordinates remain available and the submitted landmark is shown separately.

The mobile app uses the device platform's reverse-geocoding service where available. The returned address is displayed on the authorized user's device only and is not stored by QRAlalay. Android reverse geocoding may require foreground location permission; the app does not request an official's own location just to obtain an address, so address lookup may fail on devices without the permission. In that case the UI falls back to the map, coordinates, and any manually entered landmark.

Android native maps and directions use Google Maps. The selected coordinates and visible map area are therefore sent to Google when an authorized user opens the map. The map is shown only in an already authorized case view. No map or geocoding provider receives location updates directly from the public bystander client; those updates go to the QRAlalay Supabase Edge Function. The map provider sees the coordinates displayed by the staff device.

## Android APK configuration

`react-native-maps` works in Expo Go without extra map-key setup. A standalone Android binary needs a Google Maps Platform API key and the Maps SDK for Android enabled. Billing must be enabled on the Google Cloud project. Restrict the key to Android package `app.qralalay.mobile` and the SHA-1 fingerprint of the EAS signing certificate. Set the restricted key as the EAS environment variable `GOOGLE_MAPS_ANDROID_API_KEY`; `app.config.js` injects it into the native map plugin and blocks an Android EAS build if it is absent. The key is part of the client binary, so it is a restricted public key, not a server secret. Set a usage quota and billing alert before enabling maps in a released APK.

This workspace has no map key configured. Expo Go can render the map, but an APK build remains blocked until the restricted key, billing configuration, signing SHA-1, and usage limits are prepared. No key or billing resource was created by this change.
