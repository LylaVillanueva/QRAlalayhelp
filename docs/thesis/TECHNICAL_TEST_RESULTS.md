# Technical Test Results

**Snapshot date:** 6 December 2026. These are engineering tests, not participant research results.

## Automated results

| Target | Result | Evidence / limit |
|---|---:|---|
| Isolated PostgreSQL migration application | 36 migrations applied | GitHub Actions run #126; fresh isolated Supabase stack, not Project A/B |
| Database assertions | 671 passed | 19 database suites in run #126 |
| Edge Function tests | 36 passed | Run #126; local Deno suite also passed 36/36 |
| Browser integration | 1 passed | Run #126 against isolated Supabase; synthetic response, not physical-device testing or a Photon request |
| Mobile unit/integration tests | 212/212 passed | Local `QRAlalay-Mobile` suite after location presentation/privacy regressions were added |
| Website tests | 56/56 passed | Local `QRAlalay-Web` suite after status-state and coordinate-fallback regressions were added |
| Website build | Passed | Vite production build with `VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED=false`; current local UI source |
| Edge Function tests | 36/36 passed | Local `deno test --allow-env` over all Supabase Edge `*.test.ts` files; no function source changed |
| Mobile/Web JSX syntax | Passed | Babel parser on changed JSX modules; this does not replace a device build or acceptance test |
| Expo Doctor | 21/21 recorded passed | Recorded in 2026-12-05 release document; not re-run in this final check |
| Production migration ledger | 36 applied through `20261206120000` | Read-only pooler query explicitly targeted Project B after deployment |
| Production history RPC grants | Authenticated only | Read-only SQL: all three history RPCs deny anon and service_role |
| Production address consent/point RPC grants | Service role only | Read-only SQL: both new RPCs deny anon and authenticated |
| Production retention policy | `pending_review` | Read-only SQL; no duration/reference/approval timestamps |
| Production location-share function | v11; `verify_jwt=false` | Supabase function listing explicitly targeted Project B |
| Photon production gate | Disabled | Secret absent; server default is off; Vercel build flag explicitly false |
| Production website reachability | HTTP 200 | `www.qralalay.app`; Vercel `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` READY |
| Production website bundle | Verified | Contains Project B, not Project A; disabled-lookup state and resolver contract from the deployed `e42011c` release. It does not contain the current feature-branch location UI changes. Vercel metadata has no Git SHA. |
| Protected database backup | Archive/checksum valid | Private 2026-12-06 custom-format dump; `pg_restore --list` parsed 950 entries. No restore rehearsal or fresh Storage object snapshot was done. |

## Location history test coverage

The isolated location suite executes the address-history RPC under a fictional authorized database principal, verifies permission denials, verifies stored address/coordinate pairing, checks an available-history status, checks a closed case, and checks declined/disabled/deleted/expired state behavior. Run #126 also completed the browser request/status/live-consent/stop/cancel path against isolated Supabase. These tests do not establish that a signed-in production mobile session can retrieve a production case.

Production privilege evidence on 2026-12-06:

| RPC | anon execute | authenticated execute | service_role execute |
|---|---:|---:|---:|
| `list_case_location_history` | No | Yes | No |
| `list_case_location_history_with_addresses` | No | Yes | No |
| `list_case_location_history_status` | No | Yes | No |

## Location history error diagnosis

The previously missing `list_case_location_history_with_addresses(uuid)` function was added by `20261205160000` and is present in production. The status RPC was added by `20261205170000` and is present. Anonymous requests are denied, as intended. Both failures and denials cannot be reproduced as the reported authenticated app error without an authorized session, a fictional case, and sanitized response code/message.

The deployed production mobile behavior was not reproduced in an authenticated phone session. The current development implementation reads live/current points separately, merges them with returned history by requester and point IDs, and does not let an empty history result or disabled history policy hide an eligible current point. Historical reads are deferred until the authorized viewer opens Location history. Current/history/status errors show distinct states with sanitized codes only; raw responses, credentials, and coordinates are not included in error messages. The web/mobile public status refresh also preserves captured coordinates/address only while the server confirms temporary availability, and clears them on server rejection or unavailability.

## Address lookup release check

Migration `20261206120000_optional_external_address_lookup.sql` is deployed. `location-share` v11 validates the capability/consent RPC before checking the default-off flag. The production flag is absent and the Vercel build flag was false. The production HTTP 200 asset contains the Project B URL, not Project A, and the English/Filipino disabled-lookup notice plus the address resolver contract. The lookup opt-in is not offered to real participants; GPS and landmark submission do not depend on it. Isolated browser tests return synthetic data through a mocked Edge Function route, and Edge tests stub Photon. No real Photon request or new production assistance request was made.

## Physical-device execution record

No phone test was run in this session. All items in [Physical Device Acceptance Checklist](PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md) remain **Not run** until a tester records device/build/date, result, and evidence. The current UI changes are not a claim of physical-device success.

## Reproduction commands

From the authoritative repository:

```sh
cd QRAlalay-Mobile && npm test
cd ../QRAlalay-Web && npm test
cd ../QRAlalay-Web && npm run build
```

The GitHub Actions run is linked from the evidence index. Do not use production credentials in CI.
