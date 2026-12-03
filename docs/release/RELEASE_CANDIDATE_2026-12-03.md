# QRAlalay release candidate — 2026-12-03

## Candidate identity and targets

- Authoritative source: `QRAlalayhelp`, branch `release-candidate/20261203`.
- Only Git remote: `https://github.com/LylaVillanueva/QRAlalayhelp.git`.
- Supabase target: Project B, `jmzpqfgbjigbxkuofaae`; Project A is out of scope.
- Website target: the existing Vercel project and `https://www.qralalay.app`.
- Mobile: Expo SDK 57, app version `1.0.0`, Android package `app.qralalay.mobile`, existing EAS project `c099fba9-d92a-4fe4-9611-dcd85ea7cb72`.
- Website: Vite app version `0.1.0`.

The release candidate adds a role-scoped responder report history view, a public read of only officially verified Barangay 206 contacts, an authenticated notification inbox, and profile-scoped guardian invitation/approval notices. It retains the existing QR, assistance, cancellation, location, guardian, responder, and official workflows. There is no messaging feature. Historical precise-location retention remains disabled until the approved policy exists.

## Database and release gates

The live Project B migration ledger was checked read-only through the Session pooler: 25 migrations are applied, from `20261124171158` through `20261202210000`. The branch contains 27 forward migrations. The two candidate migrations, in timestamp order, are:

1. `20261203140804_responder_case_report_details.sql`
2. `20261203160000_public_contacts_and_profile_notifications.sql`

Do not run either against production until all isolated GitHub Actions database and Edge Function tests pass and a fresh protected backup has been created and integrity-checked. Never reset Project B or edit an applied migration. The isolated workflow applies all 27 migrations to the GitHub-hosted disposable Supabase stack and rolls back synthetic test fixtures.

Before migration deployment:

1. Save a fresh custom-format `pg_dump` outside Git and cloud-synchronized folders using the Project B Session-pooler `.pgpass` entry. Keep the file mode private.
2. Record a SHA-256 checksum and validate the archive with `pg_restore --list`. This validates the archive structure; it is not a restore rehearsal.
3. Run `supabase db push --dry-run --remote=jmzpqfgbjigbxkuofaae` and confirm exactly the two candidate migrations are pending. Stop if the remote ledger differs from the verified 25-migration baseline.
4. Apply with `supabase db push --remote=jmzpqfgbjigbxkuofaae` only after that check. Verify the resulting 27-migration ledger and the two RPC contracts.
5. Deploy only the updated worker using `supabase functions deploy notification-worker --remote=jmzpqfgbjigbxkuofaae --no-verify-jwt --use-api`. JWT verification stays disabled at the gateway because its handler requires the existing `NOTIFICATION_WORKER_SECRET`. Do not deploy unrelated functions or replace any secret.
6. Sync the invitation and OTP templates from a temporary copy of the Supabase config after `supabase config pull --remote=jmzpqfgbjigbxkuofaae --remote-label project-b` and `supabase config diff --remote=jmzpqfgbjigbxkuofaae` show that only the approved invite and magic-link template values differ. Push only after reviewing that diff. Never push localhost Auth URLs, SMTP, sender settings, rate limits, or other Auth configuration. Do not use `--reveal` or print secret values.

## Runtime and build configuration

The mobile app uses Project B's publishable Supabase key; the public website calls the same Project B REST and Edge Function endpoints. No service-role key is bundled. The existing `preview` EAS profile is an internal APK build, not the final production build. `app.config.js` expects EAS file variable `GOOGLE_SERVICES_JSON` and restricted secret `GOOGLE_MAPS_ANDROID_API_KEY`; remote push also needs the existing Android FCM V1 credential uploaded to the existing EAS project. Never add Firebase or signing JSON files to Git.

The `notification-worker` handles the existing notification outbox, provider tickets and receipts, retry state, and invalid-token cleanup. Its schedule is the release-candidate workflow `.github/workflows/notification-worker.yml`, every five minutes, serialized, with no GitHub token permission. It calls only Project B and requires the GitHub Actions repository secret `NOTIFICATION_WORKER_SECRET` to match the existing Supabase function secret. It does not call location cleanup; Project B's existing `pg_cron` job handles that separately. Push delivery is supplementary, not an emergency guarantee.

## Website deployment and recovery

Deploy through the existing Vercel project only after the database RPC is available. First deploy a preview, check its build and domain configuration, verify the public contact endpoint returns only confirmed contacts and leaves 911 independent, then promote that reviewed deployment. Confirm `www.qralalay.app` serves the intended deployment and assistance status/cancellation still target Project B.

Keep the existing source recovery bundle and protected database backup outside Git and cloud-synchronized folders. For database recovery, restore only into an isolated database for rehearsal; never restore an older dump over live Project B. If a candidate migration fails, stop writes only if required for safety and use a new forward repair migration after reviewing the partial state. Roll the website back to the prior Vercel deployment if its post-deploy checks fail. Preserve logs without request capabilities, QR tokens, resident data, locations, or credentials.

## Verification limits

The mobile and web automated suites and local web production build pass at this checkpoint. GitHub isolated database/Edge tests, hosted migrations, notification-worker deployment, Auth-template deployment, Vercel preview/production verification, and real email/push delivery are release gates, not completed claims. Do not start Expo automatically, run a final APK build, or describe Expo Go testing as remote-push acceptance.
