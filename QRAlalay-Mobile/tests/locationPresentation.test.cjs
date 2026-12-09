const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildLocationSummary, mergeInitialLocationStatus } = require('../utils/locationPresentation');

test('estimated address and reported landmark remain separate summary fields', () => {
  const summary = buildLocationSummary({
    latitude: 14.601234,
    longitude: 120.971234,
    estimatedAddress: '  Juan Luna Street, Tondo, Manila  ',
    locationDescription: 'Near the chapel',
    serverReceivedAt: '2026-12-05T19:56:46Z',
    deviceCapturedAt: '2026-12-05T19:56:40Z',
    accuracyMeters: 8,
  });
  assert.equal(summary.estimatedAddress, 'Juan Luna Street, Tondo, Manila');
  assert.equal(summary.landmark, 'Near the chapel');
  assert.equal(summary.updatedAt, '2026-12-05T19:56:46Z');
  assert.equal(summary.accuracyMeters, 8);
  assert.equal(summary.coordinates, '14.60123, 120.97123');
});

test('missing address or landmark leaves valid coordinate fallback intact', () => {
  const summary = buildLocationSummary({
    latitude: 14.6,
    longitude: 120.97,
    estimatedAddress: null,
    locationDescription: null,
    deviceCapturedAt: '2026-12-05T19:56:40Z',
  });
  assert.equal(summary.estimatedAddress, '');
  assert.equal(summary.landmark, '');
  assert.equal(summary.updatedAt, '2026-12-05T19:56:40Z');
  assert.equal(summary.coordinates, '14.60000, 120.97000');
});

test('invalid coordinates are not exposed as a coordinate fallback', () => {
  assert.equal(buildLocationSummary({ latitude: 91, longitude: 120 })?.coordinates, null);
  assert.equal(buildLocationSummary(null), null);
});

test('server status refresh preserves local address and capture details when it confirms acceptance', () => {
  const current = {
    shared: true, retained: true, latitude: 14.6, longitude: 120.97,
    accuracy: 8, capturedAt: '2026-12-06T11:56:46+08:00',
    estimatedAddress: 'Juan Luna Street, Tondo, Manila', addressStatus: 'resolved',
  };
  const refreshed = mergeInitialLocationStatus(current, {
    initialLocationSubmitted: true, initialLocationRetained: true,
  });
  assert.equal(refreshed.estimatedAddress, current.estimatedAddress);
  assert.equal(refreshed.latitude, current.latitude);
  assert.equal(refreshed.capturedAt, current.capturedAt);
  assert.equal(refreshed.pending, false);
});

test('accepted temporary point stays visible while the server says it is available', () => {
  const current = {
    shared: true, retained: true, latitude: 14.6, longitude: 120.97,
    accuracy: 8, capturedAt: '2026-12-06T11:56:46+08:00',
    estimatedAddress: 'Juan Luna Street, Tondo, Manila', addressStatus: 'resolved',
  };
  const refreshed = mergeInitialLocationStatus(current, {
    initialLocationSubmitted: true, initialLocationRetained: true,
  });
  assert.equal(refreshed.shared, true);
  assert.equal(refreshed.retained, true);
  assert.equal(refreshed.latitude, current.latitude);
  assert.equal(refreshed.longitude, current.longitude);
  assert.equal(refreshed.estimatedAddress, current.estimatedAddress);
});

test('unavailable temporary points are not shown from stale local state', () => {
  const refreshed = mergeInitialLocationStatus({
    shared: true, latitude: 14.6, longitude: 120.97, estimatedAddress: 'Stale local address',
  }, { initialLocationSubmitted: true, initialLocationRetained: false });
  assert.deepEqual(refreshed, { shared: true, retained: false, pending: false });
});

test('incomplete status neither confirms a submission nor erases current capture details', () => {
  const current = { shared: true, latitude: 14.6, longitude: 120.97 };
  assert.equal(mergeInitialLocationStatus(current, { initialLocationRetained: true }), current);
});

test('server rejection clears local point details instead of presenting an unsaved location', () => {
  const refreshed = mergeInitialLocationStatus({ shared: true, latitude: 14.6, estimatedAddress: 'Local only' }, {
    initialLocationSubmitted: false, initialLocationRetained: false,
  });
  assert.deepEqual(refreshed, { shared: false, retained: false });
});
