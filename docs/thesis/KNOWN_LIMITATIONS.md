# Known Limitations and Open Acceptance Items

## Release-blocking acceptance gaps

1. **Authenticated production location history:** The RPCs and grants are present, but this deployment did not perform an authenticated production read for a designated fictional case. Physical history display remains unverified.
2. **Physical acceptance:** No Android device workflow was run for OTP, QR print/scan, GPS/address, multiple requesters, assignments, guardian observation, closure, push, exports, localization, network failure, or unauthorized access.
3. **External address lookup:** Photon processing remains disabled for real participants. Its public demo has no uptime guarantee or fixed request cap and may throttle or ban extensive use. Privacy/service approval and a fit-for-purpose capacity decision are required before enabling it.
4. **Historical retention approval:** Project B remains `pending_review` with no duration or approval evidence. The proposed 90 days is not configured; historical collection must remain disabled.
5. **Push/email delivery:** Automated tests do not prove an actual FCM push or authentication email arrived on the target device/account.
6. **Backups:** The protected 2026-12-06 database archive checksum and listing were verified; a restore rehearsal and fresh Storage object-byte snapshot were not completed.
7. **Release configuration:** QR encryption-key recovery confirmation, EAS/FCM configuration, and verified Barangay 206 contact number remain acceptance items.

## Other limitations

- The system is a capstone prototype and not an official emergency dispatch service.
- The responsible personal information controller and formal legal basis/retention schedule require adviser/controller confirmation; this document makes no formal legal-compliance claim.
- The authenticated production history-loading failure has not been reproduced with an authorized session or physical-device log; its production runtime cause remains unconfirmed. In the current development implementation, a history failure is distinct from empty/declined/expired/deleted states, current authorized points remain visible, and only a sanitized code/status can accompany the user-facing error.
- The development location UI correction is not deployed: the public status refresh now retains local capture detail only while the server confirms temporary availability; the staff card separates live reads from history, and the history disclosure uses compact initial/latest points and whitelisted case events. Re-run the physical history/withdrawal workflow against the accepted mobile build after integration.
- Vercel deployment metadata does not expose a Git SHA. The production website was built from verified local source commit `e42011c`; the served bundle was checked for that release's UI and Project B configuration. The newer location UI changes in this feature branch are not deployed.
- No service-level availability or performance target has been measured under an agreed workload.
- OpenFreeMap tile availability is an external dependency. The app has a map-unavailable fallback; the underlying authorized location records are separate from map rendering.
- No previous deleted coordinates are reconstructed.

## Explicitly disabled or excluded

- Historical precise-location retention remains disabled.
- Public self-registration remains disabled.
- In-App Messaging is outside this release.
- No APK build, PR merge, Project A operation, production record change, account change, or credential rotation was performed in this deployment session.
