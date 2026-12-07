# QRAlalay — 90-Day Historical Assistance Location Retention Approval Proposal

**Document Status:** `DRAFT — READY FOR REVIEW — NOT APPROVED — NOT AUTHORITY TO ACTIVATE PRODUCTION`  
**Target System:** QRAlalay (Barangay 206, Tondo, Manila Community Assistance Prototype — Supabase Project B `jmzpqfgbjigbxkuofaae`)  
**Companion Compliance Record:** [controlled-location-retention-approval-record.md](controlled-location-retention-approval-record.md)  
**Activation & Physical-Device Runbook:** [LOCATION_ACTIVATION_AND_DEVICE_TEST_GUIDE.md](LOCATION_ACTIVATION_AND_DEVICE_TEST_GUIDE.md)

> **Important:** Do not store a completed, signed copy of this document in a public repository. Keep the signed record in the organization's restricted privacy/compliance repository and enter only its verified controlled record identifier, approved policy version, approved duration, and actual signed timestamps into `qralalay.location_retention_policy`.

---

## 1. Purpose of Historical Location Retention

QRAlalay enables public bystanders to scan a vulnerable resident's QRAlalay card to request assistance from Barangay 206 officials, assigned responders, and verified linked guardians.

By default, temporary GPS coordinates expire within 30 minutes and are immediately erased when a bystander withdraws a request or when a barangay official closes a case. While temporary deletion minimizes data exposure during active coordination, it removes location context from the assistance record after withdrawal or closure.

Retaining separately consented historical assistance locations for a bounded period serves the following documented operational and capstone-evaluation purposes:

1. **Post-incident documentation and review:** Allows authorized barangay officials, assigned responders, and verified guardians to review where an assistance request originated and where the requester last reported being during response coordination, even after a case is closed or a request is withdrawn.
2. **Repeat-incident continuity and welfare follow-up:** Helps authorized barangay personnel and verified guardians identify recurring locations where a senior citizen or person with disability has previously needed assistance via **Recipient Assistance History** and **Request Details**.
3. **Accountability and auditability:** Preserves verifiable location context alongside the existing non-coordinate case timeline and incident report for a bounded review window rather than relying on informal off-system notes.

Historical location retention is **not** used for continuous tracking of a Recipient, marketing, profiling, or automated enforcement. Coordinates always represent the **bystander's reporting phone location**, not a confirmed GPS location of the Recipient.

---

## 2. Proposed 90-Day Retention Duration

- **Proposed maximum duration:** **90 calendar days** per eligible accepted location point (`retention_days = 90`).
- **Retention clock:** Measured independently from each accepted point's server-side receipt timestamp (`server_received_at + interval '90 days'`). The clock does **not** restart when live sharing stops, when the request is withdrawn, or when the case is closed.
- **Forward-only applicability:** Activation applies only to new requests where the requester gives explicit, separate historical-retention consent after activation. Previously deleted coordinates from earlier requests cannot and will not be reconstructed.
- **Review discretion:** The Capstone Adviser and Confirmed Responsible Personal Information Controller may approve **90 days**, approve a **shorter** bounded duration (e.g., 30 or 60 days), or **reject** historical location retention altogether. Under Republic Act No. 10173 (Data Privacy Act of 2012) and NPC Advisory Opinion No. 2017-024, retention must be justified by necessity, legitimate purpose, proportionality, and defined disposal.

---

## 3. Information Collected and In-Scope vs. Out-of-Scope Data

### In-scope historical location data (`qralalay.case_location_history_points`)
Collected **only** when (a) `qralalay.location_retention_policy.status = 'enabled'`, (b) the requester explicitly opts into the matching `policy_version`, and (c) the requester has not withdrawn historical consent:
- Initial reported GPS point (`latitude`, `longitude`, `accuracy_meters`) submitted with the assistance request (even if live sharing is never started).
- Accepted subsequent live location updates (`latitude`, `longitude`, `accuracy_meters`) while the requester has active live sharing enabled (rate-limited, capped at 120 updates per 30-minute session).
- Paired readable estimated address (`estimated_address`), when resolved via on-device OS geocoding or separately consented external address lookup.
- Requester-entered text landmark (`location_description`, optional).
- Server receipt timestamp (`server_received_at`), device capture timestamp (`device_captured_at`), record type (`initial`, `live_update`, `consent_baseline`), sequence number, `policy_version`, and `retention_expires_at`.

