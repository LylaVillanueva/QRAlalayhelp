# Handoff: final functional and visual refinements

The release candidate is pushed to the approved `QRAlalayhelp` origin on `release-candidate/20261203`; the final feature commit tested was `a559545`. The Activity Log migration is deployed to Project B. PR #1 remains a draft. Production website promotion is waiting on Vercel CLI sign-in.

| Commit | Area |
|---|---|
| `ed24851` | Paginated audit history RPC and escalation logging (migration and pgTAP test) |
| `f1898dc` | Branded dialog system; all native `Alert.alert` calls replaced |
| `25f2950` | Activity Log: complete loading, filters, PDF/CSV export |
| `b886e33` | Care Recipients wording (app and website), "both" category, pastel stat tiles |
| `08cb3e2` | Optional profile photo in Add User |
| `0df9e08` | English and Filipino text for all of the above |
| `9a6646a` | Isolated workflow count, deterministic contact fixture, photo privacy and OTP acknowledgement corrections |
| `a559545` | Escalation actor role attribution and test correction |

## 1. Project B database deployment

Only one new forward migration was applied. Earlier migrations were not edited. Before deployment, the live ledger showed 29 migrations through `20261203190000_record_resident_photo_consent`; the post-deployment ledger shows all 30 local migrations through `20261204090000`.

| File | Purpose |
|---|---|
| `QRAlalay-Backend/supabase/migrations/20261204090000_paginated_audit_history_and_escalation_log.sql` | Adds `public.list_audit_history_page(...)`, an `audit_logs.detail` column (max 200 characters), a `(barangay_id, created_at desc, id desc)` index, and the `assistance_case_escalation_audit` trigger. |
| `QRAlalay-Backend/supabase/tests/database/20261204_audit_history_export.test.sql` | 33 checks: access, paging and ordering, date range, subject names, invalid input, barangay isolation, escalation logging and staff-only actor attribution. |

### The RPC

- Callable only by an active barangay official, and returns only that official's barangay. Granted to `authenticated` only, not to `anon` or `public`.
- Read-only. Uses keyset paging on `(created_at, audit_id)`, newest or oldest first. Page size is 1–500; the app uses 500.
- Returns these columns:
  - `audit_id`, `created_at`, `action`, `target_type`, `target_id`
  - `result`, `detail`
  - `actor_id`, `actor_name`, `actor_role`
  - `subject_name`
- It never returns tokens, QR capabilities, cancellation credentials or coordinates.
- Raises error 22023 when:
  - only one of the two cursor values is given
  - `from` is later than `to`
  - the page size is out of range

### The escalation trigger

- Fires only on a genuine change of `assistance_cases.status` into `escalated`. It writes one `assistance_case.escalated` audit row with:
  - the case
  - the time
  - the actor: the signed-in official or responder of the same barangay, or null for system changes and non-staff profiles
  - the reason, from `set_config('qralalay.escalation_reason', ..., true)` if a workflow sets it; otherwise "Status changed from X to escalated"
- No backfill.
- **Important:** no current workflow sets a case to `escalated`. Escalation by request count was removed in `20261202180000`. The Escalations category in the Activity Log will show 0 until a future workflow escalates a case. This is expected, not a bug.

### Deployment and security verification

- A new custom-format Project B backup was stored outside Git and cloud-synchronized folders with mode 600. `pg_restore --list` validated 871 archive entries. This is archive validation, not a full restore test.
- The Supabase CLI dry run listed only `20261204090000_paginated_audit_history_and_escalation_log.sql`; that migration was applied once.
- The remote ledger now has 30 migrations, through `20261204090000`.
- Hosted ACL checks: `anon` cannot execute the RPC, `authenticated` can invoke it (then the function enforces active-official role), and neither `anon` nor `authenticated` can execute the trigger function.
- Hosted catalog checks confirmed `SECURITY DEFINER`, empty `search_path`, the audit `detail` column, trigger and paging index.
- Isolated tests passed official, guardian, responder, inactive-official and barangay-scope cases. An authenticated official session was not used to export live resident data.
- SQL-only change; no Edge Function redeploy was required.

## 2. Mobile app

- **New dependency:** `expo-file-system ~57.0.7`. It was already present as a transitive dependency and is now declared explicitly. Used with `expo-print` and `expo-sharing`, which were already installed.
- **Export files:**
  - Written under the app cache folder `activity-exports/`.
  - The folder is cleared before each export and each time the Activity Log screen opens.
  - Files are shared through the system share sheet and contain a confidentiality notice.
  - Nothing is sent to a paid or third-party service.
