// Source checks for the location lifecycle rules (backend contract 6c31b75).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const screen = read('screens/shared/BystanderPublicWebScreen.js');
const card = read('components/CaseLocationCard.js');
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
  const capture = body(screen, 'captureLocation');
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
  assert.match(card, /groupRequesterHistory/);
  assert.match(card, /accessibilityRole="tablist"/);
  // Points are separate markers; no line or shape layers join them.
  assert.doesNotMatch(card, /LineLayer|ShapeSource|Polyline/);
});

test('a resolved address is shown before the point status label', () => {
  const summary = card.slice(card.indexOf('{point ? <View style={styles.summary}>'));
  assert.ok(summary.indexOf('nearbyAddress') < summary.indexOf('pointStateLabel(point, t)'));
  assert.match(card, /never substitutes the recipient's home address/);
});

test('the case card has honest empty states for closed cases and requesters without a location', () => {
  assert.match(card, /locClosedNoHistory/);
  assert.match(card, /locNoRequesterLocation/);
  assert.match(card, /locHistoryUnavailable/);
});
