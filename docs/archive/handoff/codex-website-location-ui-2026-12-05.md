# Handoff to Codex: website UI and location lifecycle frontend (2026-12-05)

## Branch and commits

- Branch: `frontend/website-location-ui-20261205` (local only, not pushed).
- Base: `6c31b75` (`backend/location-lifecycle-evidence-20261204`), which already contains `778d5be` (Recipient terminology).
- Frontend commits on top of the base, oldest first:

| Commit | Scope |
| --- | --- |
| `bfb6469` | Website services: one-time GPS capture, consent-based live session controller, API contract fields |
| `5cc71d8` | Website UI: approved homepage, request form, confirmation, live states, branded dialogs, EN/FIL, privacy text |
| `00f8e3b` | Website: one fresh GPS reading when the live watcher goes quiet |
| `0474af6` | Mobile: consent-based requester location and per-requester case history |
| this commit | This handoff document |

Nothing was pushed or deployed. No migration, Edge Function, retention setting, capability handling, backend location service or authorization rule was changed. Expo was not started and no APK was built. The draft PR was not touched.

## Contract integration (`docs/architecture/location-history-api-contract.md`)

| Contract rule | Website | Mobile |
| --- | --- | --- |
| Submission never starts sharing | `ScanPage.submit` never calls `location-share` (tests: `api.test.cjs`, `uiContract.test.cjs`) | `submitRequest` saves `locationState: 'off'` and never starts the watcher (`locationLifecycle.test.cjs`) |
| One-shot initial fix with `deviceCapturedAt` | `navigator.geolocation.getCurrentPosition` (`geolocation.js`) | `Location.getCurrentPositionAsync` |
| `explicitConsent: true` on start and renew | `api.js` | `supabaseApi.js` |
| Stable `updateId` per fix, reused on retry | `liveLocation.js` | same controller (`services/liveLocation.js`, kept identical by a test) |
| Throttled response keeps sharing active | retries the same update ID after `retryAfterSeconds` | same |
| No resume on visibility/foreground | `visibilitychange` only pauses | `AppState` only pauses |
| Resume needs fresh confirmation; renew stopped/expired sessions first | Resume dialog; `renewFirst` for stopped, ended, limit, unavailable, stopFailed | same, with AppAlert |
| Per-requester markers, sessions not mixed | n/a | `CaseLocationCard` requester tabs; initial ring, earlier-update dots, latest pin; no lines |
| Order by server receipt, sequence, update ID | n/a | `components/locationHistory.js` (`locationHistory.test.cjs`) |
| Resolved address before status label; landmark separate; never the home address | n/a | `CaseLocationCard` summary |
| Points labelled as reported requester locations | disclosure text | "Reported by requester N. Not a confirmed location of the recipient." |
| Expanded history stays disabled | history checkbox renders only if `policy.enabled` | same |

"Active" / "ON" is shown only after the server accepts an update (`accepted: true`). It is never shown when the start call merely succeeds.

## Changed files

Website (`QRAlalay-Web/`):
- `src/services/geolocation.js`, `src/services/api.js`, `src/services/liveLocation.js` (new)
- `src/components/Dialog.jsx` (new), `src/components/LocationPanel.jsx` (new), `src/components/CallActions.jsx`, `src/components/Icon.jsx`, `src/components/PageLayout.jsx`
- `src/pages/HomePage.jsx`, `src/pages/ScanPage.jsx`
- `src/i18n.jsx`, `src/index.css`, `src/content/legal.js`
- `tests/api.test.cjs`, `tests/geolocation.test.cjs`, `tests/liveLocation.test.cjs` (new), `tests/uiContract.test.cjs` (new)

Mobile (`QRAlalay-Mobile/`):
- `services/supabaseApi.js`, `services/liveLocation.js` (new, copy of the website controller)
- `screens/shared/BystanderPublicWeb.js`
- `components/CaseLocationCard.js`, `components/locationHistory.js` (new)
- `constants/translations.js`, `constants/auditTypes.js`, `constants/legalContent.js`
- `tests/supabaseApi.test.cjs`, `tests/liveLocation.test.cjs` (new), `tests/locationHistory.test.cjs` (new), `tests/locationLifecycle.test.cjs` (new)

## Test results (at `0474af6`)

