# Database ERD

The diagram summarizes the source schema at commit `b404575` (41 migration files); Project B has 40 applied migrations, with the invitation-context migration pending. Solid relationships represent declared foreign keys where present; request/location rows also use session, case, or idempotency keys for joins. Composite foreign keys include `barangay_id` to prevent cross-barangay associations. The retention-policy row governs policy-versioned evidence by application logic, not by a declared foreign key. `public_request_buckets` is independent rate-limit metadata and is not related to a case. The pending migration changes invitation RPCs/grants, not entity relationships shown here.

```mermaid
erDiagram
  AUTH_USERS o|--o| PROFILES : "optional auth_user_id, set null on delete"
  BARANGAYS ||--o{ PROFILES : scopes
  BARANGAYS ||--o{ RESIDENTS : scopes
  BARANGAYS ||--o{ BARANGAY_CONTACTS : scopes
  PROFILES ||--o{ RESIDENTS : creates
  PROFILES o|--o| RESIDENTS : "optional resident account"
  RESIDENTS ||--o{ GUARDIAN_LINKS : has
  PROFILES ||--o{ GUARDIAN_LINKS : guardian
  PROFILES o|--o{ GUARDIAN_LINKS : approves
  RESIDENTS ||--o{ QR_CARDS : has
  PROFILES ||--o{ QR_CARDS : issues
  RESIDENTS ||--o{ ASSISTANCE_CASES : concerns
  QR_CARDS o|--o{ ASSISTANCE_CASES : "optional originating card"
  PROFILES ||--o{ CASE_ASSIGNMENTS : responder
  PROFILES ||--o{ CASE_ASSIGNMENTS : assigns
  ASSISTANCE_CASES ||--o{ CASE_ASSIGNMENTS : has
  ASSISTANCE_CASES ||--o{ SAFETY_OBSERVATIONS : has
  PROFILES ||--o{ SAFETY_OBSERVATIONS : observes
  CASE_ASSIGNMENTS o|--o{ SAFETY_OBSERVATIONS : "responder observation"
  ASSISTANCE_CASES ||--o{ CASE_REPORTS : has
  CASE_ASSIGNMENTS ||--o{ CASE_REPORTS : supports
  PROFILES ||--o{ CASE_REPORTS : submits
  PROFILES o|--o{ CASE_REPORTS : reviews
  ASSISTANCE_CASES ||--o{ CASE_EVENTS : records
  PROFILES o|--o{ CASE_EVENTS : acts
  PROFILES ||--o{ DEVICE_TOKENS : owns
  DEVICE_TOKENS ||--o{ NOTIFICATION_OUTBOX : targets
  NOTIFICATIONS ||--o{ NOTIFICATION_OUTBOX : queues
  CASE_EVENTS o|--o{ NOTIFICATIONS : causes
  PROFILE_EVENTS o|--o{ NOTIFICATIONS : relates
  PROFILES ||--o{ NOTIFICATIONS : receives
  ASSISTANCE_CASES o|--o{ NOTIFICATIONS : relates
  PROFILES o|--o{ AUDIT_LOGS : acts
  BARANGAYS ||--o{ AUDIT_LOGS : scopes
  PROFILES ||--o| PROFILE_INVITATION_EMAILS : invited
  PROFILES ||--o| PROFILE_INVITATION_PHONES : invited
  PROFILES ||--o{ PROFILE_EVENTS : actor
  PROFILES ||--o{ PROFILE_EVENTS : recipient
  RESIDENTS ||--o{ PROFILE_EVENTS : relates
  RESIDENTS ||--o{ RESIDENT_PHOTO_CONSENTS : consent
  PROFILES ||--o{ RESIDENT_PHOTO_CONSENTS : records
  ASSISTANCE_CASES ||--o{ CASE_REQUEST_CREDENTIALS : requests
  ASSISTANCE_CASES ||--o{ CASE_LOCATION_SHARES : locations
  CASE_REQUEST_CREDENTIALS ||--o| CASE_LOCATION_SHARES : "request session / idempotency key"
  CASE_REQUEST_CREDENTIALS ||--o{ CASE_LOCATION_UPDATE_RECEIPTS : "request session"
  CASE_REQUEST_CREDENTIALS ||--o{ CASE_LOCATION_HISTORY_POINTS : "request session"
  CASE_REQUEST_CREDENTIALS ||--o| CASE_HISTORICAL_LOCATIONS : "request session"
  CASE_LOCATION_CONSENT_EVENTS }o--|| ASSISTANCE_CASES : "optional case"
  QR_CARDS ||--o{ CASE_LOCATION_CONSENT_EVENTS : consented_card
  RESIDENTS ||--o{ CASE_LOCATION_CONSENT_EVENTS : consented_resident
```

## Declared key constraints

- `profiles.auth_user_id` is unique and references `auth.users(id)` with `ON DELETE SET NULL`; profiles and residents are barangay-scoped.
- Resident, guardian link, QR card, case, assignment, observation, report, event, notification, and audit references use same-barangay composite foreign keys where defined.
- One active QR card per resident; token hashes are unique and lowercase 64-hex; a revoked card has a revocation timestamp.
- One current guardian relationship per resident/guardian pair across `pending` and `verified`; verified links require approving profile and timestamp.
- One active case assignment per case across `pending_acceptance` and `accepted`.
- Case closure requires `closed_at`, an outcome, a nonblank closure reason, and an authorized closer except cancellation outcome; nonclosed cases cannot carry closed metadata.
- Request and update idempotency identifiers are unique; public capabilities are stored as hashes. Active-request/cancellation state is requester-session-specific.
- The location-history policy is a singleton row; history rows store a policy-version value and expiry rather than a foreign key to that singleton.
- Location coordinates are range-checked and paired; accuracy is finite/nonnegative; address columns are bounded and cleared when their matching coordinates are cleared.
- Historical location rows are policy-versioned and expiry/hold-gated. Production retention policy is disabled pending approval.
- Exact current column names are listed in [Data Dictionary](DATA_DICTIONARY.md); migration SQL is authoritative for nullability and table-level details.
