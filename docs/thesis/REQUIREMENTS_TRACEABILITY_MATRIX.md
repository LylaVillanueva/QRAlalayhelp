# Requirements Traceability Matrix

| Requirement | Primary implementation evidence | Backend evidence | Automated evidence | Acceptance remaining |
|---|---|---|---|---|
| FR-01 OTP and activation | `QRAlalay-Mobile/services/auth.js`, auth screens | Auth/profile and invitation migrations | Mobile auth tests; isolated role tests | Physical email/OTP delivery |
| FR-03 resident patch/photo | `QRAlalay-Mobile/services/supabaseApi.js`, resident screens | `20261126002457`, `20261203180000`, `20261203190000` | Resident/QR DB suite; mobile tests | Device photo permission/storage |
| FR-04 QR issue/export/revoke | QR screens and Edge Function clients | `issue-qr-card`, `export-qr-card`; QR migrations | QR function/DB tests | Print/scan and key recovery |
| FR-06/09 public request/status/cancel | Mobile public web view and `QRAlalay-Web/src` | submit/status/cancel RPCs and functions | Workflow DB, Edge and browser suite | Hosted fictional end-to-end/device |
| FR-07/08 dedupe/no scan escalation | Public request submit code | `20261202180000` and requester functions | Database tests and browser integration | Three-location physical simulation |
| FR-10 requester location session | `QRAlalay-Mobile/components/CaseLocationCard.js`, location services; web public flow | `location-share` v11 and `20261130090000` onward | Location DB/Edge/browser tests | Actual device GPS/stop/resume |
| FR-11/12 history/address/status | Mobile `services/supabaseApi.js`, `utils/locationHistory.js`, `CaseLocationCard`; web `ScanPage` status merge | `20261204110000`, `20261205140000`, `20261205160000`, `20261205170000`, `20261206120000` | CI run #126; saved address pairing/role-scoped reads; local Mobile 212, Web 56, Edge 36 | Authenticated production invocation and physical display/withdrawal acceptance |
| FR-12a optional external address lookup | Public web consent, `location-share`, stored-address display and attribution | `20261206120000`; service-role-only RPCs | 36 Edge tests; isolated DB and mocked browser response | Production lookup stays disabled pending privacy/service approval; physical coordinate fallback check |
| FR-13 retention gate | Consent/policy UI and backend migrations | `20261202210000`, `20261202200000`, `20261205160000` | Consent/expiry/disabled-policy assertions | Written adviser/controller approval |
| FR-14/15 guardian | Registration/linking screens and `invite-account` | `20261126012000`, approval/resend functions | Guardian 137-assertion workflow suite in earlier verified CI; current CI aggregate | Physical invitation delivery and access |
| FR-16/17/18/19 workflow | Official/responder/guardian screens | Assignment, observation, report/closure RPCs | Current GHA 671 pgTAP assertions | Physical multi-role acceptance |
| FR-20 notifications | Inbox and registration code | `notification-worker` v4, outbox and scheduled worker | 36 Edge Function tests and DB suites | Actual FCM receipt on devices |
| FR-21 exports | Audit/history export services | Scoped audit RPCs | Mobile regression suite | Physical PDF/CSV validation |
| FR-22 localization | Mobile accessibility/i18n and web locales | N/A | Local suites | Human bilingual review on phone |
| FR-23 contact calling | Contact settings and dial links | Barangay contact constraints | Mobile/web regressions | Verify actual Barangay 206 number |
| Website release parity | Vite SPA | Project B backend | Web build and 56 tests | Deploy matching release after authorization |

### Test evidence references

- GitHub Actions isolated Supabase run `47662916820`, run #126, passed on implementation commit `b279f17`: 36 migrations, 671 database assertions, 36 Edge Function tests, and one browser integration.
- Local Mobile suite: 212/212 passed.
- Local Web suite: 56/56 passed; Vite production build passed with external lookup disabled. Production website returned HTTP 200 and uses Project B, not Project A.
- Tests used synthetic address data; none contacted Photon or constituted physical acceptance.
- No physical test is represented as passed by this matrix.
