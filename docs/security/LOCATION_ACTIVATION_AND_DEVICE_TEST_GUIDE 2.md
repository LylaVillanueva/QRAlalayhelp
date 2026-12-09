# Assistance Location Summary & 90-Day Retention — Activation & Physical-Device Testing Guide

**Status:** Production 90-day **Assistance Location Summary** retention (`qralalay.location_retention_policy`) remains **`pending_review` (disabled)** and production Photon external reverse geocoding (`PHOTON_EXTERNAL_LOOKUP_ENABLED`) remains **disabled** pending documented owner, capstone adviser, and personal-information-controller approval.

This document explains the **exact steps** required to:
1. Deploy the two-point **Location Summary** database migration (`20261207140000_two_point_location_summary.sql`) — including the audited pre-check/minimization procedure if any legacy intermediate rows ever exist.
2. Legitimately activate 90-day **Assistance Location Summary** retention (initial reported location + last shared location only; no movement history) in Supabase Project B (`jmzpqfgbjigbxkuofaae`) after real approvals are signed.
3. Optionally approve and enable server-side Photon reverse geocoding for public website submissions (while Mobile already resolves readable addresses on-device via Android/iOS native geocoding).
4. Physically test all end-to-end Location Summary scenarios on real Android and iOS devices.

---

## 1. Activating 90-Day Historical Location Retention (Section 5 Resolution)

### Why Production History Currently Clears on Withdrawal
`qralalay.location_retention_policy` enforces a database `CHECK` constraint (`20261202210000_policy_gated_historical_location_records.sql`) preventing `status = 'enabled'` unless all five governance fields are populated:
- `policy_version`
- `retention_days` (e.g., `90`)
- `policy_reference` (controlled record ID)
- `adviser_approved_at` (actual timestamp with timezone)
- `controller_approved_at` (actual timestamp with timezone)

No additional database migration is needed to support 90-day retention once migration `20261207090000_location_address_and_withdrawal_history_fixes.sql` is applied; the existing schema, consent collection, withdrawal preservation triggers, and 5-minute expiration cleanup cron (`qralalay-location-cleanup`) already implement the full 90-day lifecycle.

### Exact Steps You Must Complete Before Enabling Production Retention

1. **Confirm the Personal Information Controller:** Formally designate who holds controller responsibility for QRAlalay's Barangay 206 study deployment (e.g., TUP capstone adviser/research lead or designated Barangay 206 office) and document the authority basis under RA 10173.
2. **Complete and Sign [controlled-location-retention-approval-record.md](controlled-location-retention-approval-record.md):**
   - Fill in all 18 review fields (operational/research purpose, lawful basis, necessity/proportionality of 90 days, data scope, English/Filipino notices, consent/audit metadata schedule, backups/disposal, preservation holds, and reassessment schedule).
   - Check the final decision box (**90 days** or an alternate approved duration).
   - Obtain dated signatures/timestamps (with `+08:00` timezone) from:
     1. **Capstone Adviser** (`adviser_approved_at`)
     2. **Confirmed Responsible Personal Information Controller** (`controller_approved_at`)
   - Store the signed PDF/record in your restricted compliance repository (NOT public Git) and assign its controlled identifier (`policy_reference`, e.g., `QRALALAY-LRP-2026-001`) and version (`policy_version`, e.g., `location-history-90d-v1`).
3. **Verify Privacy Notices Match:** Confirm English and Filipino privacy notices in `QRAlalay-Web/src/content/legal.js` and `QRAlalay-Mobile/constants/legalContent.js` accurately disclose the approved retention duration and controller contact.
4. **Verify Pre-Existing Rows & Apply Forward Migration (`20261207140000_two_point_location_summary.sql`):**
   - Take a fresh Project B custom-format backup first.
   - Check whether any pre-existing intermediate rows exist in `qralalay.case_location_history_points` (expected `0` while policy has been `pending_review`):
     ```sql
     select request_session_id,
            count(*) filter (where record_type = 'initial') as initial_rows,
            count(*) filter (where record_type <> 'initial') as non_initial_rows
     from qralalay.case_location_history_points
     group by request_session_id
     having count(*) filter (where record_type = 'initial') > 1
         or count(*) filter (where record_type <> 'initial') > 1;
     ```
   - If the query above returns **any** rows in an environment where historical collection previously ran, do **not** silently delete them — log an authorized minimization action keeping only the oldest `initial` row and newest non-initial row per `request_session_id`, then re-verify `0` rows before applying `20261207140000_two_point_location_summary.sql`.
   - Run `supabase db push --dry-run` to verify pending migrations, then apply with owner approval.
5. **Run the Authorized DBA Activation SQL on Project B (replace placeholders with actual values from the signed record — never copy synthetic test values):**

