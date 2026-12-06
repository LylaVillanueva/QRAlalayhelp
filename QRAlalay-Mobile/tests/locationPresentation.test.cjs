const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildLocationSummary } = require('../utils/locationPresentation');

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
