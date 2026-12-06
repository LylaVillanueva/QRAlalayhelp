# Technical Test Results

**Snapshot date:** 6 December 2026. These are engineering tests, not participant research results.

## Automated results

| Target | Result | Evidence / limit |
|---|---:|---|
| Isolated PostgreSQL migration application | 36 migrations applied | GitHub Actions run #123; fresh isolated Supabase stack, not Project A/B |
| Database assertions | 671 passed | 19 database suites in run #123 |
| Edge Function tests | 36 passed | Run #123; local Deno suite also passed 36/36 |
| Browser integration | 1 passed | Run #123 against isolated Supabase; synthetic response, not physical-device testing or a Photon request |
| Mobile unit/integration tests | 205/205 passed | Local `QRAlalay-Mobile` test command |
| Website tests | 54/54 passed | Local `QRAlalay-Web` test command |
| Website build | Passed | Vite production build with `VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED=false` |
| Expo Doctor | 21/21 recorded passed | Recorded in 2026-12-05 release document; not re-run in this final check |
| Production migration ledger | 36 applied through `20261206120000` | Read-only pooler query explicitly targeted Project B after deployment |
| Production history RPC grants | Authenticated only | Read-only SQL: all three history RPCs deny anon and service_role |
| Production address consent/point RPC grants | Service role only | Read-only SQL: both new RPCs deny anon and authenticated |
| Production retention policy | `pending_review` | Read-only SQL; no duration/reference/approval timestamps |
| Production location-share function | v11; `verify_jwt=false` | Supabase function listing explicitly targeted Project B |
| Photon production gate | Disabled | Secret absent; server default is off; Vercel build flag explicitly false |
| Production website reachability | HTTP 200 | `www.qralalay.app`; Vercel `dpl_AFLjzPB2XTFPYNpRdxrtGjf7QCir` READY |
| Production website bundle | Verified | Contains Project B, not Project A; current consent/disabled state and resolver contract. Vercel metadata has no Git SHA; source commit used was `e42011c`. |
| Protected database backup | Archive/checksum valid | Private 2026-12-06 custom-format dump; `pg_restore --list` parsed 950 entries. No restore rehearsal or fresh Storage object snapshot was done. |

## Location history test coverage

The isolated location suite executes the address-history RPC under a fictional authorized database principal, verifies permission denials, verifies stored address/coordinate pairing, checks an available-history status, checks a closed case, and checks declined/disabled/deleted/expired state behavior. The test suite does not establish that a signed-in production mobile session can successfully retrieve a production case.

Production privilege evidence on 2026-12-06:

| RPC | anon execute | authenticated execute | service_role execute |
|---|---:|---:|---:|
| `list_case_location_history` | No | Yes | No |
| `list_case_location_history_with_addresses` | No | Yes | No |
| `list_case_location_history_status` | No | Yes | No |

## Location history error diagnosis

The previously missing `list_case_location_history_with_addresses(uuid)` function was added by `20261205160000` and is present in production. The status RPC was added by `20261205170000` and is present. Anonymous requests are denied, as intended. Both failures and denials cannot be reproduced as the reported authenticated app error without an authorized session, a fictional case, and sanitized response code/message.

Current mobile behavior uses `Promise.allSettled` for current, history, and status reads. It preserves current locations when history fails and displays an unavailable state plus allowlisted RPC name and sanitized SQL/PostgREST code or HTTP status. Raw error messages, bodies, credentials, and location data are not displayed. The production authenticated runtime was not exercised here, so no current phone failure was diagnosed.

## Address lookup release check

Migration `20261206120000_optional_external_address_lookup.sql` is deployed. `location-share` v11 validates the capability/consent RPC before checking the default-off flag. The production flag is absent and the Vercel build flag was false. The production HTTP 200 asset contains the Project B URL, not Project A, and the English/Filipino disabled-lookup notice plus the address resolver contract. The lookup opt-in is not offered to real participants; GPS and landmark submission do not depend on it. Isolated browser tests return synthetic data through a mocked Edge Function route, and Edge tests stub Photon. No real Photon request or new production assistance request was made.

## Physical-device execution record

No phone test was run in this session. All items in [Physical Device Acceptance Checklist](PHYSICAL_DEVICE_ACCEPTANCE_CHECKLIST.md) remain **Not run** until a tester records device/build/date, result, and evidence.

## Reproduction commands

From the authoritative repository:

```sh
cd QRAlalay-Mobile && npm test
cd ../QRAlalay-Web && npm test
cd ../QRAlalay-Web && npm run build
```

The GitHub Actions run is linked from the evidence index. Do not use production credentials in CI.
