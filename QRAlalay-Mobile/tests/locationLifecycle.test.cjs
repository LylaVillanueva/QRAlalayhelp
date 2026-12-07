// Source checks for the location lifecycle rules (backend contract 6c31b75).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const screen = read('screens/shared/BystanderPublicWebScreen.js');
const card = read('components/CaseLocationCard.js');
const liveLocation = read('services/liveLocation.js');
const body = (source, name) => {
  const start = source.indexOf(`async function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  return source.slice(start, source.indexOf('\n  }\n', start));
};

test('submitting a request never starts live sharing', () => {
  const submit = body(screen, 'submitRequest');
  assert.doesNotMatch(submit, /startLocationShare|liveSession\.start|liveSession\.resume|watchPositionAsync/);
  assert.match(submit, /deviceCapturedAt: point\.capturedAt/);
  assert.match(submit, /locationState: 'off'/);
});

test('the initial location is a single reading, not a watcher', () => {
  const capture = body(screen, 'collectLocationAfterConsent');
  assert.match(capture, /recordLocationConsentDecision\(token, 'one_time_gps', true/);
  assert.ok(capture.indexOf('recordLocationConsentDecision') < capture.indexOf('Location.getCurrentPositionAsync'));
  assert.match(capture, /getCurrentPositionAsync/);
  assert.doesNotMatch(capture, /watchPositionAsync/);
  // The only watcher is the live-session adapter.
  assert.equal([...screen.matchAll(/watchPositionAsync\(/g)].length, 1);
  assert.match(screen, /function watchExpoPosition/);
});

test('live sharing starts and resumes only from confirmed dialogs', () => {
  assert.match(screen, /function confirmStartLive[\s\S]*?AppAlert\.alert\(t\('confirmLiveTitle'\)/);
  assert.match(screen, /onPress: \(\) => void startLive\(\)/);
  assert.match(screen, /onPress: \(\) => void liveSession\.resume\(\)/);
  assert.equal([...screen.matchAll(/liveSession\.start\(/g)].length, 1);
  assert.equal([...screen.matchAll(/liveSession\.resume\(/g)].length, 1);
});

test('returning to the app never resumes sharing automatically', () => {
  const handler = screen.slice(screen.indexOf("AppState.addEventListener('change'"), screen.indexOf("AppState.addEventListener('change'") + 200);
  assert.match(handler, /liveSession\.pause\(\)/);
  assert.doesNotMatch(handler, /resume|start/);
});

test('the request screen uses branded dialogs, not window.confirm or window.alert', () => {
  assert.doesNotMatch(screen, /window\.(confirm|alert)/);
});

test('cancellation follows the server deadline and uses a destructive confirmation', () => {
  assert.match(screen, /Date\.parse\(result\.cancellableUntil\) > Date\.now\(\)/);
  assert.match(screen, /style: 'destructive', onPress: \(\) => void performCancelAlert\(\)/);
});

test('case card reads the location history RPC and keeps requesters separate', () => {
  assert.match(card, /api\.listCaseLocationHistory\(alert\.id\)/);
  assert.match(card, /api\.listCaseLocationHistoryStatus\(alert\.id\)/);
  assert.match(card, /historyStatusLabel/);
  assert.match(card, /detailsOpen \? t\('locStatusHistoryUnclear'\) : t\('locOpenHistoryToCheck'\)/);
  assert.match(card, /groupRequesterHistory/);
  assert.match(card, /accessibilityRole="tablist"/);
  assert.match(card, /sanitizeLocationRpcError\(.*history\.reason/);
  assert.match(card, /locHistoryNotAuthorized/);
  assert.match(card, /locHistoryUnavailable/);
  // Points are separate markers; no line or shape layers join them.
  assert.doesNotMatch(card, /LineLayer|ShapeSource|Polyline/);
});

test('case card merges current points even after an empty successful history response and shows sanitized RPC codes', () => {
  assert.match(card, /groupRequesterHistory\(requesterRows, historyRows\)/);
  assert.doesNotMatch(card, /const evidence = historyUnavailable/);
  assert.match(card, /allowRequesterLocations \? 'list_case_request_locations'/);
  assert.match(card, /sanitizeLocationRpcError\(rpcName, error\)/);
  assert.match(card, /historyErrorCode/);
  assert.match(card, /refreshErrorCode \? ` \(\$\{refreshErrorCode\}\)` : ''/);
  assert.doesNotMatch(card, /history\.reason\.message|current\.reason\.message|historyStatus\.reason\.message/);
});

test('case card never invents a requester initial point from case-level scan or latest fields', () => {
  assert.doesNotMatch(card, /alert\.scan_latitude|alert\.scan_longitude|requestSessionId: 'scan'/);
  assert.match(card, /groupRequesterHistory\(requesterRows, historyRows\)/);
});

test('stored estimates and native fallback display readable addresses without requesting viewer GPS', () => {
  const summary = card.slice(card.indexOf('{point && <View style={styles.summary}>'));
  assert.ok(summary.indexOf('locationSummary.estimatedAddress') < summary.indexOf('locationSummary.landmark'));
  assert.ok(summary.indexOf('locationSummary.landmark') < summary.indexOf('locationSummary.updatedAt'));
  assert.doesNotMatch(card, /home_address|homeAddress|resident\.address/);
  assert.match(card, /buildLocationSummary\(pointWithResolvedAddress\)/);
  assert.match(card, /locationSummary\.estimatedAddress/);
  assert.match(card, /locationSummary\.landmark/);
  assert.match(card, /locationSummary\.updatedAt/);
  assert.match(card, /locationSummary\.accuracyMeters/);
  assert.match(card, /t\('locCoordinates', \{ value: coordinatesText\(item\.latitude, item\.longitude\) \}\)/);
  assert.match(card, /when\(item\.serverReceivedAt\).*t\('locLastUpdated'/);
  assert.match(card, /if \(!allowRequesterLocations\) return undefined/);
  assert.match(card, /resolveNativeAddress\(Location, Platform\.OS, target\)/);
  assert.doesNotMatch(card, /requestForegroundPermissionsAsync|getCurrentPositionAsync|watchPositionAsync/);
});

test('address resolution uses native OS geocoding on mobile and separate consent for optional Photon lookup', () => {
  assert.doesNotMatch(card, /getCurrentPositionAsync|watchPositionAsync/);
  const capture = body(screen, 'collectLocationAfterConsent');
  assert.match(capture, /recordLocationConsentDecision\(\s*token, 'external_address_lookup', wantsAddressLookup/);
  assert.match(capture, /resolveNativeAddress\(Location, Platform\.OS, point\)/);
  const requestSubmit = body(screen, 'submitRequest');
  assert.match(requestSubmit, /initialEstimatedAddress: capture\.resolvedAddress \|\| null/);
  assert.match(requestSubmit, /locationDescription: landmark\.trim\(\) \|\| null/);
  assert.match(requestSubmit, /canResolveInitialLocationAddress\(/);
  assert.match(requestSubmit, /initialLocationSubmitted: submittedRequest\?\.initialLocationSubmitted/);
  assert.match(requestSubmit, /api\.resolveInitialLocationAddress\(submittedRequest\.locationShareToken\)/);
  assert.match(screen, /resolveAddress:\s*async\s*\(point\)/);
  assert.match(liveLocation, /saveLocationAddress\(addressToken, point\.updateId, cleanAddress\)/);
  assert.doesNotMatch(screen, /resident\.address|homeAddress/);
});

test('the case card has honest empty states for closed cases and requesters without a location', () => {
  assert.match(card, /locClosedNoHistory/);
  assert.match(card, /locNoRequesterLocation/);
  assert.match(card, /locHistoryUnavailable/);
  assert.match(card, /locHistoryStatusUnavailable/);
  for (const key of ['locStatusHistoryAvailable', 'locStatusRetentionDeclined', 'locStatusRetentionExpired',
    'locStatusEvidenceDeleted', 'locStatusRetentionDisabled', 'locSubmissionUnknown']) {
    assert.ok(read('constants/translations.js').includes(`${key}:`), `${key} is translated`);
  }
});
