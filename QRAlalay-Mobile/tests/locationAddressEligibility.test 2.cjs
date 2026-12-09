const { test } = require('node:test');
const assert = require('node:assert/strict');
const { canResolveInitialLocationAddress } = require('../utils/locationAddressEligibility');

const accepted = {
  hasCapturedPoint: true,
  addressLookupConsented: true,
  initialLocationSubmitted: true,
  locationShareToken: 'capability',
};

test('address lookup requires recorded opt-in and server acceptance of the initial GPS point', () => {
  assert.equal(canResolveInitialLocationAddress(accepted), true);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, addressLookupConsented: false }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, initialLocationSubmitted: false }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, initialLocationSubmitted: undefined }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, locationShareToken: null }), false);
  assert.equal(canResolveInitialLocationAddress({ ...accepted, hasCapturedPoint: false }), false);
});
