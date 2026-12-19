# Backend API contracts

All client calls target Project B. Authenticated calls include the Supabase user JWT and publishable key. Protected RPCs require an active official and enforce barangay scope; public Edge Functions accept no user identity and apply their own validation and rate limits.

## Resident editing

- `get_resident_for_edit(p_resident_id uuid)` returns one row with `resident_id`, `full_name`, `display_name`, `phone`, `address`, `resident_category`, `date_of_birth`, `assistance_instructions`, `public_disclosure_approved`, `disclosure_reference`, and `registration_status`.
- `get_resident_edit_details(p_resident_id uuid)` returns those fields plus disclosure audit metadata, photo path, verified guardian details, and active QR card metadata.
- `update_resident_fields(p_resident_id uuid, p_changes jsonb)` updates only supplied keys and returns the full edit-details row. Allowed keys: `full_name`, `phone`, `address`, `resident_category`, `display_name`, `assistance_instructions`, `date_of_birth`. Omitted keys are unchanged. For optional text fields, JSON `null` or `""` clears the value; use JSON `null` to clear `date_of_birth`. Full name cannot be cleared.
- `set_resident_public_disclosure(p_resident_id uuid, p_approved boolean, p_disclosure_reference text, p_reason text)` is the separate audited operation for consent. A reason is required; approval requires a reference.

Do not use the legacy full-replacement update RPC for ordinary edits. It is revoked by the pending migration to prevent stale forms from overwriting unrelated resident fields. Clients must use `update_resident_fields`; a deployment gap is not a reason to fall back to a destructive full-row update. If the RPC is unavailable, surface a retryable error and wait for backend deployment.

## Guardian and account verification

- `approve_guardian_relationship(p_resident_id uuid, p_guardian_profile_id uuid, p_relationship text, p_context text)` is the official-only save action for an existing guardian. It creates or approves the current link in place, returns its ID, and records the official, time, context (`registration`, `linking`, or `pending_review`), and relationship. Repeating it for an already-verified link is idempotent.
- `invite-account` accepts `relationshipApproved: true`, guardian `wardIds`, and `relationship` when the official explicitly approves the relationship during registration. It calls `create_guardian_invitation_with_approved_links`, which creates or reuses the inactive invitation profile and records the approved links in one database transaction before Auth sends the invitation. The normal invitation request alone does not approve a relationship.
- `resend-guardian-invitation` accepts `{ "profileId": "<uuid>" }` for backward compatibility and can resend an existing unconfirmed, inactive guardian, responder, or official account. The database RPC authorizes an active same-barangay official, checks the current invitation state, applies a five-minute/three-per-day limit, and records request and Auth outcome events. A guardian account can receive a resent invitation before it has a resident relationship; account activation and relationship approval remain separate. The Edge Function confirms the linked Auth user is still invited and unconfirmed, merges trusted email-display metadata without replacing other user metadata, then uses Auth's supported `signup` confirmation resend for that existing account; it does not call the new-user invite endpoint. This keeps the account inactive and never creates a duplicate. Auth acceptance is not proof of inbox delivery. Both initial invitations and resends use the same branded template through the Invite and Confirmation template slots.
- `invite-account` loads recipient name, assigned role, and barangay from an official-scoped database function and places only those email-display fields plus the centralized public APK download URL in Auth user metadata. Those fields are for email rendering only; the application continues to derive authorization from the database profile. The Supabase-generated `ConfirmationURL` remains the only activation link.
- `create_guardian_link(p_resident_id uuid, p_guardian_profile_id uuid, p_relationship text)` remains for older clients and creates a pending relationship.
- `list_resident_guardian_links(p_resident_id uuid)` returns pending and verified links: `link_id`, `guardian_profile_id`, `guardian_name`, `guardian_phone`, `guardian_email`, `guardian_is_active`, `guardian_email_confirmed`, `relationship`, `status`, `created_at`, and `verified_at`. Revoked links are omitted.
- `review_guardian_link(p_link_id uuid, p_decision text, p_reason text)` accepts `verified` or `revoked`, requires a reason, and is an official same-barangay action.
- `list_barangay_profiles_with_status()` returns `profile_id`, `email_confirmed`, and `has_auth_user` for the caller’s barangay.

Official relationship approval, email confirmation, and account activation remain separate gates. The new registration/link action is the approval event; sending an invitation does not prove identity or relationship. A guardian cannot access linked resident data until email confirmation and official account activation are both complete.

## QR cards

- `get_resident_qr_card(p_resident_id uuid)` returns the active card only: `card_id`, `status`, `issued_at`, `issued_by_name`. It never returns the token or hash.
- `issue-qr-card` accepts `POST { "residentId": "<uuid>" }`; it requires an authenticated official and returns `{ data: { cardId, token, publicUrl } }` once for printing/saving the initial card.
- `export-qr-card` accepts either `{ "residentId": "<uuid>" }` (preferred) or `{ "cardId": "<uuid>" }` (current mobile client). It returns `{ data: { cardId, publicUrl } }` for an authorized active card. It never issues or replaces a card. Older cards return HTTP 409 `QR_EXPORT_UNAVAILABLE`; retain the printed card or deliberately issue a replacement.

The export URL contains the bearer token. Treat it as sensitive, use HTTPS, and do not log or persist it. Both functions require JWT verification; do not deploy them with `--no-verify-jwt`.

## Public assistance and website

The public website calls the existing Edge Functions directly:

- `public-qr-view` — `{ token }`
- `submit-assistance-request` — `{ token, idempotencyKey, requestToken, locationToken, publicNote?, locationDescription?, latitude?, longitude?, accuracyMeters? }`
- `public-assistance-status` — `{ requestToken }`
- `cancel-assistance-request` — `{ requestToken }`
- `location-share` — `{ action: "start" | "update" | "stop", locationToken, latitude?, longitude?, accuracyMeters? }`

These existing function identifiers and public response shapes remain unchanged.
