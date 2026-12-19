# Assistance Case Lifecycle

## Status model

Database case status is `new`, `in_progress`, `escalated`, or `closed`. Acknowledgment, assignment, observations, reports, and outcome are separate facts. A request scan does not itself create a case. A submitted request may create a case or join a matching active incident while retaining its own request session and ownership credential.

```mermaid
stateDiagram-v2
  [*] --> New: explicit assistance request
  New --> InProgress: authorized acknowledgement / responder workflow
  New --> Escalated: documented authorized escalation
  InProgress --> Escalated: documented authorized escalation
  New --> Closed: authorized cancellation or official closure
  InProgress --> Closed: reviewed outcome and authorized closure
  Escalated --> Closed: reviewed outcome and authorized closure
  Closed --> InProgress: official reopens with reason and expected version
  Closed --> [*]
```

This is a summary of supported transitions, not a promise that every screen exposes every transition. RPCs enforce expected case version and legal preconditions. Reopening clears closed outcome/metadata and records the official, reason, and audit event.

Scanning alone creates no request and cannot escalate. Joining an active case requires explicit submission; the additional-request event leaves severity unchanged for official review. Request count is not used as a severity score.

## Requester lifecycle

1. A QR scan only resolves approved public fields.
2. Explicit submission creates an idempotent requester credential. A duplicate retry reuses the original result; a second bystander may join an active case with an independent capability.
3. Public status and cancellation are capability-scoped. One requester’s cancellation stops only that requester’s applicable session.
4. The case remains active if another valid requester remains or official workflow remains open.
5. Final cancellation can close with outcome `cancelled` only when all server eligibility rules hold. Official closure remains a separate authorized action.
6. Events and audit entries preserve non-sensitive history.

## Assignment/report/closure

- An official can assign a responder. One pending-acceptance or accepted assignment is allowed per case. Replacing one requires the reasoned reassignment workflow.
- A responder can accept/decline only the responder’s own assignment. Assignment-scoped reads do not reveal unrelated cases.
- Authorized guardians/officials and eligible responders may submit their permitted safety observations. An observation is not a closure decision.
- Responder report must match its assignment and submitter. Official review fields are paired, and required handover detail is constrained by outcome.
- Official closure validates role, case version, reason, outcome, and required review/report conditions. Closed metadata is constraint-checked.
- Notification enqueue/worker failures do not change case state.

## Audit trail

`case_events` records workflow events and `audit_logs` stores scoped action/result/correlation metadata. Coordinates and bearer capabilities are not ordinary activity-log payloads.
