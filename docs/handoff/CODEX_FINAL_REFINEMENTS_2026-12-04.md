# Handoff: final functional and visual refinements

All work is in local commits on `release-candidate/20261203`. Nothing has been pushed or deployed.

| Commit | Area |
|---|---|
| `ed24851` | Paginated audit history RPC and escalation logging (migration and pgTAP test) |
| `f1898dc` | Branded dialog system; all native `Alert.alert` calls replaced |
| `25f2950` | Activity Log: complete loading, filters, PDF/CSV export |
| `b886e33` | Care Recipients wording (app and website), "both" category, pastel stat tiles |
| `08cb3e2` | Optional profile photo in Add User |
| `0df9e08` | English and Filipino text for all of the above |

## 1. Database change to deploy (Project B only)

There is one new forward migration. Earlier migrations were not edited. Project B already has every migration up to `20261203190000_record_resident_photo_consent`.

| File | Purpose |
|---|---|
| `QRAlalay-Backend/supabase/migrations/20261204090000_paginated_audit_history_and_escalation_log.sql` | Adds `public.list_audit_history_page(...)`, an `audit_logs.detail` column (max 200 characters), a `(barangay_id, created_at desc, id desc)` index, and the `assistance_case_escalation_audit` trigger. |
| `QRAlalay-Backend/supabase/tests/database/20261204_audit_history_export.test.sql` | 31 checks: access, paging and ordering, date range, subject names, invalid input, barangay isolation, escalation logging. |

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
  - the actor: the signed-in official or responder of the same barangay, or null for system changes
  - the reason, from `set_config('qralalay.escalation_reason', ..., true)` if a workflow sets it; otherwise "Status changed from X to escalated"
- No backfill.
- **Important:** no current workflow sets a case to `escalated`. Escalation by request count was removed in `20261202180000`. The Escalations category in the Activity Log will show 0 until a future workflow escalates a case. This is expected, not a bug.

### Deployment steps

1. Take and archive-validate a fresh protected database dump, as for the previous deployment.
2. Run `supabase db push --dry-run` against Project B. Confirm that it lists **only** `20261204090000_paginated_audit_history_and_escalation_log.sql`.
3. Apply it, then confirm the migration ledger matches all 30 local migrations.
4. Run these read-only checks after deployment:
   - `list_audit_history_page` refuses for anon, guardian, responder and inactive-official sessions.
   - As an active official, page through more than 200 rows and confirm the count matches `select count(*)` for that barangay.
   - The trigger function `qralalay.log_case_escalation` is not directly executable by `anon` or `authenticated`.
5. This is a SQL-only change, so no Edge Function redeploy is needed.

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

Only the public interface strings (`src/i18n.jsx`) and two location notes in `ScanPage.jsx` changed. Legal content (`src/content/legal.js`) is unchanged. Deploy the website through the usual Vercel path when the release is approved.

## 4. Verification (local, 2026-12-04)

- **Mobile (`QRAlalay-Mobile`):** 140/140 `npm test`. New tests cover:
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
- **Database:** all 30 migrations replayed in a local PGlite harness. 490 pgTAP assertions passed, including all 31 new ones.
  - Two pre-existing failures: `20261203_public_contacts_profile_notifications.test.sql` checks 4 and 5. They depend on a Barangay 206 contact fixture that only the hosted/CI seed provides, and they fail the same way without the new migration.
  - **Re-run the full suite in the isolated GitHub Actions Supabase workflow before deploying.**
- **Edge Functions:** not re-run (Deno is not installed here). No function code changed.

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

No push, no migration deployment, no change to Project A, no production data deletion, no draft PR merge, no Expo start, no APK build.
