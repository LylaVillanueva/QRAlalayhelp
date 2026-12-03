# Codex handoff: mandatory resident photo (2026-12-03)

Branch `release-candidate/20261203`, commit `a154033` (local, not pushed).
Supabase Project B ref: `jmzpqfgbjigbxkuofaae`.

**Do not deploy anything below until step 1 passes.**

## What changed in the backend

| File | Change |
|---|---|
| `supabase/migrations/20261203180000_require_resident_photo.sql` | **New.** Adds `qralalay.resident_photo_stored(uuid)`. It returns true only when an object exists in `storage.objects` (bucket `profile-photos`, metadata size > 0, mimetype jpeg/png/webp) for the resident's `photo_path`. EXECUTE is revoked from public, anon and authenticated. `update_resident_fields` and `issue_qr_card_secure` now raise `22023 'Resident photo required'` for an active resident without a stored photo. `set_resident_photo_path` rejects `null` for an active resident (`'Resident photo required'`) and rejects a path with no stored object (`'Resident photo not stored'`). Existing QR cards are not touched. |
| `supabase/tests/database/20261203_require_resident_photo.test.sql` | **New** pgTAP suite, `plan(13)`. |
| `supabase/tests/database/20261125_workflow_security.test.sql`, `20261126_resident_patch_qr_export.test.sql` | Fixtures now insert a `storage.objects` row for residents that get a photo or QR card. Without it, they would fail once the migration is applied. |
| `supabase/functions/_shared/http.ts` | Maps the two 22023 messages to `400 RESIDENT_PHOTO_REQUIRED` / `400 RESIDENT_PHOTO_NOT_STORED`. All other errors are unchanged. |

## Steps

1. **Isolated test project (never Project B).** Apply all migrations in order, then run every file in `supabase/tests/database/` with pgTAP (`supabase test db`). All must pass, including the two updated older suites. These tests have **not** been run: the author's Mac has no psql or docker.
2. **Protected backup of Project B** before applying anything: a database backup or PITR marker, plus a `profile-photos` bucket object list.
3. **Pre-check legacy data on Project B (read-only).** Count active residents whose `photo_path` is set but has no matching `storage.objects` row. After the migration, those residents cannot be edited or issued a new card until a photo is re-uploaded. Their existing cards keep working. Report the count to the user before deploying.
4. **Deploy** the migration, then redeploy `issue-qr-card`. It is the only function that can surface the new errors. Every function bundles `_shared/http.ts`, so redeploying the others is harmless but not required.
5. **Smoke test with the existing demo official.**
   - Register a resident with a photo: the QR card is issued.
   - Retry after a simulated upload failure: there must be no duplicate resident.
   - Edit a legacy resident with no photo: blocked until a photo is added.
   - Revoke and replace a legacy card: the new card is blocked until a photo is added.

## Open item for the backend owner

**Photo consent is UI-only.** The app asks "Has the resident (or their guardian) agreed to this photo?" before every upload or replacement, but nothing is stored. If an auditable consent record is required, add a column such as `residents.photo_consent_at timestamptz` and set it in `set_resident_photo_path`. The mobile app would need a small follow-up to send it.

## Not changed

- The public QR view: still no photo and no identity, through any path.
- RLS and storage policies on `profile-photos`.
- Privacy-request removal: archiving a resident still allows photo deletion.
- Project A.