| Check | Result |
| --- | --- |
| Website `npm test` | 48 / 48 pass |
| Website `npm run build` | passes |
| Mobile `npm test` | 170 / 170 pass |
| Mobile syntax (babel-preset-expo transform of changed files) | passes |
| Mobile undefined/unused identifiers (one-off ESLint, changed files) | no findings |
| Translation parity, placeholders, every `t()` key defined | pass on web and mobile |
| Rendered website (Chromium, 360 and 390 px, EN and FIL, 53 screens) | no horizontal overflow, no touch target under 44 px, no unlabelled field or control, one `h1` per page, no page errors |

Rendered previews: https://claude.ai/artifact/VQxaYZkiW5Cfw3LcSxnMLS (fixture responses shaped like the contract; no real backend was called).

Rendering caught a real bug that unit tests missed: the live controller's default timers called `setInterval` with the wrong receiver, so browsers threw "Illegal invocation" and live sharing could never start. It is fixed in `bfb6469`, and a regression test emulates the browser behaviour.

Not verified: the mobile screens were not run on a device or simulator (Expo was not started). Test live sharing on a development build before release, including permission prompts, background/foreground pause and the MapLibre markers.

## Unresolved backend requirements

1. **No end reason or expiry on `status`.** `location-share` `status` returns only `{ sharing }`. The website and app cannot tell "you stopped it", "30 minutes passed", "case closed" and "request cancelled" apart, and they cannot show the time left. Both show a generic "Live location ended". Request: add `endReason` (`stopped`, `expired`, `case_closed`, `request_cancelled`, `safety_stopped`) and `expiresAt` to `status`, and `expiresAt` to `start`/`renew`.
2. **Update rejection reason is dropped.** The database returns a reason (`too_soon`, `session_limit`, `session_inactive`, `request_inactive`, `case_closed`), but the Edge Function does not pass it on. The client currently infers:
   - throttled: `accepted: false`, `sharing: true` with `retryAfterSeconds`
   - session limit: `accepted: false`, `sharing: true`, no retry hint
   - ended: `sharing: false`

   Request: include `reason` in the update response.
3. **Recovered requests cannot show their initial point state.** After a reload, the requester page does not know whether an initial location was sent, so that row is hidden. Request (optional): a boolean `initialLocationShared` (no coordinates) in `public-assistance-status`.
4. **Audit titles were missing for actions added in `6c31b75`.** Before this branch, `QRAlalay-Mobile/tests/auditLog.test.cjs` failed at `6c31b75` with "public_location.initial_received has no title". This was verified in a clean worktree. The frontend now maps:
   - `public_location.initial_received` to a new "Initial location received" title
   - `public_location.case_closed_stopped` to "Location sharing stopped"
   - `public_location.history_points_erased_cancelled`, `history_points_erased_withdrawal` and `history_points_expired` to "Location history erased"
   - `assistance_case.location_history_viewed` to "Past location viewed"

   Please confirm the wording, and add titles alongside any future action.
5. **Latest-point semantics.** When the latest point is already a retained history point, `list_case_location_history` returns it only as that history row, with `record_state` live, stale or last_known. The client treats that row as the latest point (`pickLatest`). Please confirm this is intended and stable.
6. **Policy endpoint failure.** If `location-share` `policy` cannot be verified, live sharing is still offered (it does not depend on history), but the history option stays hidden. Please confirm this is acceptable.
7. **Closed cases.** With the history policy `pending_review`, closed cases return no rows, so case details show "Precise locations are removed when the case closes…". No action is needed unless the intended display differs.
8. **Stationary devices.** iOS and some browsers send no positions while the phone is still. While sharing, the client takes one fresh GPS reading after 45 s without an accepted point. That is a real new fix with its own update ID; old points are never re-sent. With the 15 s throttle and the 120-update limit, a 30-minute session uses at most 120 accepted points. Please confirm the limit still suits this pattern.
9. **`EXPLICIT_CONSENT_REQUIRED`** has no friendly message on either client, because the UI never sends a start without consent. If the server can return it for other reasons, please tell us which ones.

## Notes for review

- `QRAlalay-Mobile/services/liveLocation.js` must stay identical to `QRAlalay-Web/src/services/liveLocation.js` apart from the first comment line. `tests/liveLocation.test.cjs` on mobile fails if they drift, whenever both folders are present.
- If `list_case_location_history` is not deployed yet, the mobile card falls back to the current per-requester rows and the legacy scan point, and shows "Location history could not be loaded". It does not fail.
- The website build used for previews pointed at a non-existent `preview-fixture.supabase.co`; all requests were answered locally. The production build reads the existing `.env.local`, which was not changed.
