# Requirements Traceability Matrix

| Requirement | Primary implementation evidence | Backend evidence | Automated evidence | Acceptance remaining |
|---|---|---|---|---|
| FR-01 OTP and activation | `QRAlalay-Mobile/services/auth.js`, auth screens | Auth/profile and invitation migrations | Mobile auth tests; isolated role tests | Physical email/OTP delivery |
| FR-03 resident patch/photo | `QRAlalay-Mobile/services/supabaseApi.js`, resident screens | `20261126002457`, `20261203180000`, `20261203190000` | Resident/QR DB suite; mobile tests | Device photo permission/storage |
| FR-04 QR issue/export/revoke | QR screens and Edge Function clients | `issue-qr-card`, `export-qr-card`; QR migrations | QR function/DB tests | Print/scan and key recovery |
| FR-06/09 public request/status/cancel | Mobile public web view and `QRAlalay-Web/src` | submit/status/cancel RPCs and functions | Workflow DB, Edge and browser suite | Hosted fictional end-to-end/device |
| FR-07/08 dedupe/no scan escalation | Public request submit code | `20261202180000` and requester functions | Database tests and browser integration | Three-location physical simulation |
| FR-10 requester location session | `QRAlalay-Mobile/components/CaseLocationCard.js`, location services; web public flow | `location-share` v11 and `20261130090000` onward | Location DB/Edge/browser tests | Actual device GPS/stop/resume |
| FR-11/12 history/address/status | Mobile `services/supabaseApi.js`, `utils/locationHistory.js`, `CaseLocationCard`; web `ScanPage` status merge | `20261204110000`, `20261205140000`, `20261205160000`, `20261205170000`, `20261206120000` | CI run #140; saved address pairing/role-scoped reads; Mobile 234 and Website 59 local tests | Authenticated production invocation and physical display/withdrawal acceptance |
| FR-12a optional external address lookup | Public web consent, `location-share`, stored-address display and attribution | `20261206120000`; service-role-only RPCs | Run #140 isolated DB/Edge and mocked browser coverage | Production lookup stays disabled pending privacy/service approval; physical coordinate fallback check |
| FR-13 retention gate | Consent/policy UI and backend migrations | `20261202210000`, `20261202200000`, `20261205160000` | Consent/expiry/disabled-policy assertions | Written adviser/controller approval |
| FR-14/15 guardian | Registration/linking screens and `invite-account` | `20261126012000`, approval/resend functions | Guardian 137-assertion workflow suite in earlier verified CI; current CI aggregate | Physical invitation delivery and access |
| FR-16/17/18/19 workflow | Official/responder/guardian screens | Assignment, observation, report/closure RPCs | Current GHA 774 pgTAP assertions | Physical multi-role acceptance |
| FR-20 notifications | Inbox and registration code | `notification-worker` v4, outbox and scheduled worker | Run #140 includes notification worker Edge tests and database suites | Actual FCM receipt on devices |
| FR-21 exports | Audit/history export services | Scoped audit RPCs | Mobile regression suite | Physical PDF/CSV validation |
| FR-22 localization | Mobile accessibility/i18n and web locales | N/A | Local suites | Human bilingual review on phone |
| FR-23 contact calling | Contact settings and dial links | Barangay contact constraints | Mobile/web regressions | Verify actual Barangay 206 number |
| FR-25 invite/resend without duplicate Auth users | `invite-account`, `resend-guardian-invitation`, shared invitation helper | `20261207170000_invitation_context_and_role_resend.sql`; official-only context/resend RPCs | Run #140: all 43 Edge Function tests and 774 database assertions passed using isolated Supabase and mocked Auth | Production migration/function deployment requires CLI re-authentication; actual delivery needs an authorized test inbox; physical email confirmation/OTP remains pending |
| Website release parity | Vite SPA | Project B backend | 59 local tests and production build passed; production site not rechecked in this snapshot | Deploy matching release after authorization |

### Test evidence references

- GitHub Actions isolated Supabase run [#140](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47833176600), on release-candidate commit `559aca7`: 41 migrations applied in the isolated stack, 774 pgTAP assertions in 23 suites, 43 Edge Function tests, and one browser integration; all passed.
- Local regression suites: Mobile 234/234, Website 59/59, Edge Functions 43/43; the Vite website production build passed.
- CI used fictional database records and mocked Auth/email behavior. No production email was sent and no physical-device acceptance is implied.
- Project B read-only ledger check on 2026-12-07: 40 migrations through `20261207150000`; `20261207170000` is absent from the production ledger. No deployment occurred.
- No physical test is represented as passed by this matrix.
