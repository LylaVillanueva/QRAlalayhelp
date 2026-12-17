# Project B deployment status

Last verified: 2026-12-03. The active backend is Supabase Project B, `jmzpqfgbjigbxkuofaae`. Project A is not a deployment target.

## Database

- All 27 local migrations match the hosted Project B ledger, from `20261124171158` through `20261203160000`.
- The two release migrations `20261203140804_responder_case_report_details.sql` and `20261203160000_public_contacts_and_profile_notifications.sql` were applied after the isolated test run passed.
- The final dry run listed exactly those two migrations. Deployment used `--skip-vault`; no database secrets were updated.
- GitHub Actions run [47058945224](https://github.com/LylaVillanueva/QRAlalayhelp/actions/runs/47058945224) applied all 27 migrations to a disposable local Supabase stack and passed all 15 database suites (429 pgTAP assertions) and all Edge Function tests. No hosted production data was used by the test run.

Before any future migration, inspect the remote ledger and run a dry run against the explicit Project B ref. Abort if the planned list contains anything unreviewed. Use forward migrations; never reset Project B, edit an applied migration, or use `migration repair` to bypass a mismatch. Skip Vault updates when only applying SQL migrations.

## Edge Functions and secrets

The hosted project has 11 active functions. The current QR functions are `issue-qr-card` v3 and `export-qr-card` v1, both with JWT verification enabled. The notification worker is v3 and intentionally has `verify_jwt=false`; its handler requires the existing `NOTIFICATION_WORKER_SECRET` header. The other public capability endpoints also keep JWT verification disabled and enforce their own capability, origin, and rate-limit checks.

The live secret-name checks confirmed `QR_CARD_ENCRYPTION_KEY_V1` and `NOTIFICATION_WORKER_SECRET` are present. Preserve their values. Do not generate, rotate, print, or commit either secret. The QR key is required to re-export cards with retained encrypted token material. `EXPO_ACCESS_TOKEN` is optional for the current Expo Push flow; it is not configured. Secret values must only be handled in Supabase's secret store and the approved secure recovery manager.

Deploy only a reviewed function by name. For the worker, preserve secret-header authorization and `verify_jwt=false`:

```sh
supabase functions deploy notification-worker \
  --remote=jmzpqfgbjigbxkuofaae \
  --no-verify-jwt --use-api --yes
```

Do not use `--prune` or deploy all functions as part of a targeted release.

## Notifications and scheduling

The updated `notification-worker` v3 is deployed. Its tests cover batched Expo delivery, tickets, receipts, retries, and invalid-token cleanup. The GitHub schedule is defined in `.github/workflows/notification-worker.yml` to run every five minutes with serialized execution and no GitHub token permissions. It is not active until that workflow is on the repository's default branch and the repository Actions secret `NOTIFICATION_WORKER_SECRET` is set to the existing Project B value. Copy it securely from Supabase; do not paste it into chat or a file. The workflow calls Project B only.

Location-share cleanup is a separate existing database cron job. Do not duplicate it with the notification schedule. Push is supplementary and is not a guaranteed emergency channel. Real push delivery still requires the existing EAS project to have its Android FCM v1 credential and the matching `google-services.json` build configuration.

## Authentication email templates

The repository's reviewed invitation and OTP templates are in `supabase/templates/` and `docs/design/email-templates/`. Both Supabase Auth's Invite and Confirmation template slots point to the same branded invitation template: initial invitations use Auth's generated invite confirmation link, while resends use Auth's supported signup-confirmation resend for an existing unconfirmed user. The sign-in code template uses `{{ .Token }}` so login remains OTP-based. The invitation template renders recipient name, role, and barangay from profile context, uses the centralized APK URL in `supabase/functions/_shared/invitation-email.ts`, and explains email confirmation, official activation, and OTP sign-in in English and Filipino. The metadata is presentation-only; authorization remains database-derived.

The current invitation email changes require the forward migration `20261207170000_invitation_context_and_resend.sql`, redeployment of `invite-account` and `resend-guardian-invitation` with JWT verification enabled, and a partial update of only the Auth Invite and Confirmation template subjects/content. Point both template slots to the same reviewed invitation HTML; the resend endpoint uses Auth's existing-user signup-confirmation route, not the new-user invite route. Do not use `supabase config push`: its full configuration diff includes unrelated Auth and SMTP settings. Preserve SMTP, sender identity, email confirmations, redirects, and rate limits. No real test invitations are authorized by the email-rendering tests; verify delivery only with an explicitly designated test inbox, and treat Auth acceptance as distinct from inbox delivery.

Migration `20261210100000_allow_guardian_invitation_resend_without_links.sql` removes the requirement that a pending guardian account already have a resident relationship before an official can resend its email invitation. Apply it to the intended project before relying on this behavior. Relationship approval remains a separate control on resident access.

## Backup and recovery

A fresh custom-format Project B dump was saved outside Git and cloud-synchronized folders before migration `20261205160000_location_consent_and_readable_addresses.sql`. It is 919,511 bytes in a mode-700 backup directory with file mode 600; its SHA-256 sidecar matches and `pg_restore --list` validated 901 archive entries. This validates archive readability, not a restore rehearsal. Keep the dump and checksum together and never restore an older dump over live Project B. Rehearse recovery only in an isolated database.

The source release candidate is also protected in a local Git bundle outside Git and cloud-synchronized folders; `git bundle verify` passed. Preserve both recovery copies before future production changes.
