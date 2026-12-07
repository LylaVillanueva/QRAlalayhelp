# Supabase Edge Functions

Project B (`jmzpqfgbjigbxkuofaae`) has 11 active functions. The production release status and deployment safeguards are maintained in [`docs/deployment.md`](../../docs/deployment.md).

## Authorization groups

- Public, capability- or rate-limited: `public-qr-view`, `submit-assistance-request`, `public-assistance-status`, `cancel-assistance-request`, and `location-share`.
- Authenticated: `issue-qr-card`, `export-qr-card`, `invite-account`, `resend-guardian-invitation`, and `resolve-resident-qr` (JWT verification enabled). The legacy `resend-guardian-invitation` route also handles authorized resends for pending responder and official accounts.
- Worker-only: `notification-worker` (JWT verification disabled at the gateway; the handler requires the existing `NOTIFICATION_WORKER_SECRET`).

Do not disable JWT verification for authenticated functions. The worker is the sole no-user-JWT exception and must retain secret-header authorization. Public functions must retain their existing capability validation, origin restrictions, rate limits, and ownership checks.

## Current protected secrets

Project B has `QR_CARD_ENCRYPTION_KEY_V1` and `NOTIFICATION_WORKER_SECRET`. Preserve both values; never generate replacements, print values, or commit them. `EXPO_ACCESS_TOKEN` is optional and currently absent. Never bundle a service-role credential in the mobile or website client.

For local function tests, use synthetic values in ignored local configuration only. Do not copy production secrets to local test fixtures.