```sql
update qralalay.location_retention_policy
set status = 'enabled',
    policy_version = 'YOUR_APPROVED_POLICY_VERSION',
    retention_days = 90,
    policy_reference = 'YOUR_CONTROLLED_RECORD_ID',
    adviser_approved_at = 'YYYY-MM-DDTHH:MM:SS+08:00'::timestamptz,
    controller_approved_at = 'YYYY-MM-DDTHH:MM:SS+08:00'::timestamptz,
    updated_at = now()
where singleton = true;

-- Read-back verification:
select singleton, status, policy_version, retention_days, policy_reference, adviser_approved_at, controller_approved_at
from qralalay.location_retention_policy;
```

6. **Verify Forward-Only Behavior:** Once enabled, `location-share` (`action: "policy"`) immediately returns `{ enabled: true, policyVersion, retentionDays: 90 }`, causing both `www.qralalay.app` and `QRAlalay-Mobile` to display the optional historical-retention consent checkbox automatically. Previously erased locations from past requests are never reconstructed.

---

## 2. Readable Address Resolution — Native vs. Optional Photon Configuration

### What Works Immediately Without External Provider Approval
- **Mobile App (Android & iOS):**
  - When a mobile bystander submits GPS or shares live updates (`BystanderPublicWebScreen.js`), the phone's own OS geocoder (`expo-location` `reverseGeocodeAsync` — Android Geocoder / Apple CoreLocation) resolves a readable address (`Street/Road, Barangay, District, City` when returned by the OS) and persists it with the matching point.
  - When an authorized Official, Guardian, or Responder opens `CaseLocationCard.js` on Android/iOS, it loads `list_case_location_history_with_addresses` immediately on mount and also resolves any unaddressed coordinate locally on-device via `reverseGeocodeAsync` (falling back to coordinates if unavailable or if Android foreground permission is not granted).

### Enabling Server-Side Photon Lookup for Public Website Submissions (Requires Explicit Approval)
Because web browsers have no built-in reverse-geocoding API, **website submissions** (`www.qralalay.app`) rely on the server-side Photon Edge Function lookup (which sends coordinates rounded to 4 decimals / ~11 m to `https://photon.komoot.io/reverse`, with no IP, name, QR token, or request credential) to store a server-side address before staff open the mobile app.

To enable Photon after documenting privacy/capacity approval (note: the public Komoot Photon endpoint is a best-effort demo that may throttle heavy usage; for high volume, self-host Photon):
1. Deploy updated `location-share` Edge Function (with fixed PH Barangay + District formatting and consented live-update lookup) and migration `20261207090000`.
2. Set Supabase Project B Edge Function secret:
   - `PHOTON_EXTERNAL_LOOKUP_ENABLED=true`
3. Set Website (Vercel) environment variable and redeploy `QRAlalay-Web`:
   - `VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED=true`
4. Optional Mobile fallback env (EAS / `.env`):
   - `EXPO_PUBLIC_PHOTON_EXTERNAL_LOOKUP_ENABLED=true`

---

## 3. Physical-Device Acceptance Testing Procedure

Use a **synthetic test Recipient** in Barangay 206 (never a real unconsented resident).

1. **Public Website (`www.qralalay.app/scan/<token>`) on Phone Browser:**
   - Tap **Use my current location**, grant GPS, verify coordinates capture without starting live sharing.
   - If 90-day retention is enabled, check the separate **historical retention** box (also test one request with it **unchecked** to verify zero history is stored).
   - Submit the request → confirm request succeeds and initial location shows as submitted.
   - Start live sharing via explicit confirmation → walk 30–50 m or wait 20 s → confirm an accepted update registers.
   - Tap **Stop sharing** → verify collection stops immediately.
   - Tap **Start again / Resume** (tests renewal!) → send one more accepted update.
   - Within the cancellation window, tap **Cancel / Withdraw request** → confirm request withdraws and temporary sharing stops.
2. **Authorized Mobile App (Official / Verified Guardian on Android/iOS):**
   - Open the Recipient's **Profile → Assistance History** and tap the withdrawn request (and a closed request).
   - Confirm `CaseLocationCard` immediately displays (without extra taps):
     - Readable estimated address (e.g., `Street, Barangay 206, Tondo, Manila` when resolved; coordinate fallback if offline/geocoder unavailable).
     - Both **Initial reported location** and **Last shared location** (if different), with timestamps.
     - Working map pins for retained points and working **Get Directions** button opening Google Maps.
     - Request withdrawal / case closure timestamp and **Available until <date>** (when 90-day retention is enabled).
   - Verify a foreign-barangay or unlinked account cannot access the case or its history.
3. **Separate Historical Consent Withdrawal (Bystander):**
   - After withdrawing the request, tap **Withdraw history consent** on the bystander confirmation page.
   - Refresh the case in Mobile → confirm retained location points are immediately erased and status reports consent withdrawn.
4. **Coordinate Fallback Test:**
   - Turn off device geocoder / test on a point with no resolved address (or deny Android foreground location permission on the viewer device) → confirm coordinates, map marker, and **Get Directions** remain fully functional.
