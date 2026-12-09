# Data Flow Diagram Specification

## Level 0 — Context

```mermaid
flowchart LR
  Person["Public bystander"] -->|"active QR token, optional consent/GPS, request"| System["QRAlalay"]
  System -->|"limited QR data, request capability, public status"| Person
  Official["Barangay official"] <-->|"resident/case/guardian management"| System
  Guardian["Verified guardian"] <-->|"linked-case view and observation"| System
  Responder["Assigned responder"] <-->|"assignment, observation, report"| System
  Resident["Resident / account holder"] <-->|"eligible account-specific screens"| System
  System <-->|"identity, database, RPC, storage, functions"| Supabase["Supabase Project B"]
  Supabase -->|"minimal notification payload"| FCM["Firebase FCM"]
  System -->|"viewport and map coordinates only"| Map["OpenFreeMap tiles"]
```

## Level 1 — Assistance and location

```mermaid
sequenceDiagram
  participant P as Bystander
  participant C as Web/Mobile client
  participant E as submit-assistance-request
  participant DB as Project B RPC/PostgreSQL
  participant O as Official app
  P->>C: Open active QR
  C->>E: Resolve approved public QR fields
  P->>C: Review disclosure; optionally allow one-shot GPS
  C->>E: Explicit assistance submission + idempotency key
  E->>DB: Validate QR/capability, deduplicate incident, persist requester
  DB-->>C: Request outcome + requester-owned capabilities; no private coordinates
  DB-->>O: Case/event/notification outbox
  P->>C: Optional explicit Start live sharing
  C->>E: Capability + explicit consent + GPS update
  E->>DB: Validate ownership, consent, order, throttle, expiry
  O->>DB: Authenticated role-scoped request/current/history/status RPCs
  DB-->>O: Authorized case locations and stored estimates
```

## Trust boundaries and data minimization

1. Public request tokens and location tokens are hashed before persistence; raw capabilities are returned to their requester and not to officials.
2. Public QR/status endpoints expose limited approved data and no historical coordinates.
3. Authenticated case reads verify the current profile and case scope. Barangay isolation is enforced by composite references and server-side checks.
4. Location and address are protected personal information. Map tiles are an external boundary and receive no resident identity, account email, case capability, or request credential.
5. Consent decisions include decision type, grant/decline, policy version, timestamp, request session, and case linkage where available. Pre-request consent events expire if not linked.
6. Notifications are queued separately from case mutations; no delivery result is trusted as a workflow outcome.

## Location RPC failure path

The mobile card calls current-location, history-with-addresses, and history-status RPCs independently. It retains current points if history retrieval fails. Current UI collapses the rejected history RPC to a generic unavailable state instead of retaining the code/status, so an authenticated runtime error still needs sanitized client/server evidence.
