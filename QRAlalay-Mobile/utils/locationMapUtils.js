const OPENFREEMAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const OPENFREEMAP_ATTRIBUTION = '© OpenFreeMap · © OpenMapTiles · © OpenStreetMap contributors';
const STALE_AFTER_MS = 2 * 60 * 1000;
const STOPPED_AFTER_MS = 30 * 60 * 1000;

function resolveMapStyleUrl(value) {
  const candidate = typeof value === 'string' ? value.trim() : '';
  return /^https:\/\/tiles\.openfreemap\.org\/styles\/[a-z0-9-]+$/i.test(candidate)
    ? candidate
    : OPENFREEMAP_STYLE_URL;
}

function hasCoordinates(location) {
  if (location?.latitude == null || location?.longitude == null) return false;
  const latitude = Number(location.latitude);
  const longitude = Number(location.longitude);
  return Number.isFinite(latitude) && Number.isFinite(longitude)
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function locationKey(location) {
  if (location?.source === 'scan') return 'scan';
  return location?.requesterNumber == null ? 'requester-unavailable' : `requester-${location.requesterNumber}`;
}

function locationState(location, now = Date.now()) {
  const pointState = String(location?.locationStatus || '').toLowerCase();
  if (pointState === 'historical') return 'historical';
  if (pointState === 'last_known') return 'last_known';
  if (pointState === 'initial') return hasCoordinates(location) ? 'initial' : 'unavailable';
  const value = String(location?.state || '').toLowerCase();
  if (value === 'initial') return hasCoordinates(location) ? 'initial' : 'unavailable';
  if (value === 'stopped' || value === 'expired' || value === 'closed') return 'stopped';
  if (value === 'stale' || value === 'active' || value === 'live') {
    if (!hasCoordinates(location)) return 'unavailable';
    const lastSharedAt = location.lastSharedAt ? Date.parse(location.lastSharedAt) : NaN;
    if (!Number.isFinite(lastSharedAt)) return 'unavailable';
    const age = now - lastSharedAt;
    if (age >= STOPPED_AFTER_MS) return 'stopped';
    if (value === 'stale' || age > STALE_AFTER_MS) return 'stale';
    return 'live';
  }
  return 'unavailable';
}

function hasUsableCoordinates(location, now = Date.now()) {
  return hasCoordinates(location) && (location?.source === 'scan'
    || ['live', 'stale', 'last_known', 'historical', 'initial'].includes(locationState(location, now)));
}

function coordinatesForMap(location) {
  if (!hasCoordinates(location)) return null;
  return [Number(location.longitude), Number(location.latitude)];
}

function boundsForLocations(locations) {
  const points = (Array.isArray(locations) ? locations : [])
    .map(coordinatesForMap)
    .filter(Boolean);
  if (!points.length) return null;
  const westValue = Math.min(...points.map(([longitude]) => longitude));
  const eastValue = Math.max(...points.map(([longitude]) => longitude));
  const southValue = Math.min(...points.map(([, latitude]) => latitude));
  const northValue = Math.max(...points.map(([, latitude]) => latitude));
  const longitudePad = Math.max(0.001, (eastValue - westValue) * 0.12);
  const latitudePad = Math.max(0.001, (northValue - southValue) * 0.12);
  return [
    Math.max(-180, westValue - longitudePad),
    Math.max(-85, southValue - latitudePad),
    Math.min(180, eastValue + longitudePad),
    Math.min(85, northValue + latitudePad),
  ];
}

function directionsUrlForLocation(location) {
  if (!hasCoordinates(location)) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${Number(location.latitude)},${Number(location.longitude)}`;
}

module.exports = {
  OPENFREEMAP_ATTRIBUTION,
  OPENFREEMAP_STYLE_URL,
  boundsForLocations,
  coordinatesForMap,
  directionsUrlForLocation,
  hasCoordinates,
  hasUsableCoordinates,
  locationKey,
  locationState,
  resolveMapStyleUrl,
};