### Explicitly excluded from historical location storage
- Raw QR tokens, request capability tokens, location share tokens, and browser/device identifiers.
- Rejected, out-of-order, or throttled GPS readings.
- Any location from a requester who declined or omitted historical-retention consent.
- Any personal identifying information of the public bystander (the bystander remains anonymous).

### Separate non-coordinate records
- Case status, case events (`case_events`), consent decisions (`case_location_consent_events`), and access audit logs (`audit_logs`) contain **no coordinates** and are governed separately from coordinate expiration.

---

## 4. Authorized Users

Access to historical location records is strictly restricted by server-enforced PostgreSQL `SECURITY DEFINER` RPCs (`public.list_case_location_history_with_addresses(uuid)` and `public.list_case_location_history_status(uuid)`):

| Role | Access Scope | Authorization Basis |
| :--- | :--- | :--- |
| **Barangay Official** | Cases belonging to their own `barangay_id` only | Verified active official profile in same barangay |
| **Barangay Responder** | **Only** cases actively or historically assigned to their own profile (`pending_acceptance`, `accepted`, `completed`) | Server-verified `case_assignments` link in same barangay |
| **Guardian** | **Only** cases for Recipients with a server-verified `guardian_links` relationship (`status = 'verified'`) | Server-verified guardian link in same barangay |
| **Public / Anonymous, Residents, Unassigned Responders, Unlinked Guardians, Foreign Barangay Staff** | **Denied (`42501`)** | Blocked at RPC boundary and RLS |

---

## 5. Consent Requirements

QRAlalay enforces **separate, unbundled, affirmative opt-in consent** recorded in `qralalay.case_location_consent_events` (all choices unchecked by default):

1. **One-time initial GPS consent (`one_time_gps`):** Optional; assistance requests can always be submitted without GPS.
2. **Live location sharing consent (`live_location`):** Separate dialog after submission; never started automatically on submit or page reload; capped at 30 minutes.
3. **Temporary last-known consent (`temporary_last_known`):** Separate checkbox controlling whether the last live point remains visible after stopping live sharing until the 30-minute session expires.
4. **Historical location retention consent (`historical_retention`):** Separate, unchecked-by-default checkbox displayed **only** when `qralalay.location_retention_policy.status = 'enabled'`, bound to the exact approved `policy_version` and disclosed `retention_days`.
5. **External address lookup consent (`external_address_lookup`):** Separate opt-in, disabled unless external lookup is separately approved and enabled.

**Notice wording when enabled (English):**
> *"With your consent, authorized personnel may review your shared location for up to 90 days for assistance documentation (optional; separate from live location sharing)."*

**Notice wording when disabled (`pending_review` / `disabled`):**
> *"Location history after a request ends is off while its privacy policy is under review."* (No 90-day promise is ever displayed while disabled.)

---

## 6. Access Restrictions and Technical Safeguards

- **No direct table access:** `qralalay.case_location_history_points`, `qralalay.case_location_shares`, `qralalay.case_location_consent_events`, and `qralalay.location_retention_policy` have Row-Level Security enabled with all direct privileges revoked from `public`, `anon`, `authenticated`, and `service_role`.
- **Audited reads:** Every authorized retrieval through `list_case_location_history_with_addresses(uuid)` writes an audit entry (`assistance_case.location_history_viewed`) tied to the viewing actor and case ID.
- **No leakage to public endpoints or general exports:** Public QR view, public request status, and cancellation endpoints never return coordinates or retained history. General Activity Log CSV/PDF exports exclude coordinates and estimated addresses.
- **Independent multi-requester isolation:** Each bystander request on a case has an isolated `request_session_id`, consent record, and location capability. Withdrawing or closing one requester's session never terminates or alters another independent requester's session.

---

## 7. Distinction Between Lifecycle Actions and Historical Consent Withdrawal

| Action | Stops new GPS collection? | Clears temporary 30-min session coordinates? | Preserves separately consented 90-day history? |
| :--- | :---: | :---: | :---: |
| **Stop live sharing** | Yes | Only if `temporary_last_known` not consented | **Yes** |
| **Withdraw / cancel assistance request** | Yes (that requester only) | Yes (that requester only) | **Yes** (only if policy enabled + history consent granted & not withdrawn) |
| **Close assistance case** | Yes (all active sessions on case) | Yes | **Yes** (only if policy enabled + history consent granted & not withdrawn) |
| **Withdraw historical location consent** | No (independent control) | No (independent control) | **No — immediately deletes all retained historical points for that requester** (`public.withdraw_public_location_history_consent`) |

