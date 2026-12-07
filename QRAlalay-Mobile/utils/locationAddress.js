function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function extractBarangayFromFormatted(formatted) {
  const text = clean(formatted);
  if (!text) return '';
  const segments = text.split(',').map(clean).filter(Boolean);
  return segments.find((segment) => /^(?:barangay|brgy\.?)\s+\S+/i.test(segment)) || '';
}

function sanitizeGeocoderError(error) {
  const code = String(error?.code || '');
  const message = String(error?.message || '').toLowerCase();
  if (/unauthori|permission/i.test(code) || /permission|unauthori/.test(message)) return 'PERMISSION_REQUIRED';
  if (/no_?geocode/i.test(code) || /geocoder.*(not present|unavailable|service not available)/.test(message)) return 'NO_GEOCODER';
  if (/paused|not running/.test(message)) return 'GEOCODER_PAUSED';
  if (/ioexception|network|timeout|grpc|dead|unavailable|offline/.test(message)) return 'NETWORK_OR_IO';
  return 'GEOCODER_ERROR';
}

function withDiagnostic(result, diagnostic) {
  Object.defineProperty(result, 'diagnostic', {
    value: diagnostic,
    enumerable: false,
    configurable: true,
  });
  return result;
}

export function formatNativeAddress(result) {
  if (!result || typeof result !== 'object') return '';
  const parts = [];
  const add = (value) => {
    const part = clean(value);
    if (!part) return;
    if (!parts.some((existing) => existing.toLocaleLowerCase() === part.toLocaleLowerCase())) parts.push(part);
  };

  const streetNumber = clean(result.streetNumber);
  const street = clean(result.street);
  const streetLine = [streetNumber, street].filter(Boolean).join(' ');
  const name = clean(result.name);
  // Android often puts just the street number into `name`, duplicating `streetLine`.
  if (name && name.toLocaleLowerCase() !== streetNumber.toLocaleLowerCase()
      && name.toLocaleLowerCase() !== streetLine.toLocaleLowerCase()) {
    add(name);
  }
  add(streetLine);

  const formattedBarangay = extractBarangayFromFormatted(result.formattedAddress);
  const structuredBarangay = [result.district, result.subregion, result.city]
    .map(clean)
    .some((value) => /^(?:barangay|brgy\.?)\b/i.test(value));
  if (formattedBarangay && !structuredBarangay) add(formattedBarangay);

  add(result.district);
  add(result.subregion);
  add(result.city);
  add(result.region);
  add(result.country);

  // formattedAddress is available on Android only. Use it as fallback when the
  // platform did not return any structured components; never invent fields.
  return parts.length ? parts.join(', ') : clean(result.formattedAddress);
}

// Explicit, user-initiated permission request used ONLY when an Android staff
// or guardian viewer taps "Enable address lookup". Android's expo-location
// reverseGeocodeAsync checks foreground permission before invoking Android's
// Geocoder, even though QRAlalay passes only the requester's coordinates and
// never reads the viewer device's GPS.
export async function requestNativeGeocoderPermission(locationApi, platform) {
  if (platform !== 'android') {
    return { granted: true, status: 'granted', canAskAgain: true };
  }
  try {
    const current = typeof locationApi?.getForegroundPermissionsAsync === 'function'
      ? await locationApi.getForegroundPermissionsAsync()
      : null;
    if (current?.granted) {
      return { granted: true, status: current.status || 'granted', canAskAgain: current.canAskAgain !== false };
    }
    if (current && current.canAskAgain === false) {
      return { granted: false, status: current.status || 'denied', canAskAgain: false };
    }
    if (typeof locationApi?.requestForegroundPermissionsAsync !== 'function') {
      return { granted: false, status: 'unavailable', canAskAgain: false };
    }
    const requested = await locationApi.requestForegroundPermissionsAsync();
    return {
      granted: Boolean(requested?.granted),
      status: requested?.status || (requested?.granted ? 'granted' : 'denied'),
      canAskAgain: requested?.canAskAgain !== false,
    };
  } catch {
    return { granted: false, status: 'error', canAskAgain: true };
  }
}

export async function resolveNativeAddress(locationApi, platform, point) {
  if (platform === 'web') {
    return withDiagnostic(
      { status: 'unsupported', address: '' },
      { platform, permissionStatus: 'n/a', canAskAgain: false, errorCode: 'UNSUPPORTED_PLATFORM' },
    );
  }
  if (point?.latitude == null || point?.longitude == null) {
    return withDiagnostic(
      { status: 'unavailable', address: '' },
      { platform, permissionStatus: 'unknown', canAskAgain: true, errorCode: 'INVALID_COORDS' },
    );
  }
  const latitude = Number(point?.latitude);
  const longitude = Number(point?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return withDiagnostic(
      { status: 'unavailable', address: '' },
      { platform, permissionStatus: 'unknown', canAskAgain: true, errorCode: 'INVALID_COORDS' },
    );
  }

  let permissionStatus = platform === 'ios' ? 'not-required' : 'unknown';
  let canAskAgain = true;
  try {
    // Android's expo-location LocationModule.kt hard-requires foreground
    // permission for reverseGeocodeAsync, even though QRAlalay passes only the
    // requester's point and never reads this device's GPS.
    if (platform === 'android') {
      const permission = await locationApi.getForegroundPermissionsAsync();
      permissionStatus = permission?.status || (permission?.granted ? 'granted' : 'denied');
      canAskAgain = permission?.canAskAgain !== false;
      if (!permission?.granted) {
        return withDiagnostic(
          { status: 'permission-required', address: '' },
          { platform, permissionStatus, canAskAgain, errorCode: 'PERMISSION_REQUIRED' },
        );
      }
    }
    const results = await locationApi.reverseGeocodeAsync({ latitude, longitude });
    const address = formatNativeAddress(Array.isArray(results) ? results[0] : null);
    if (address) {
      return withDiagnostic(
        { status: 'resolved', address },
        { platform, permissionStatus, canAskAgain, errorCode: 'NONE' },
      );
    }
    return withDiagnostic(
      { status: 'unavailable', address: '' },
      { platform, permissionStatus, canAskAgain, errorCode: 'EMPTY_RESULT' },
    );
  } catch (error) {
    const errorCode = sanitizeGeocoderError(error);
    if (errorCode === 'PERMISSION_REQUIRED') {
      return withDiagnostic(
        { status: 'permission-required', address: '' },
        { platform, permissionStatus: 'denied', canAskAgain, errorCode },
      );
    }
    // Native geocoders can be missing, offline, paused, or unable to resolve a point.
    return withDiagnostic(
      { status: 'unavailable', address: '' },
      { platform, permissionStatus, canAskAgain, errorCode },
    );
  }
}

export function distanceBetweenLocations(a, b) {
  if (!a || !b) return Number.POSITIVE_INFINITY;
  const lat1 = Number(a.latitude); const lon1 = Number(a.longitude);
  const lat2 = Number(b.latitude); const lon2 = Number(b.longitude);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return Number.POSITIVE_INFINITY;
  const meanLatitude = (lat1 + lat2) / 2 * Math.PI / 180;
  return Math.hypot((lat1 - lat2) * 111320, (lon1 - lon2) * 111320 * Math.cos(meanLatitude));
}

export function locationAddressKey(point) {
  if (point?.latitude == null || point?.longitude == null) return '';
  if (!Number.isFinite(Number(point?.latitude)) || !Number.isFinite(Number(point?.longitude))) return '';
  return `${Number(point.latitude).toFixed(5)},${Number(point.longitude).toFixed(5)}`;
}
