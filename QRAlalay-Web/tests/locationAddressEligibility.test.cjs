const { test } = require('node:test');
const assert = require('node:assert/strict');

const accepted = {
  hasCapturedPoint: true,
  addressLookupConsented: true,
  initialLocationSubmitted: true,
  locationShareToken: 'capability',
};

test('browser address lookup requires separate recorded consent and server-accepted GPS', async () => {
  const { canResolveInitialLocationAddress } = await import('../src/services/locationAddressEligibility.js');
  assert.equal(canResolveInitialLocationAddress(accepted), true);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, addressLookupConsented: false }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, initialLocationSubmitted: false }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, initialLocationSubmitted: undefined }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, locationShareToken: null }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, hasCapturedPoint: false }), false);
});
