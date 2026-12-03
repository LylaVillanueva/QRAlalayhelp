const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  OPENFREEMAP_ATTRIBUTION,
  OPENFREEMAP_STYLE_URL,
  boundsForLocations,
  coordinatesForMap,
  directionsUrlForLocation,
  hasUsableCoordinates,
  locationState,
  resolveMapStyleUrl,
} = require('../components/locationMapUtils');

const now = Date.parse('2026-12-03T00:00:00.000Z');
const point = (lastSharedAt, extra = {}) => ({
  requesterNumber: 1,
  state: 'live',
  latitude: 14.61,
  longitude: 120.98,
  lastSharedAt: new Date(lastSharedAt).toISOString(),
  ...extra,
});

test('OpenFreeMap style resolver allows only unkeyed HTTPS OpenFreeMap styles', () => {
  assert.equal(resolveMapStyleUrl(undefined), OPENFREEMAP_STYLE_URL);
  assert.equal(resolveMapStyleUrl(OPENFREEMAP_STYLE_URL), OPENFREEMAP_STYLE_URL);
  assert.equal(resolveMapStyleUrl('http://tiles.openfreemap.org/styles/liberty'), OPENFREEMAP_STYLE_URL);
  assert.equal(resolveMapStyleUrl('https://tiles.openfreemap.org/styles/liberty?key=secret'), OPENFREEMAP_STYLE_URL);
  assert.equal(resolveMapStyleUrl('https://paid-provider.example/style?key=secret'), OPENFREEMAP_STYLE_URL);
});

test('map markers use longitude then latitude and reject invalid positions', () => {
  assert.deepEqual(coordinatesForMap({ latitude: '14.61', longitude: '120.98' }), [120.98, 14.61]);
  assert.equal(coordinatesForMap({ latitude: 91, longitude: 120.98 }), null);
  assert.equal(hasUsableCoordinates({ source: 'share', state: 'stopped', latitude: 14.61, longitude: 120.98 }), false);
});

test('independent requester states retain live, stale, last-known and historical distinctions', () => {
  assert.equal(locationState(point(now - 30_000), now), 'live');
  assert.equal(locationState(point(now - 3 * 60_000), now), 'stale');
  assert.equal(locationState(point(now - 31 * 60_000), now), 'stopped');
  assert.equal(locationState({ ...point(now), state: 'stopped', locationStatus: 'last_known' }, now), 'last_known');
  assert.equal(locationState({ ...point(now), state: 'stopped', locationStatus: 'historical' }, now), 'historical');
  assert.equal(locationState({ state: 'live', latitude: 14.61, longitude: 120.98 }, now), 'unavailable');
});

test('multiple locations produce padded MapLibre bounds without exposing request identifiers', () => {
  const locations = [
    { latitude: 14.60, longitude: 120.97, requesterNumber: 1, requestToken: 'private-one' },
    { latitude: 14.62, longitude: 120.99, requesterNumber: 2, requestToken: 'private-two' },
  ];
  const bounds = boundsForLocations(locations);
  assert.ok(bounds[0] < 120.97);
  assert.ok(bounds[1] < 14.60);
  assert.ok(bounds[2] > 120.99);
  assert.ok(bounds[3] > 14.62);
  assert.equal(boundsForLocations([]), null);
});

test('map attribution names the actual data providers and directions remain external Google Maps URLs', () => {
  assert.match(OPENFREEMAP_ATTRIBUTION, /OpenFreeMap/);
  assert.match(OPENFREEMAP_ATTRIBUTION, /OpenMapTiles/);
  assert.match(OPENFREEMAP_ATTRIBUTION, /OpenStreetMap contributors/);
  assert.equal(directionsUrlForLocation({ latitude: 14.61, longitude: 120.98 }),
    'https://www.google.com/maps/dir/?api=1&destination=14.61,120.98');
  assert.equal(directionsUrlForLocation({ latitude: 91, longitude: 120.98 }), null);
});
