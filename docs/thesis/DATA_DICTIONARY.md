# Data Dictionary

The following is a schema index for source commit `b404575` (41 local SQL migrations). Project B's read-only ledger currently has 40 applied migrations; the pending `20261207170000_invitation_context_and_role_resend.sql` adds invitation authorization/resend RPCs and grants but does not change the entities listed here. Identifiers are in `qralalay` unless noted. It lists current column names; consult the referenced migration for exact data type, nullability, default, index, constraint, and evolution history. The database—not this summary—is authoritative.

## Core organizational, identity, and case tables

| Table | Columns / purpose |
|---|---|
| `barangays` | `id, name, is_active, created_at`. Tenant/configuration root. |
| `profiles` | `id, auth_user_id, barangay_id, full_name, role, phone, position, home_address, photo_path, is_active, created_at, updated_at`. Application identity linked optionally to Supabase Auth. |
| `barangay_contacts` | `id, barangay_id, label, phone, availability, is_primary, is_active, verified_by, verified_at`. A primary active contact is unique per barangay; active contacts require verifier and timestamp; emergency number 911 is not stored as the barangay contact. |
| `residents` | `id, barangay_id, user_id, full_name, phone, address, resident_category, display_name, assistance_instructions, public_disclosure_approved, disclosure_approved_by, disclosure_approved_at, disclosure_reference, registration_status, created_by, created_at, updated_at, date_of_birth, photo_path`. A disclosure approval requires approver, timestamp, and reference. |
| `guardian_links` | `id, barangay_id, resident_id, guardian_id, relationship, status, verified_by, verified_at, revoked_at, created_at`. Status is pending/verified/revoked; active current pair is unique; verified requires approver/time. |
| `qr_cards` | `id, barangay_id, resident_id, token_hash, status, issued_by, issued_at, revoked_at, encrypted_token`. One active card per resident; encrypted bearer token is versioned and may be null for legacy non-reexportable cards. |
| `assistance_cases` | `id, barangay_id, resident_id, qr_card_id, status, public_note, latitude, longitude, accuracy_meters, location_description, location_captured_at, idempotency_key, request_token_hash, request_payload_hash, acknowledged_by, acknowledged_at, outcome, closed_by, closed_at, closure_reason, version, created_at, updated_at, guardian_unreachable_at, cancellable_until`. Status is new/in_progress/escalated/closed. |
| `case_assignments` | `id, barangay_id, case_id, responder_id, assigned_by, status, assigned_at, accepted_at, ended_at, end_reason`. Only one pending/accepted assignment per case. |
| `safety_observations` | `id, barangay_id, case_id, observer_id, observer_role, assignment_id, observation, basis, note, observed_at, created_at`. Responder observations require the matching assignment; guardian/official observations do not claim responder assignment. |
| `case_reports` | `id, barangay_id, case_id, assignment_id, submitted_by, actions_taken, resident_condition, outcome, handover_details, submitted_at, reviewed_by, reviewed_at`. Responder and assignment are joined; review fields are paired; selected outcomes require handover detail. |
| `case_events` | `id, barangay_id, case_id, actor_id, event_type, previous_status, new_status, reason, created_at`. Append-style workflow history. |
| `audit_logs` | `id, barangay_id, actor_id, action, target_type, target_id, result, correlation_id, created_at, detail`. Non-coordinate activity and correlation trail; scoped reads are RPC-mediated. |

## Notification and invitation tables

| Table | Columns / purpose |
|---|---|
| `device_tokens` | `id, barangay_id, user_id, expo_token, is_active, updated_at`. Unique token registered to one profile. |
| `notifications` | `id, barangay_id, recipient_id, case_id, event_id, event_type, profile_event_id, read_at, created_at`. Unique event/recipient delivery record. |
| `notification_outbox` | `id, notification_id, device_token_id, status, attempts, next_attempt_at, lease_until, lease_token, provider_ticket_id, last_error_code, created_at, updated_at`. Retry/lease state; provider delivery does not change case state. |
| `profile_invitation_emails` | `profile_id, email, created_at`. Unique invitation address per profile/workflow. |
| `profile_invitation_phones` | `profile_id, phone, created_at`. Phone invitation/contact data. |
| `profile_events` | `id, barangay_id, actor_id, recipient_id, resident_id, event_type, created_at`. Account/relationship notifications and audit context. |
| `resident_photo_consents` | `id, barangay_id, resident_id, recorded_by, photo_path, consent_confirmed, source_and_authority_confirmed, consent_source, confirmation_method, notice_version, recorded_at`. Records photo authority/notice decision. |

