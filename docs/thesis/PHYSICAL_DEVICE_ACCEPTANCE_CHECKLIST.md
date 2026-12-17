# Physical Device Acceptance Checklist

**Execution status at creation:** Not run.
**Tester / device / Android version / app build / network / date:** Complete before execution.
Record each result as Pass, Fail, Blocked, or Not run. A result is not Pass without a dated observation and privacy-safe evidence reference.

| ID | Workflow and acceptance steps | Result | Evidence / notes |
|---|---|---|---|
| PHT-01 | Receive email OTP for an authorized account; enter correct OTP; confirm expected role screen. | Not run | |
| PHT-02 | Enter incorrect/expired OTP; confirm no session and usable retry path. | Not run | |
| PHT-03 | Sign out and sign back in by OTP; confirm role and account state persist. | Not run | |
| PHT-04 | Attempt access as inactive/unconfirmed account; verify server denial and no resident data. | Not run | |
| PHT-05 | Authorized official registers a fictional/approved recipient profile; required fields and Barangay 206 scope persist. | Not run | |
| PHT-06 | Add resident profile photo with explicit authority/consent; deny photo permission and verify safe fallback. | Not run | |
| PHT-07 | Reopen profile; verify image and consent/status are retrieved correctly without broad data exposure. | Not run | |
| PHT-08 | Issue QR card; verify correct resident/card pairing and print/PDF legibility. Do not use a real resident card for test evidence. | Not run | |
| PHT-09 | Scan active fictional QR; verify only approved public fields appear before assistance submission. | Not run | |
| PHT-10 | Re-export an eligible new QR; verify same token/card identity and no unintended rotation. | Not run | |
| PHT-11 | Replace/revoke a QR; verify old printed token no longer resolves resident data. | Not run | |
| PHT-12 | Scan QR then abandon; confirm no assistance request, GPS capture, live watcher, or escalation occurs. | Not run | |
| PHT-13 | Submit assistance without GPS; confirm durable confirmation and public ownership status. | Not run | |
| PHT-14 | Submit with one-time GPS declined; confirm request succeeds and no coordinates are submitted. | Not run | |
| PHT-15 | Submit with one-time GPS allowed and no live sharing; verify server acceptance, then confirm the authorized active case shows the unexpired initial point even while historical retention is disabled. Verify estimate only if a separately approved provider is enabled; production Photon lookup is off. | Not run | |
| PHT-16 | Retry a submission after a simulated timeout; confirm idempotent result and no duplicate requester session. | Not run | |
| PHT-17 | Three fictional bystanders submit for the same resident from distinct simulated locations; each receives an independent ownership capability. | Not run | |
| PHT-18 | Verify scanning/additional requester alone does not escalate urgency; official escalation requires recorded reason/oversight. | Not run | |
| PHT-19 | Start live sharing only after explicit action; verify visible sharing state and update time. | Not run | |
| PHT-20 | Stop one requester’s live sharing; verify only that session stops and other requesters remain visible. | Not run | |
| PHT-21 | Verify accuracy, saved address, timestamps, separate map markers, marker selection, and directions to selected marker. | Not run | |
| PHT-22 | Disable map tiles/network; verify map-unavailable fallback without losing authorized location detail. | Not run | |
| PHT-23 | Withdraw one of multiple requests; verify remaining requests/case stay active as required and only the withdrawing session terminates. | Not run | |
| PHT-24 | Cancel final eligible requester within allowed period; verify cancellation status, case outcome, history access, and location termination. | Not run | |
| PHT-25 | Official assigns responder; responder sees only assigned case and accepts it. | Not run | |
| PHT-26 | Responder declines assignment; verify state and authorized official history. | Not run | |
| PHT-27 | Reassign an active responder; confirm reason is required and recorded. | Not run | |
| PHT-28 | Verified guardian records a safety observation with basis; pending/unlinked guardian is denied. | Not run | |
| PHT-29 | Responder submits assistance report; verify non-assigned responder cannot submit or read it. | Not run | |
| PHT-30 | Official reviews report and closes with reason/outcome; responder/guardian cannot close. | Not run | |
| PHT-31 | Reopen assistance history; verify authorized case events and outcomes, including closed/withdrawn cases. Confirm that history shows only server-returned points/events and no fabricated initial point. | Not run | |
| PHT-32 | For a fictional case (including closed and withdrawn cases), open **Location Summary** in Request Details and Recipient Assistance History; verify at most 2 points per requester (Initial reported location and Last shared location when live sharing occurred; only 1 point if no live sharing; no duplicate display when both match; zero intermediate GPS updates), readable address or coordinate fallback, **View on Map**, real expiry only when returned, and sanitized error code if a read fails. | Not run | |
| PHT-33 | Verify Location Summary status text accurately distinguishes no location, declined, withdrawn, deleted, expired, disabled (off while privacy policy is under review), available, and API failure — and verify bilingual English/Filipino consent text states that only initial and last shared locations are retained and movement history is not stored. | Not run | |
| PHT-34 | Receive an actual push on authorized test device; verify no sensitive content on lock screen beyond approved minimal text. | Not run | Owner reported one notification received on a device on 2026-12-17; device role/build and lock-screen content were not recorded, so acceptance remains unverified. |
| PHT-35 | Open Activity Log; verify role scope and no raw credentials/private coordinates in ordinary rows. | Not run | |
| PHT-36 | Export PDF and CSV; verify contents, date range, privacy scope, and successful opening. | Not run | |
| PHT-37 | Complete essential English flow and check labels, consent, errors, and navigation. | Not run | |
| PHT-38 | Complete essential Filipino flow; review translation clarity with a fluent reviewer. | Not run | |
| PHT-39 | Simulate offline, slow network, app background/foreground, and retry; verify truthful pending/error states and no automatic location restart. | Not run | |
| PHT-40 | Try another barangay’s case, another requester’s capability, and unauthorized RPC/action; verify server rejection. | Not run | |
| PHT-41 | Use senior-friendly text scaling and TalkBack through primary assistance and official workflows. | Not run | |
| PHT-42 | Call Barangay contact and emergency shortcut; verify displayed contact is the approved current number. | Not run | |
| PHT-43 | With production address lookup off, verify its unavailable notice, successful request submission, and coordinate/landmark fallback without a Photon request. | Not run | |
| PHT-44 | With explicit authorization and a designated test inbox, invite one test account; verify actual receipt. Resend the same unconfirmed account and verify the same Auth/profile account is reused, then complete email confirmation and OTP. | Not run | |

