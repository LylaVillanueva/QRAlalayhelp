# Known Limitations and Open Acceptance Items

## Current deployment and cleanup state

1. **Invitation delivery:** The invitation migration is deployed; as of 2026-12-09, `invite-account` v7 and `resend-guardian-invitation` v5 are active with JWT verification enabled. They carry the current public APK URL. No authorized test inbox was provided, so no email was sent and actual SMTP delivery, confirmation, and OTP completion were not verified. `auth.users.invited_at` records an invitation attempt, not successful delivery. Existing unconfirmed accounts linked to unclassified records were not resent or changed.
2. **Protected recovery ownership/ACL fidelity:** The protected database and separate Storage copies passed prior isolated data/schema and object-checksum checks, but that restore used `--no-owner` and did not prove exact owner/ACL recovery. On 2026-12-08, a separate schema-only capture recorded Project B owners, explicit grants/revokes, default privileges, role attributes, and memberships for the application, Auth, and Storage schemas, with a protected checksum manifest. Exact replay and authorized/unauthorized privilege comparison remain blocked: the isolated database rejected its configured local credential, and the installed CLI reported no managed stack. No production permissions or data were changed. Managed Supabase role ownership cannot be safely imitated by elevating local roles; use a supported Supabase recovery path for those roles. Do not treat the new metadata capture as a successful restore test.
3. **Cleanup authorization and classification:** The latest read-only inventory is 7 residents and 46 cases. Two resident records are labelled test-only and have 9 closed/cancelled cases; their QR cards were already revoked. Five residents with 37 related cases remain unclassified, including one in-progress case. No records were deleted. The owner must approve the exact deletion manifest and classify all uncertain records before cleanup.
4. **Remaining Auth-backed test-role accounts:** Active test-role accounts remain. Some have links or assignments associated with unclassified records. Their deactivation/deletion must be explicitly included in the cleanup decision after operational dependencies are resolved. The designated official profile and confirmed Auth account remain active.

## Release acceptance still open

- Physical Android acceptance across authentication, registration, QR issue/print/scan/revocation, public assistance, multiple requesters, location, assignments, guardian observations, reports, closure, history, notifications, exports, localization, network failure, and authorization. The owner reported receiving one notification on a device on 2026-12-17; this is limited user-reported evidence and does not complete role-specific acceptance.
- Authentication email receipt, confirmation, and OTP delivery using an authorized test inbox. No email was sent for the current release.
- APK build is complete: version 1.0.2, Android `versionCode` 3, EAS build `d2557915-fa88-4d94-b5a9-93fa1fb1c4d8`. The public artifact is [available here](https://expo.dev/artifacts/eas/1IVT0kVjPLB6kZnHBFYld3zq7YqAcZIVdXvecXqNBbs.apk); download and archive checks passed, while physical installation and full acceptance remain unverified.
- Exact production backup owner/ACL recovery procedure.
- A working isolated Supabase-compatible connection with platform roles provisioned is required to replay and compare captured owners, grants, default privileges, memberships, and effective authorization.
- Physical Android acceptance of the release APK remains open. Vercel production was deployed as `dpl_9ADrAGYhyevr11Qvy9DD8h8uY6jf` on 2026-12-17; the public confirmation route and its Project B/APK bundle references were verified.
- Historical precise-location retention remains disabled until the genuine adviser/controller approval record is complete.
- External Photon reverse geocoding remains disabled for real participants pending privacy and service-capacity approval.

## Other limitations

- The system is a capstone prototype and not an official emergency dispatch service.
- The responsible personal information controller, lawful basis, and formal retention schedule require confirmation; this document makes no legal-compliance claim.
- No service-level availability, performance, load, or field reliability target has been measured under an agreed workload.
- OpenFreeMap availability is an external dependency; the app has a map-unavailable fallback.
- No previously deleted coordinates are reconstructed.

## Explicitly disabled or unchanged

- Historical precise-location retention remains disabled.
- Public self-registration remains disabled.
- In-App Messaging is outside this release.
- Project A was not accessed or modified.
- No account, profile, resident, case, QR card, contact, production Storage object, or backend secret was modified for the 2026-12-17 APK release. Only the two invitation function versions and public website bundle were updated to provide the current APK link. SMTP settings and Auth templates remain unchanged; no invitation was sent.
- Draft PR remains unmerged.

## Current release snapshot — 2026-12-17

The Android 1.0.2 build and release verification are recorded in [the dated release report](../release/release-candidate-2026-12-17.md). Current Project B invitation function versions are `invite-account` v9 and `resend-guardian-invitation` v7, both with JWT verification enabled. Automated regression suites passed: Mobile 258, Website 68 plus production build, and Edge Functions 49. The manual notification run had provider acceptance for three tickets and 47 awaiting receipt; the owner reported one device notification received. That observation does not establish full FCM delivery across roles. The APK has not yet completed physical application acceptance.
