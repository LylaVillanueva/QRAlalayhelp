# Functional Requirements

Statuses describe the current source/deployment evidence: **Implemented** means present in the current source; **Deployed** means the relevant production backend operation exists; **Auto-verified** means covered by automated tests; **Physical pending** means device acceptance is still open.

| ID | Requirement | Status / evidence |
|---|---|---|
| FR-01 | Authenticate authorized accounts with Supabase Auth and email OTP; deny inactive or ineligible profiles. | Implemented; physical OTP acceptance pending |
| FR-02 | Restrict role navigation and data reads to the active official, guardian, responder, or resident profile. | Implemented/deployed; role tests pass |
| FR-03 | Let authorized officials register and edit residents with partial updates, profile photo and consent records. | Implemented/deployed; migration and regression suites pass |
| FR-04 | Issue, re-export, replace, and revoke QR cards without exposing stored bearer tokens. | Implemented/deployed; QR functions require JWT; token/key recovery acceptance remains open |
| FR-05 | Resolve only approved public QR fields for an active card. | Implemented/deployed; resolution function requires JWT for authorized client flow; public QR endpoint returns minimal fields |
| FR-06 | Let an unauthenticated bystander submit an assistance request with optional note, one-time GPS, or manual description. | Implemented/deployed through capability-protected endpoint; public flow tests pass |
| FR-07 | Deduplicate active incidents while preserving an independent requester session and ownership credential per submitted request. | Implemented/deployed; isolated regression tests pass |
| FR-08 | Scanning alone creates no request, GPS capture, or escalation. | Implemented/deployed; database and browser integration coverage |
| FR-09 | Let a requester read or cancel only their request using its capability; enforce eligibility and rate limits server-side. | Implemented/deployed; Edge Function and database tests pass |
| FR-10 | Let each requester explicitly start, update, stop, and renew their own temporary location session, bounded by the current session expiry. | Implemented/deployed; capability, consent, expiry, ordering, and idempotency tests pass |
| FR-11 | Display role-authorized location points, status, accuracy, time, and saved address when the RPC returns them. | Implemented in development branch; current points remain independent of history status; local regressions pass; production/device acceptance pending |
| FR-12 | Return per-request location submission/history states without returning coordinates or addresses. | Implemented/deployed; authorization and classification tests pass |
| FR-12a | Offer separately consented Photon address estimation only when explicitly enabled; persist successful estimates with their point and preserve coordinate fallback when lookup is off or fails. | Migration and service-only RPCs deployed; production flags are off. Isolated tests use fictional/mocked responses; real provider processing and approval remain pending |
| FR-13 | Permit historical location collection only with explicit, version-matched requester consent and an enabled, approved bounded policy. | Implemented; production policy disabled pending documented approval |
| FR-14 | Let officials approve guardian relationships during registration/linking and review historical pending relationships. | Implemented/deployed; migration and authorization tests pass |
| FR-15 | Keep guardian access subject to verified link, active profile, email/account eligibility, and same-barangay scope. | Implemented/deployed; automated authorization tests pass |
| FR-16 | Let officials assign/reassign responders with concurrency and reason rules; responders accept/decline their own assignment. | Implemented/deployed; workflow tests pass |
| FR-17 | Let authorized guardians, responders, and officials record safety observations within their permissions. | Implemented/deployed; workflow/authorization tests pass |
| FR-18 | Require assigned responders to submit a report; require official review before the report is used for official closure. | Implemented/deployed; closure tests pass |
| FR-19 | Let authorized officials close a case with an outcome and reason; retain case/event/audit history. | Implemented/deployed; automated workflow tests pass |
| FR-20 | Notify eligible officials/responders through the outbox and worker without making notification delivery determine case state. | Implemented/deployed; actual device delivery pending |
| FR-21 | Provide notification inbox, activity/audit history, and supported PDF/CSV exports within role scope. | Implemented; export physical acceptance pending |
| FR-22 | Provide English and Filipino interface text for essential flows. | Implemented; translation/device review pending |
| FR-23 | Provide official-maintained verified barangay contacts and native telephone links. | Implemented; Barangay 206 number verification remains open |
| FR-24 | Keep public self-registration disabled; account provisioning is performed by authorized invitation/admin workflows. | Implemented/deployed |
| FR-25 | Allow an authorized official to invite an eligible account or resend confirmation to the same unconfirmed Auth account without duplication; require email confirmation and profile eligibility before access. | Migration `20261207170000` is deployed; `invite-account` v5 and `resend-guardian-invitation` v3 are active with JWT verification enabled. Run #142 passed 43 isolated Edge Function tests and database CI. Real email delivery and OTP acceptance remain pending. |

Detailed role scope is in [User Role Access Matrix](USER_ROLE_ACCESS_MATRIX.md). Exact acceptance evidence and unresolved requirements are in [Requirements Traceability Matrix](REQUIREMENTS_TRACEABILITY_MATRIX.md).
