const { test } = require('node:test');
const assert = require('node:assert/strict');

test('status refresh preserves the locally captured point and saved address only when server confirms it', async () => {
  const { mergeInitialLocationStatus } = await import('../src/services/locationPresentation.js');
  const current = {
    shared: true, retained: true, latitude: 14.6, longitude: 120.97,
    accuracy: 8, capturedAt: '2026-12-06T03:56:46Z',
    estimatedAddress: 'Juan Luna Street, Tondo, Manila', addressStatus: 'resolved',
  };
  const refreshed = mergeInitialLocationStatus(current, {
    initialLocationSubmitted: true, initialLocationRetained: true,
  });
  assert.equal(refreshed.estimatedAddress, current.estimatedAddress);
  assert.equal(refreshed.latitude, current.latitude);
  assert.equal(refreshed.capturedAt, current.capturedAt);
  assert.equal(refreshed.pending, false);

  assert.deepEqual(mergeInitialLocationStatus(current, {
    initialLocationSubmitted: false, initialLocationRetained: false,
  }), { shared: false, retained: false });

  const temporary = mergeInitialLocationStatus(current, {
    initialLocationSubmitted: true, initialLocationRetained: true,
  });
  assert.equal(temporary.shared, true);
  assert.equal(temporary.retained, true);
  assert.equal(temporary.latitude, current.latitude);
  assert.equal(temporary.estimatedAddress, current.estimatedAddress);
  assert.deepEqual(mergeInitialLocationStatus(current, {
    initialLocationSubmitted: true, initialLocationRetained: false,
  }), { shared: true, retained: false, pending: false });
});

test('coordinate fallback accepts valid GPS pairs and rejects invalid values', async () => {
  const { formatLocationCoordinates } = await import('../src/services/locationPresentation.js');
  assert.equal(formatLocationCoordinates(14.601234, 120.971234), '14.60123, 120.97123');
  assert.equal(formatLocationCoordinates(91, 120), null);
  assert.equal(formatLocationCoordinates(null, 120), null);
});