- **Activity Log export:**
  - The displayed matching-record count and the exported count come from the same complete, fully paged set.
  - A failed page fails the whole export with an error dialog; there are no partial files.
  - CSV cells beginning with `= + - @`, a tab or a carriage return are prefixed with `'`.
- **Dialogs:**
  - Every `Alert.alert` has been replaced. OS permission prompts and the native phone dialer are unchanged.
  - Destructive confirm buttons are red/coral, even under the yellow warning illustration.
  - Progress and critical dialogs do not auto-dismiss or close on Android back.
- **Care Recipients:**
  - Display wording only. Database tables, columns, API routes, role keys, audit action names and IDs still say `resident`.
  - New stored category value: `Senior Citizen and Person with Disability`. `resident_category` is free text, so no DB change is needed. Such a person counts once in the total and appears in both the Seniors and PWD tiles. Eligibility is unchanged.
- **Add User photo:**
  - Optional, for officials, responders and guardians. Care recipient photos stay mandatory.
  - Uses the existing `set_profile_photo_path` path; no backend change is needed.
  - The account is created once. After that, the button only retries the photo for the same account ID. "Finish without photo" shows the normal invitation notice.

### Known remaining English text from the server

`supabase/functions/_shared/http.ts` still returns "Please add a resident photo to continue." The app replaces it with its own translated text based on the error code, so users do not see it. Changing it would require an Edge Function redeploy, so it was left unchanged.

## 3. Website

The public interface strings and two location notes changed. The mobile and website privacy pages now describe private photo visibility consistently, and the OTP acknowledgement no longer promises delivery or reveals account existence. Website tests and the production build pass. The Vercel preview check passed for the release candidate. The production website has not yet been promoted; Vercel CLI authentication is required.

## 4. Verification (local, 2026-12-04)

- **Mobile (`QRAlalay-Mobile`):** 142/142 `npm test`. New tests cover:
  - exports of more than 200 records
  - failed pages
  - combined filters with zero-count categories
  - date ranges
  - CSV formula safety
  - PDF pages
  - dialog ordering, de-duplication, callbacks and Android back
  - Add User single creation and photo retry
  - overlapping senior/PWD counts
  - tiles
  - no remaining `Alert.alert` calls
- **Translations:** 1,118 keys in both English and Filipino. Every `{placeholder}` matches between the two languages.
- **Website (`QRAlalay-Web`):** 24/24 tests and `npm run build` pass.
- **Backend Node (`QRAlalay-Backend`):** 41/41 with `NODE_ENV=test npm test`. Without `NODE_ENV`, the suite stops at the config guard; that is not a code failure.
- **Database and Edge Functions:** GitHub Actions run [47199001792](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47199001792) replayed all 30 migrations in its disposable Supabase stack; all 17 suites (494 pgTAP assertions) and all 17 Edge Function tests passed. The test fixture owns its Barangay 206 row and rolls back; no hosted production data was used.

## 5. Still needs a physical device

Expo was not started and no APK was built. Please check on a real Android phone (and iOS if available):

1. Activity Log:
   - Export a PDF and a CSV of more than 200 records, through the share sheet, to Files, Gmail and Drive.
   - The PDF should show the logo, "Page X of Y" and the confidential footer.
   - The CSV should open in Sheets/Excel with Filipino characters intact.
2. If Android refuses to share the PDF from the cache, the app falls back to the print dialog (cancelling the share sheet does not trigger it).
3. Dialogs with TalkBack: focus starts on the title; Android back runs Cancel and does not close progress dialogs; text is readable at the largest font size.
4. Add User:
   - Camera and gallery permissions, preview, retake and replace.
   - Upload failure while offline, then "Try again" after reconnecting: there should be only one account and one invitation.
5. Care Recipients screen:
   - The tiles and the "counted in both" note with a person registered as Senior Citizen and PWD.
   - Long Filipino labels fit on small screens.

## Not done, by instruction

No Project A changes, production data cleanup, draft PR merge, Expo start or APK build. The official Auth account is email-confirmed but its profile is inactive; the designated responder account is not present. One existing active official remains. No invitation was resent and no account was created by this deployment. Production cleanup remains blocked until onboarding is complete and the photo recovery requirement is resolved.