## Execution controls

- Use designated fictional or adviser-approved demonstrations only. Do not use actual resident information or real assistance alerts.
- Do not paste OTPs, capability tokens, QR bearer tokens, personal addresses, exact GPS traces, secrets, or unredacted logs into evidence.
- For production APIs, use only test accounts and test residents explicitly authorized for this purpose.
- Do not classify a server error as a consent decision. Record app version, screen, time, sanitized status/code, and whether the same request succeeded from an authorized alternate client.
- Stop and report a security/privacy exposure immediately; do not capture or circulate the exposed record.

## Concise run guide

Record the tester, device, Android version, app build, network, and date before beginning. Run the checklist using a designated synthetic test resident and authorized test accounts. Keep every row **Not run** until its steps are executed on a device and supported by privacy-safe evidence.

| Sequence | Run these checks | Expected result |
|---|---|---|
| 1. Invitation and sign-in | PHT-44, then PHT-01–04. The account owner must authorize the recipient test inbox before an invitation is sent. Test a resend against the same unconfirmed account. | Email receipt is observed in the authorized inbox; resend does not create a second account; confirmation, OTP, role eligibility, and inactive-account denial behave as expected. An API success alone is not proof of delivery. |
| 2. Roles and resident records | PHT-05–12, PHT-25–30, PHT-40. Use the official, a linked guardian, an assigned responder, and an unauthorized test role. | The official can perform barangay-scoped administration; guardian and responder access follows their approved relationship/assignment; cross-scope and unauthorized actions are rejected by the server. QR replacement revokes the old credential. |
| 3. Public request and location | PHT-13–24, PHT-31–33, PHT-43. Test both with GPS declined and with one-time GPS accepted; separately opt into live sharing only when needed. | Requests remain possible without GPS. Initial location is visible only after server acceptance; live updates stop on stop/withdrawal and do not restart automatically. Show only the history allowed by the active policy and actual consent. Production historical retention is disabled; do not activate it for this test. |
| 4. Responder and closure | PHT-25–31. Submit a fictional case, assign and accept it, add the permitted observation/report, then close it as the authorized official. | Assignment, report review, and closure permissions are enforced; case history remains available to authorized roles. Closed/withdrawn location summaries require eligible retained points; do not expect deleted or never-retained points to appear. |
| 5. Notifications and records | PHT-34–36. Use an authorized test device and verify actual FCM delivery; inspect Activity Log, then export PDF and CSV. | Delivery is observed on-device with approved minimal lock-screen content; records and exports stay within the viewer’s role and date scope. |
| 6. Accessibility and resilience | PHT-37–43. Repeat essential screens in English and Filipino, increase text size/use TalkBack, interrupt connectivity, and restore it. | Labels and actions remain understandable, permissions stay enforced, and recovery does not duplicate requests or restart location collection. |

Do not create or modify production accounts, send invitations, or alter historical-retention policy as part of this checklist unless separately authorized. Do not use real assistance records or contact a real response team during testing.
