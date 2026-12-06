# QRAlalay As-Built System Specification

**Evidence snapshot:** 6 December 2026
**Implementation source branch/commit:** `backend/location-consent-retention-20261205` / `b279f176f795ddff58137f50a9d2f4fdf2f84387`
**Repository:** `LylaVillanueva/QRAlalayhelp`
**Classification:** Undergraduate capstone system prototype

## System identity and purpose

QRAlalay is a community assistance and resident reunification capstone system prototype developed by the QRAlalay Student Research Team at the Technological University of the Philippines. Its study context is Barangay 206, Tondo, Manila, Philippines. The system uses QR cards to help bystanders submit assistance requests and coordinate authorized follow-up with officials, guardians, and responders. It is not an official emergency dispatch service and does not replace professional emergency assistance. This document makes no claim that TUP or Barangay 206 operates, owns, or endorses the system.

## As-built boundary

- **Mobile:** React Native / Expo SDK 57 Android application; role-scoped authenticated screens, public QR assistance flow, MapLibre map, and Supabase client.
- **Website:** React/Vite public application; public QR lookup and assistance request/status/cancellation flows.
- **Backend:** Supabase Auth, PostgreSQL, PostgREST RPCs, Row-Level Security, Storage, Edge Functions, scheduled cleanup, and notification outbox/worker.
- **Push:** FCM v1 is integrated through `notification-worker` v4. The repository’s scheduled workflow invokes the worker; actual physical-device delivery is not verified in this snapshot. The independent `qralalay-location-cleanup` database job runs every five minutes.
- **Maps:** MapLibre with OpenFreeMap tiles and attribution; external directions open Google Maps URLs. Google Maps SDK billing is not required by the mobile map implementation.
- **Estimated address lookup:** Photon is separate and optional. Production lookup is disabled: its Supabase flag is absent and the Vercel production build was explicitly built with the Vite flag false. GPS submission and coordinate fallback remain independent; no real participant location was sent to the provider.
- **Data boundary:** Public capabilities support a limited unauthenticated request lifecycle. Case history, resident data, coordinates, and addresses are protected by server-side role, case, and barangay checks.

## Branch and deployment reconciliation

The implementation commit above is pushed to the same-named remote branch. It descends from release-candidate commit `fd0d85223cf5f5f8ff19b4e6c554a0ad7b6deb2b`; the draft pull request remains unmerged. The Vercel production deployment remains the earlier release: Vercel metadata has no Git SHA, and its verified build source was `e42011c`.

Project B (`jmzpqfgbjigbxkuofaae`) has 36 applied migrations through `20261206120000_optional_external_address_lookup.sql`; the production ledger was read back after deployment. The migration dry run contained only this migration, and no seeds or roles were applied.

Production Edge Functions are active. Relevant versions are `submit-assistance-request` v5 (JWT verification disabled; capability protected), `location-share` v11 (JWT verification disabled; capability protected), `public-assistance-status` v5 (JWT verification disabled), `cancel-assistance-request` v5 (JWT verification disabled), `issue-qr-card` v4 (JWT verification enabled), and `export-qr-card` v2 (JWT verification enabled). Vercel deployment `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` is READY and aliases `www.qralalay.app`, which returned HTTP 200. The served bundle contains Project B, not Project A, and the disabled-lookup state and resolver contract from the deployed `e42011c` release. It does not contain the current location UI changes in this source branch. Vercel metadata does not expose a Git SHA; the CLI deployment was built from source commit `e42011c`.

## Location history finding

Production contains `public.list_case_location_history(uuid)`, `public.list_case_location_history_with_addresses(uuid)`, and `public.list_case_location_history_status(uuid)`. Each is executable by `authenticated`, not `anon` or `service_role`. The address RPC delegates to the established audited history path; the status RPC checks the current profile, role, barangay, and case access. The deployed versions are backed by migrations `20261205160000` and `20261205170000`.

The former missing-address-RPC deployment mismatch is corrected. Anonymous invocation was denied, consistent with the grants. Isolated fictional database tests exercise both history RPCs, allowed and denied roles, closed cases, and status classifications. The current development implementation merges eligible current points separately from history, renders concise selected-requester details, and defers audited history reads until the authorized viewer opens the history disclosure. Failures show friendly states and sanitized codes without raw responses. **The previously reported authenticated mobile failure was not reproduced against a signed-in production session or physical-device log:** do not infer a schema-cache cause without a captured sanitized response. These interface corrections are source-only and not yet deployed or physically accepted. See [Known Limitations](KNOWN_LIMITATIONS.md) and [Technical Test Results](TECHNICAL_TEST_RESULTS.md).

## Location retention state

Production retention is `pending_review`; `retention_days`, policy version/reference, adviser approval, and controller approval are unset. The proposed 90-day interval is not enabled. Temporary precise points continue to expire or be erased under current cleanup rules. No deleted coordinate has been reconstructed. See [Location Lifecycle and Privacy](LOCATION_LIFECYCLE_AND_PRIVACY.md).

## External address lookup

Migration `20261206120000_optional_external_address_lookup.sql` is deployed. Its consent and initial-point RPCs are executable only by `service_role`; `anon` and `authenticated` cannot execute them. `PHOTON_EXTERNAL_LOOKUP_ENABLED` is absent, so the Edge Function defaults to no external lookup. The production Vercel build used `VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED=false`; GPS and manual landmark submission remain available. When enabled for isolated fictional tests, the server sends only rounded coordinates after matching explicit consent and an eligible initial point. The public Photon demo has no uptime guarantee or published hard request cap; usage may be throttled or banned. Attribution is displayed for estimates. Real-participant processing is not approved or verified.

## Verification labels

| Claim | Evidence state |
|---|---|
| 36 Project B migrations are applied | Deployed and read-only ledger verified on 2026-12-06 |
| Location-history RPC definitions and grants are deployed | Deployed and read-only verified on 2026-12-06 |
| Consent-gated history/status behavior | Automatically verified in isolated CI fixtures |
| GitHub Actions isolated run | Run #126 on `b279f17`: 36 migrations, 671 database assertions, 36 Edge Function tests, one browser integration; all passed. Run #125 failed only because an exact-text browser locator targeted text within a combined details row; #126 uses a substring locator and passed. |
| Current Mobile suite | 212/212 tests passed locally; development branch UI changes are not physically accepted |
| Current Website suite/build | 56/56 tests passed; local production build passed with address lookup disabled |
| Current Edge Function suite | 36/36 tests passed locally; no function or migration source changed |
| Website production | Vercel `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` READY; custom domain and served bundle verified |
| Physical-device acceptance | Not run; location UX changes need testing in an accepted mobile build |
| Real Photon request | Not run; feature remains disabled pending service/privacy approval |
| Push and email delivery | Not verified by an actual device/delivery receipt here |

This specification is an as-built snapshot, not a promise of legal compliance, service availability, or field performance.
