# Non-Functional Requirements

This record separates implemented controls from performance or usability targets that have not been measured.

| ID | Requirement | As-built evidence / result |
|---|---|---|
| NFR-01 Security | Deny by default; authorize at database/Edge Function boundaries, not only in UI. | RLS, restricted table grants, scoped RPCs, capability checks, JWT settings, and automated authorization tests exist. |
| NFR-02 Tenant isolation | Prevent cross-barangay reads/writes. | Composite barangay foreign keys and explicit same-barangay checks are used; isolated authorization tests pass. |
| NFR-03 Privacy | Do not disclose precise location, request capability, QR token, or resident-only data in public status/logs/map requests. | Public APIs return restricted fields; history RPCs require authenticated role scope; map receives coordinates but no identity/capability. Automated checks pass. |
| NFR-04 Data minimization | Collect GPS only after an explicit one-time decision; live sharing is a separate, explicit action. | Implemented; browser and database tests cover the consent boundary. Physical wording/behavior review pending. |
| NFR-05 Retention | Stop collection at stop/cancel/closure and erase temporary data under bounded cleanup. Historical retention stays consent- and policy-gated. | Production singleton policy is `pending_review`; retention duration and approval fields are null. 90 days is a proposal only. |
| NFR-06 Auditability | Record material case, consent, guardian, assignment, closure, and history-access events without treating notification delivery as case state. | Audit/events tables and server-side writers exist; automated tests cover critical paths. |
| NFR-07 Integrity | Enforce domain checks, uniqueness, foreign keys, optimistic case versioning, idempotency, and one active assignment. | Constraints and transactional RPCs exist; test suites pass. |
| NFR-08 Availability | Public assistance/status should remain useful when an official app is offline. | Public endpoints are hosted independently; browser integration test passed. No availability SLA or load test is established. |
| NFR-09 Performance | Initial SRS proposed API p95 ≤1 second and essential public page usability ≤5 seconds on representative mobile connectivity. | Not measured under an agreed load/device/network; targets are not guarantees. |
| NFR-10 Accessibility | Support readable text scaling, accessible controls, TalkBack and English/Filipino flows. | Accessibility helpers and labels are in source. No formal WCAG conformance audit or complete device evaluation is recorded. |
| NFR-11 Compatibility | Android application runs through hosted Supabase and does not depend on local Express/Docker/Mac services. | Current source uses hosted Supabase configuration; a standalone release APK has not been built or physically verified. |
| NFR-12 Mapping | Use a no-cost map-tile configuration with attribution and fallback. | MapLibre/OpenFreeMap source implementation and attribution are present; provider availability remains external. |
| NFR-13 Recovery | Maintain protected backup and tested recovery process. | The protected 2026-12-06 Project B custom-format database archive checksum and archive index were verified. No restore rehearsal or fresh Storage object-byte snapshot was performed. |
| NFR-14 Observability | Surface failures without exposing credentials or personal data. | UI has generic failure states and Edge Function structured errors. The location card currently discards history RPC error details, limiting diagnosis. |
| NFR-15 Maintainability | Keep migration history append-only and tests isolated from production. | 36 ordered migrations are applied to Project B; GitHub Actions tests in an isolated local Supabase stack. |

No measured field reliability, research evaluation score, legal compliance result, or real emergency-response outcome is claimed.
