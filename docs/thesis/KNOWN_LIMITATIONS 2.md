# Known Limitations and Open Acceptance Items

## Current deployment and cleanup blockers

1. **Invitation deployment:** The tested migration `20261207170000_invitation_context_and_role_resend.sql` and compatible `invite-account` / `resend-guardian-invitation` functions remain source-only. The local Supabase CLI session has no Management API access token. Authenticate the CLI interactively, then recheck the live ledger, dry run, and function versions before deployment.
2. **Invitation delivery:** No authorized test inbox was provided, so no email was sent and actual SMTP delivery, confirmation, and OTP completion were not verified. `auth.users.invited_at` records an invitation attempt, not successful delivery. The two existing unconfirmed guardian accounts are linked to unclassified resident records; they were not resent or changed.
3. **Protected recovery:** The 2026-12-07 database archive checksum/TOC and separate private Storage object copy were validated. The isolated restore attempt failed because the local PostgreSQL server does not have Supabase's `pg_cron` extension. Obtain a Docker-free isolated PostgreSQL environment with the required Supabase extensions and pass a recovery rehearsal before destructive cleanup.
4. **Cleanup authorization and classification:** The live read-only inventory is now 7 residents and 46 cases, not the prior snapshot. Two explicitly test-labelled residents have 9 closed/cancelled cases; their two QR cards are already revoked. Five other residents with 37 cases remain unclassified, including one in-progress case. No records were deleted. The owner must confirm the exact proposed deletion manifest and classify the unlabelled records before cleanup.
5. **Remaining Auth-backed test-role accounts:** An active test official, responder, and guardian remain in the database. The guardian/responder roles have links or assignments associated with unclassified records. Their deactivation/deletion must be explicitly included in the cleanup decision after operational dependencies are resolved. The designated official profile and confirmed Auth account remain active.

## Release acceptance still open

- Physical Android acceptance across authentication, registration, QR issue/print/scan/revocation, public assistance, multiple requesters, location, assignments, guardian observations, reports, closure, history, notifications, exports, localization, network failure, and authorization.
- Actual FCM push delivery and authentication email/OTP delivery.
- Final APK build/signing and distribution acceptance; no APK build was performed for this snapshot.
- Successful protected database and Storage recovery test.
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
- No account, profile, resident, case, QR card, contact, Storage object, SMTP setting, secret, migration, production function, or website was modified in this preparation snapshot.
- Draft PR remains unmerged.
