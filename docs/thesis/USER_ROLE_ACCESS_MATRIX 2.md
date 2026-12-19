# User Role and Access Matrix

Access is enforced by Supabase Auth, the active `qralalay.profiles` row, role-specific RPC checks, RLS/table grants, and capability validation. Client navigation is not the security boundary.

| Resource/action | Public bystander | Official | Verified guardian | Responder | Resident account |
|---|---|---|---|---|---|
| Public QR lookup | Active-token minimal approved fields only | Public flow or authorized profile screens | Public flow or authorized linked screens | Public flow or assigned case screens | No automatic public privilege |
| Full resident record | Deny | Read/manage residents in own barangay | Only permitted linked-resident fields | Minimum fields needed for authorized assigned case | Only explicitly supported own fields |
| Resident create/edit/photo | Deny | Authorized official in own barangay; photo consent recorded | Deny | Deny | Deny |
| Issue/export/revoke QR | Deny | Own-barangay official; Edge Function requires authenticated JWT | Deny | Deny | Deny |
| Create guardian relationship | Deny | Explicit official approval during registration/link; audited | Cannot self-approve | Deny | Deny |
| Read guardian link | Deny | Own-barangay management | Own verified relationship | Deny | Approved own relationship only |
| Case read | Request capability exposes limited own request status | Cases in own barangay | Cases for a verified linked resident | Cases assigned to own responder profile, including allowed history statuses | Cases only through explicit own-resident permission |
| Case submit/cancel | Submit with active QR; read/cancel only own capability and eligible request | Manage authorized cases; no capability substitution | No bystander capability substitution | No bystander capability substitution | Deny |
| Location sharing | Requester may use own opaque capability; sharing requires separate explicit action | No direct table access; role/case-scoped RPC | Same only for verified linked case | Same only for eligible assignment | No automatic access |
| Location history | Deny | Same-barangay case; authenticated RPC | Verified linked case only | Own assignment according to case authorization | Deny |
| Safety observation | Deny | Authorized case observation | Verified linked case | Eligible assignment; assignment relationship enforced | Deny |
| Responder assignment | Deny | Own barangay; reason required for replacement when active | Deny | Accept/decline own assignment; no arbitrary reassignment | Deny |
| Assistance report | Deny | Review report at closure | Deny | Submit for own eligible assignment | Deny |
| Official closure/reopen | Deny | Authorized official, with outcome/reason and review rules | Deny | Submit evidence/report; cannot close | Deny |
| Notification/device token | Deny | Own device/inbox; no raw token browsing | Own device/inbox | Own device/inbox | Own device/inbox |
| Audit | Deny | Scoped permitted audit history | Deny | Deny | Deny |
| Contacts | Approved public contact fields | Maintain verified active contact in own barangay | Read approved contacts | Read approved contacts | Read approved contacts |

### Role and activation rules

- `official`, `guardian`, `responder`, and `resident` are database role values. Mobile-facing names may be presented as Barangay Official and Barangay Responder.
- An invitation or guardian link alone does not activate an account. Email confirmation, linked Auth identity, active profile, role, and relationship conditions remain separate gates.
- A guardian link in `pending` status does not authorize resident access. The official-approved link is `verified`, but the guardian still must satisfy account eligibility.
- Responder case access is assignment-scoped. A responder cannot read unrelated residents/cases merely because they share a barangay.
- Public request credentials are opaque bearer capabilities. They are not interchangeable with user authentication or guardian/responder authorization.
- Public QR endpoints do not return precise locations or private account data.

This is an action-level summary. The source migrations and function bodies remain authoritative where a screen appears to offer an action not represented here.