---

## 8. Automatic Expiration and Deletion

- **Scheduled deletion worker:** PostgreSQL `pg_cron` job `qralalay-location-cleanup` runs every **5 minutes** (`*/5 * * * *`) invoking `public.cleanup_expired_location_shares(500)` and `public.cleanup_expired_location_consent_events(500)`.
- **Automatic expiry enforcement:** Any row in `case_location_history_points` (and legacy `case_historical_locations`) whose `retention_expires_at <= now()` (and without an active, reasoned, time-limited preservation hold) is physically deleted in bounded batches and recorded in `audit_logs` (`public_location.history_points_expired` / `erased`).
- **Read-time defense-in-depth:** Both `list_case_location_history` and the mobile client filter out expired rows immediately at `retention_expires_at <= now()`, even before the next 5-minute cron run.
- **Preservation of non-location records:** Deleting expired coordinates preserves the assistance case record, responder report, safety observations, and non-coordinate audit events.
- **Backup propagation note:** Database backups follow the Supabase Project B backup retention window and automatically cycle out expired records as older backups age out.

---

## 9. Responsible Personal Information Controller Designation (To Be Completed Before Approval)

> **ACTION REQUIRED — DO NOT FABRICATE:** The project owner must formally confirm and enter the real Personal Information Controller (PIC) below before activation.

| Field | Entry (Complete Prior to Signing) |
| :--- | :--- |
| **Responsible Personal Information Controller (Entity / Office)** | `[TO BE CONFIRMED — e.g., Barangay 206 Office / TUP Capstone Research Team]` |
| **Authorized Representative Name & Title** | `[TO BE COMPLETED]` |
| **Basis of Authority (RA 10173 / Barangay or Institutional Authorization)** | `[TO BE COMPLETED]` |
| **Privacy Contact Email / Desk for Data-Subject Requests** | `[TO BE COMPLETED — e.g., verified official privacy contact]` |
| **Controlled Approval Record ID (`policy_reference`)** | `[TO BE ASSIGNED UPON SIGN-OFF — e.g., QRALALAY-LRP-2026-001]` |
| **Approved Policy Version (`policy_version`)** | `[TO BE ASSIGNED UPON SIGN-OFF — e.g., location-history-90d-v1]` |
| **Scheduled Policy Reassessment Date** | `[TO BE COMPLETED — e.g., 6 or 12 months from activation]` |

---

## 10. Decision & Approval Sign-Off Sections (To Be Completed By Actual Approvers)

### Review Decision
- [ ] **APPROVED — 90 days** per eligible accepted location point, subject to all safeguards in Sections 1–9.
- [ ] **APPROVED — Alternate duration:** `______` days per eligible accepted location point. Rationale: `________________________________________`
- [ ] **REJECTED** — Historical location retention shall remain disabled. Rationale: `________________________________________`
- [ ] **DEFERRED** — Pending additional evidence/changes: `________________________________________`

### Capstone Adviser Approval (`adviser_approved_at`)
- **Full Name & Title:** `________________________________________`
- **Institution / Department:** `________________________________________`
- **Decision & Remarks:** `________________________________________`
- **Signature:** `________________________________________`
- **Date & Time (with timezone, e.g., `+08:00`):** `YYYY-MM-DD HH:MM:SS +08:00`

### Confirmed Responsible Personal Information Controller Approval (`controller_approved_at`)
- **Full Name & Role:** `________________________________________`
- **Organization / Barangay Office:** `________________________________________`
- **Decision & Remarks:** `________________________________________`
- **Signature:** `________________________________________`
- **Date & Time (with timezone, e.g., `+08:00`):** `YYYY-MM-DD HH:MM:SS +08:00`

### Authorized Database Administrator Implementation Acknowledgment
*(Complete only after both approvals above are signed, dated, and stored in the restricted compliance repository.)*
- **Administrator Name:** `________________________________________`
- **Verified Controlled Record ID (`policy_reference`):** `________________________________________`
- **Applied `policy_version` and `retention_days`:** `________________________________________`
- **Execution Timestamp (with timezone):** `YYYY-MM-DD HH:MM:SS +08:00`
- **Post-Activation Verification Confirmed:** [ ] `location-share` `action: "policy"` returns `{ enabled: true, policyVersion, retentionDays }` · [ ] Cleanup cron `qralalay-location-cleanup` active · [ ] Synthetic end-to-end test passed.
