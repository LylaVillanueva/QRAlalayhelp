const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../utils/locationAddress.js'), 'utf8');
const helper = import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('native address formatting uses only supplied components and removes duplicates', async () => {
  const { formatNativeAddress } = await helper;
  assert.equal(formatNativeAddress({
    name: 'Community Center', streetNumber: '12', street: 'Rizal Street',
    district: 'Barangay 206', subregion: 'Tondo', city: 'Manila',
    region: 'Metro Manila', country: 'Philippines',
  }), 'Community Center, 12 Rizal Street, Barangay 206, Tondo, Manila, Metro Manila, Philippines');
  assert.equal(formatNativeAddress({ name: 'Rizal Street', street: 'Rizal Street' }), 'Rizal Street');
  assert.equal(formatNativeAddress({
    name: '123', streetNumber: '123', street: 'Juan Luna Street',
    district: 'Tondo', city: 'Manila',
    formattedAddress: '123 Juan Luna Street, Barangay 206, Tondo, Manila, Metro Manila',
  }), '123 Juan Luna Street, Barangay 206, Tondo, Manila');
  assert.equal(formatNativeAddress({ formattedAddress: '12 Rizal Street, Manila' }), '12 Rizal Street, Manila');
  assert.equal(formatNativeAddress({}), '');
});

test('Android permission denial prevents native reverse geocoding', async () => {
  const { resolveNativeAddress } = await helper;
  let reverseCalls = 0;
  const locationApi = {
    async getForegroundPermissionsAsync() { return { granted: false, status: 'denied' }; },
    async reverseGeocodeAsync() { reverseCalls += 1; return [{ street: 'Must not be read' }]; },
  };
  assert.deepEqual(await resolveNativeAddress(locationApi, 'android', { latitude: 14.6, longitude: 120.98 }), {
    status: 'permission-required', address: '',
  });
  assert.equal(reverseCalls, 0);
});

test('Android resolves only the supplied request point after foreground permission is already granted', async () => {
  const { resolveNativeAddress } = await helper;
  const calls = [];
  const locationApi = {
    async getForegroundPermissionsAsync() { calls.push('permission'); return { granted: true }; },
    async reverseGeocodeAsync(point) { calls.push(['reverse', point]); return [{ streetNumber: '12', street: 'Rizal Street', city: 'Manila' }]; },
  };
  assert.deepEqual(await resolveNativeAddress(locationApi, 'android', { latitude: 14.6, longitude: 120.98 }), {
    status: 'resolved', address: '12 Rizal Street, Manila',
  });
  assert.deepEqual(calls, ['permission', ['reverse', { latitude: 14.6, longitude: 120.98 }]]);
});

test('iOS resolves without requesting the viewing device location', async () => {
  const { resolveNativeAddress } = await helper;
  let permissionCalls = 0;
  const locationApi = {
    async getForegroundPermissionsAsync() { permissionCalls += 1; return { granted: true }; },
    async reverseGeocodeAsync(point) { return [{ name: `${point.latitude}, ${point.longitude}`, district: 'Tondo' }]; },
  };
  assert.deepEqual(await resolveNativeAddress(locationApi, 'ios', { latitude: 14.6, longitude: 120.98 }), {
    status: 'resolved', address: '14.6, 120.98, Tondo',
  });
  assert.equal(permissionCalls, 0);
});

test('empty, invalid, rejected and unavailable geocoding results have honest fallbacks', async () => {
  const { resolveNativeAddress } = await helper;
  const locationApi = {
    async getForegroundPermissionsAsync() { return { granted: true }; },
    async reverseGeocodeAsync() { return []; },
  };
  assert.deepEqual(await resolveNativeAddress(locationApi, 'ios', { latitude: 14.6, longitude: 120.98 }), {
    status: 'unavailable', address: '',
  });
  assert.deepEqual(await resolveNativeAddress({ reverseGeocodeAsync: async () => { throw new Error('offline'); } }, 'ios', { latitude: 14.6, longitude: 120.98 }), {
    status: 'unavailable', address: '',
  });
  assert.deepEqual(await resolveNativeAddress(locationApi, 'ios', { latitude: null, longitude: 120.98 }), {
    status: 'unavailable', address: '',
  });
  assert.deepEqual(await resolveNativeAddress(locationApi, 'ios', { latitude: 91, longitude: 120.98 }), {
    status: 'unavailable', address: '',
  });
});

test('web uses the requester-entered address because browser geolocation has no reverse-geocoder API', async () => {
  const { resolveNativeAddress } = await helper;
  const noBrowserNetwork = { async reverseGeocodeAsync() { throw new Error('must not call'); } };
  assert.deepEqual(await resolveNativeAddress(noBrowserNetwork, 'web', { latitude: 14.6, longitude: 120.98 }), {
    status: 'unsupported', address: '',
  });
});

test('location cache keys are coordinate based and distance is approximate in meters', async () => {
  const { distanceBetweenLocations, locationAddressKey } = await helper;
  assert.equal(locationAddressKey({ latitude: 14.600001, longitude: 120.980001 }), '14.60000,120.98000');
  assert.equal(locationAddressKey({ latitude: null, longitude: 0 }), '');
  assert.ok(distanceBetweenLocations({ latitude: 14.6, longitude: 120.98 }, { latitude: 14.6001, longitude: 120.98 }) > 10);
  assert.equal(distanceBetweenLocations(null, { latitude: 14.6, longitude: 120.98 }), Number.POSITIVE_INFINITY);
});

test('sanitized diagnostics classify Android permission, missing geocoder, paused geocoder, and IO failures without leaking coordinates', async () => {
  const { resolveNativeAddress, requestNativeGeocoderPermission } = await helper;
  const denied = await resolveNativeAddress({
    async getForegroundPermissionsAsync() { return { granted: false, status: 'undetermined', canAskAgain: true }; },
    async reverseGeocodeAsync() { throw new Error('should not call'); },
  }, 'android', { latitude: 14.6115, longitude: 120.9685 });
  assert.equal(denied.status, 'permission-required');
  assert.equal(denied.diagnostic.errorCode, 'PERMISSION_REQUIRED');
  assert.equal(denied.diagnostic.permissionStatus, 'undetermined');
  assert.equal(JSON.stringify(denied.diagnostic).includes('14.6115'), false);

  const noGeocoder = await resolveNativeAddress({
    async getForegroundPermissionsAsync() { return { granted: true, status: 'granted' }; },
    async reverseGeocodeAsync() { throw new Error('Geocoder service not available on device'); },
  }, 'android', { latitude: 14.6115, longitude: 120.9685 });
  assert.equal(noGeocoder.status, 'unavailable');
  assert.equal(noGeocoder.diagnostic.errorCode, 'NO_GEOCODER');

  const paused = await resolveNativeAddress({
    async getForegroundPermissionsAsync() { return { granted: true, status: 'granted' }; },
    async reverseGeocodeAsync() { throw new Error('Geocoder is not running'); },
  }, 'android', { latitude: 14.6115, longitude: 120.9685 });
  assert.equal(paused.diagnostic.errorCode, 'GEOCODER_PAUSED');

  let asked = 0;
  const granted = await requestNativeGeocoderPermission({
    async getForegroundPermissionsAsync() { return { granted: false, status: 'undetermined', canAskAgain: true }; },
    async requestForegroundPermissionsAsync() { asked += 1; return { granted: true, status: 'granted', canAskAgain: true }; },
  }, 'android');
  assert.equal(asked, 1);
  assert.equal(granted.granted, true);
});