## Public request and location tables

| Table | Columns / purpose |
|---|---|
| `case_request_credentials` | `idempotency_key, case_id, request_token_hash, location_token_hash, payload_hash, location_description, cancelled_at, cancellable_until, joined_existing_case, initial_location_submitted_at, location_submitted_at, created_at`. Per-requester ownership, cancellation, and coordinate-free submission markers. |
| `case_location_shares` | `idempotency_key, case_id, location_token_hash, location_session_id, latitude, longitude, accuracy_meters, last_shared_at, expires_at, started_at, stopped_at, termination_reason, initial_latitude, initial_longitude, initial_accuracy_meters, initial_received_at, initial_device_captured_at, initial_source, initial_sequence, initial_update_id, initial_location_session_id, initial_expires_at, initial_estimated_address, last_estimated_address, last_device_captured_at, last_sequence, last_update_id, live_consent_at, live_consent_policy_version, retention_consent_at, retention_withdrawn_at, history_consent_at, history_consent_withdrawn_at, history_policy_version, created_at`. Per-request session; separate initial and current operational points. |
| `case_location_update_receipts` | `update_id, request_session_id, location_session_id, case_id, sequence, device_captured_at, accepted_at, expires_at`. Short-lived coordinate-free idempotency/order receipts. |
| `case_location_history_points` | `record_id, request_session_id, location_session_id, case_id, barangay_id, update_id, record_type, sequence, latitude, longitude, accuracy_meters, device_captured_at, server_received_at, source, estimated_address, location_description, policy_version, retention_expires_at, preservation_hold_reason, preservation_hold_until, created_at`. Appended only when matching approved policy and consent permit it. |
| `case_historical_locations` | `request_session_id, case_id, barangay_id, latitude, longitude, accuracy_meters, last_shared_at, location_description, estimated_address, policy_version, retention_expires_at, preservation_hold_reason, preservation_hold_until, termination_reason, archived_at, created_at, updated_at`. Legacy/last-known snapshot, retained only under policy/consent/expiry rules. |
| `case_location_consent_events` | `event_id, request_session_id, case_id, qr_card_id, resident_id, barangay_id, request_token_hash, location_token_hash, consent_type, granted, policy_version, decided_at, expires_at, created_at`. Append-style decisions; pre-request decisions have bounded expiry and no coordinates. |
| `location_retention_policy` | `singleton, status, policy_version, retention_days, policy_reference, adviser_approved_at, controller_approved_at, updated_at`. Exactly one policy row; production is pending review with null period/approval metadata. |
| `public_request_buckets` | `bucket_hash, window_started_at, request_count, updated_at`. Rate-limit metadata only; no request content. |

## Constraint and privacy index

- Tenant boundary: composite foreign keys and explicit RPC checks pair records with `barangay_id`.
- Role lifecycle: current profile joins Auth identity and active profile state; application roles are constrained to official, guardian, responder, resident.
- Cases: version is positive; latitude/longitude are paired and range-valid; accuracy is finite/nonnegative; closure fields are all-or-none under status/outcome rules.
- QR: unique token hash; at most one active card per resident; revoked timestamp matches revoked state; encrypted token follows v1 format when present.
- Guardian links: one pending/verified relationship per resident/guardian pair; pending is not authorization; verified state requires `verified_by` and `verified_at`.
- Assignments: at most one pending/accepted assignment per case; accepted/completed require acceptance timestamp; ended states require `ended_at`.
- Location: addresses are stored with their point and cleared when its paired coordinates are removed. Updates are scoped, deduplicated, throttled, ordered, and capped per session. History points require enabled policy plus matching positive consent and have expiry.
- Access: direct access to consent/history tables is revoked from ordinary client roles; history RPCs are authenticated-only and perform role/case/barangay checks.

Key migrations: foundation `20261124171158`; workflow/public API migrations `2026112512*`–`20261126013000`; location lifecycle migrations `20261130090000`, `20261202153000`–`20261205170000`. See `QRAlalay-Backend/supabase/migrations/` for executable definitions.
