# Known Limitations and Open Acceptance Items

## Current deployment and cleanup state

1. **Invitation delivery:** The invitation migration is deployed; `invite-account` v5 and `resend-guardian-invitation` v3 are active with JWT verification enabled. No authorized test inbox was provided, so no email was sent and actual SMTP delivery, confirmation, and OTP completion were not verified. `auth.users.invited_at` records an invitation attempt, not successful delivery. Existing unconfirmed accounts linked to unclassified records were not resent or changed.
2. **Protected recovery ownership/ACL fidelity:** The protected database and separate Storage copies passed prior isolated data/schema and object-checksum checks, but that restore used `--no-owner` and did not prove exact owner/ACL recovery. On 2026-12-08, a separate schema-only capture recorded Project B owners, explicit grants/revokes, default privileges, role attributes, and memberships for the application, Auth, and Storage schemas, with a protected checksum manifest. Exact replay and authorized/unauthorized privilege comparison remain blocked: the isolated database rejected its configured local credential, and the installed CLI reported no managed stack. No production permissions or data were changed. Managed Supabase role ownership cannot be safely imitated by elevating local roles; use a supported Supabase recovery path for those roles. Do not treat the new metadata capture as a successful restore test.
3. **Cleanup authorization and classification:** The latest read-only inventory is 7 residents and 46 cases. Two resident records are labelled test-only and have 9 closed/cancelled cases; their QR cards were already revoked. Five residents with 37 related cases remain unclassified, including one in-progress case. No records were deleted. The owner must approve the exact deletion manifest and classify all uncertain records before cleanup.
4. **Remaining Auth-backed test-role accounts:** Active test-role accounts remain. Some have links or assignments associated with unclassified records. Their deactivation/deletion must be explicitly included in the cleanup decision after operational dependencies are resolved. The designated official profile and confirmed Auth account remain active.

## Release acceptance still open

- Physical Android acceptance across authentication, registration, QR issue/print/scan/revocation, public assistance, multiple requesters, location, assignments, guardian observations, reports, closure, history, notifications, exports, localization, network failure, and authorization.
- Actual FCM push delivery and authentication email/OTP delivery.
- Final APK build/signing and distribution acceptance; no APK build was performed for this snapshot.
- Exact production backup owner/ACL recovery procedure.
- A working isolated Supabase-compatible connection with platform roles provisioned is required to replay and compare captured owners, grants, default privileges, memberships, and effective authorization.
- Final public-site deployment verification; the last separately recorded Vercel deployment was on 2026-12-06 and was not rechecked here.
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
- No account, profile, resident, case, QR card, contact, production Storage object, SMTP setting, secret, or website was modified in this preparation snapshot. The approved invitation migration and two invitation functions were deployed; no invitation was sent.
- Draft PR remains unmerged.
