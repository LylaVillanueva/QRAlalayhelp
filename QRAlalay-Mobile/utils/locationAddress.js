function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function extractBarangayFromFormatted(formatted) {
  const text = clean(formatted);
  if (!text) return '';
  const segments = text.split(',').map(clean).filter(Boolean);
  return segments.find((segment) => /^(?:barangay|brgy\.?)\s+\S+/i.test(segment)) || '';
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

export async function resolveNativeAddress(locationApi, platform, point) {
  if (platform === 'web') return { status: 'unsupported', address: '' };
  if (point?.latitude == null || point?.longitude == null) {
    return { status: 'unavailable', address: '' };
  }
  const latitude = Number(point?.latitude);
  const longitude = Number(point?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { status: 'unavailable', address: '' };
  }

  try {
    // Android's native geocoder requires foreground permission, even though
    // QRAlalay passes it the requester's point and never reads this device's GPS.
    if (platform === 'android') {
      const permission = await locationApi.getForegroundPermissionsAsync();
      if (!permission?.granted) return { status: 'permission-required', address: '' };
    }
    const results = await locationApi.reverseGeocodeAsync({ latitude, longitude });
    const address = formatNativeAddress(Array.isArray(results) ? results[0] : null);
    return address ? { status: 'resolved', address } : { status: 'unavailable', address: '' };
  } catch {
    // Native geocoders can be missing, offline, or unable to resolve a point.
    return { status: 'unavailable', address: '' };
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
