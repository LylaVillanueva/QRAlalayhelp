# QRAlalay — Assistance Location Summary Retention Policy Proposal (90-Day Proposed Maximum)

**Document Status:** `DRAFT — READY FOR REVIEW — NOT APPROVED — NOT AUTHORITY TO ACTIVATE PRODUCTION`  
**Policy Scope:** Two-Point **Location Summary** only (Initial Reported Location + Last Shared Location; intermediate GPS updates and movement history are **not** stored)  
**Target System:** QRAlalay (Barangay 206, Tondo, Manila Community Assistance Prototype — Supabase Project B `jmzpqfgbjigbxkuofaae`)  
**Companion Compliance Record:** [controlled-location-retention-approval-record.md](controlled-location-retention-approval-record.md)  
**Activation & Physical-Device Runbook:** [LOCATION_ACTIVATION_AND_DEVICE_TEST_GUIDE.md](LOCATION_ACTIVATION_AND_DEVICE_TEST_GUIDE.md)

> **Important:** Do not store a completed, signed copy of this document in a public repository. Keep the signed record in the organization's restricted privacy/compliance repository and enter only its verified controlled record identifier, approved policy version, approved duration, and actual signed timestamps into `qralalay.location_retention_policy`.

---

## 1. Purpose of Assistance Location Summary Retention

QRAlalay enables public bystanders to scan a vulnerable resident's QRAlalay card to request assistance from Barangay 206 officials, assigned responders, and verified linked guardians.

By default, temporary GPS coordinates expire within 30 minutes and are immediately erased when a bystander withdraws a request or when a barangay official closes a case. While temporary deletion minimizes data exposure during active coordination, it removes location context from the assistance record after withdrawal or closure.

Retaining a strictly minimized, separately consented **two-point Location Summary** (at most **one initial reported location** and **one last shared location** per requester) for a bounded period serves the following documented operational and capstone-evaluation purposes:

1. **Post-incident documentation and review:** Allows authorized barangay officials, assigned responders, and verified guardians to review where an assistance request originated and the last location voluntarily shared before sharing stopped or the request ended, even after a case is closed or a request is withdrawn.
2. **Repeat-incident continuity and welfare follow-up:** Helps authorized barangay personnel and verified guardians identify recurring locations where a senior citizen or person with disability has previously needed assistance via **Recipient Assistance History** and **Request Details**.
3. **Accountability and auditability:** Preserves verifiable two-point location context alongside the existing non-coordinate case timeline and incident report for a bounded review window without storing a person's movement trail.

**Explicit Non-Tracking Guarantee:** QRAlalay is a community assistance and coordination application, **not** a movement-tracking application. Intermediate live GPS updates, movement routes, and continuous tracking trails are **never** retained as historical records. Coordinates always represent the **bystander's reporting phone location**, not an independently confirmed GPS location of the Recipient.

---

## 2. Proposed 90-Day Retention Duration

- **Proposed maximum duration:** **90 calendar days** per retained summary point (`retention_days = 90`), with a strict database-enforced maximum of **2 geographic points per requester per assistance case** (1 initial reported location + at most 1 last shared location; only 1 point if live sharing was never started).
- **Retention clock:** Measured independently from each retained point's own server-side receipt timestamp (`initial_received_at + interval '90 days'` for the initial point; `server_received_at + interval '90 days'` for the last shared point). The clock does **not** restart when live sharing stops, when the request is withdrawn, or when the case is closed, ensuring neither point is ever retained beyond the approved schedule.
- **Forward-only applicability:** Activation applies only to new requests where the requester gives explicit, separate Location Summary retention consent after activation. Previously deleted coordinates from earlier requests cannot and will not be reconstructed.
- **Governance and review discretion:** Data minimization reduces privacy risk, but it does **not** remove the requirement for lawful processing, documented authorization, and a justified bounded retention period. The Capstone Adviser and Confirmed Responsible Personal Information Controller may approve **90 days**, approve a **shorter** bounded duration (e.g., 30 or 60 days), or **reject** Location Summary retention altogether. Under Republic Act No. 10173 (Data Privacy Act of 2012) and NPC Advisory Opinion No. 2017-024, retention must be justified by necessity, legitimate purpose, proportionality, and defined disposal.

---

## 3. Information Collected and In-Scope vs. Out-of-Scope Data

### In-scope Location Summary data (`qralalay.case_location_history_points`)
Collected **only** when (a) `qralalay.location_retention_policy.status = 'enabled'`, (b) the requester explicitly opts into the matching `policy_version`, and (c) the requester has not withdrawn Location Summary consent. Database partial unique indexes (`case_location_history_one_initial_per_requester_idx` and `case_location_history_one_final_per_requester_idx`) strictly cap storage to **at most 2 rows per requester**:
- **Point 1 — Initial reported location (`record_type = 'initial'`):** Initial reported GPS coordinates (`latitude`, `longitude`, `accuracy_meters`), paired readable `estimated_address` when available, optional text landmark (`location_description`), server receipt timestamp (`server_received_at`), policy version, and `retention_expires_at`. Never overwritten by subsequent live updates.
- **Point 2 — Last shared location (`record_type = 'live_update'` or `'consent_baseline'`, only when live sharing occurred):** The single final successfully received GPS point before sharing stopped or the request ended, with its paired readable `estimated_address` when available, server receipt timestamp (`server_received_at`), policy version, and `retention_expires_at`. Each newly accepted live update (including across renewed live sessions) **replaces** this single row in place; intermediate coordinates are never accumulated. If live sharing was never started, no second point is created.

### Explicitly excluded from Location Summary storage
- **Intermediate GPS updates, movement routes, route playback data, and continuous tracking history.**
- Raw QR tokens, request capability tokens, location share tokens, and browser/device identifiers.
- Rejected, out-of-order, or throttled GPS readings.
- Any location from a requester who declined or omitted Location Summary retention consent.
- Any personal identifying information of the public bystander (the bystander remains anonymous).
- Precise coordinates in ordinary application logs or general Activity Log CSV/PDF exports.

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
> *"With your consent, only your initial and last shared locations may be retained for up to 90 days for assistance documentation. Your movement history will not be stored."*

**Notice wording when enabled (Filipino):**
> *"Sa iyong pahintulot, ang una at huling lokasyong ibinahagi mo lamang ang maaaring itago nang hanggang 90 araw para sa dokumentasyon ng pag-alalay. Hindi itatago ang kasaysayan ng iyong paggalaw."*

**Notice wording when disabled (`pending_review` / `disabled`):**
> *"Location Summary retention after a request ends is off while its privacy policy is under review."* (No 90-day promise is ever displayed while disabled.)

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
