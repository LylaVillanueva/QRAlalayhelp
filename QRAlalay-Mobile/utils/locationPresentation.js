function finite(value) {
  if (value == null || value === '') return null;
  const result = Number(value);
  return Number.isFinite(result) ? result : null;
}

// Keep the concise case summary focused on the saved address and user-entered
// landmark. Coordinates and secondary device/server timestamps stay available
// through the technical details section.
function buildLocationSummary(point) {
  if (!point) return null;
  const latitude = finite(point.latitude);
  const longitude = finite(point.longitude);
  const hasCoordinates = latitude != null && longitude != null
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
  return {
    estimatedAddress: typeof point.estimatedAddress === 'string' ? point.estimatedAddress.trim() : '',
    landmark: typeof point.locationDescription === 'string' ? point.locationDescription.trim() : '',
    updatedAt: point.serverReceivedAt || point.deviceCapturedAt || null,
    accuracyMeters: finite(point.accuracyMeters),
    coordinates: hasCoordinates ? `${latitude.toFixed(5)}, ${longitude.toFixed(5)}` : null,
  };
}

function mergeInitialLocationStatus(current, status) {
  if (typeof status?.initialLocationSubmitted !== 'boolean') return current;
  if (!status.initialLocationSubmitted) return { shared: false, retained: false };
  // The public status contract reports whether the temporary point is still
  // available. Do not keep rendering a local copy after the server says it
  // expired, was deleted, or the request ended. Historical evidence is read
  // through the authorized case-history RPC on the staff application.
  if (status.initialLocationRetained !== true) return { shared: true, retained: false, pending: false };
  return {
    ...(current || {}),
    shared: true,
    retained: status.initialLocationRetained === true,
    pending: false,
  };
}

module.exports = { buildLocationSummary, mergeInitialLocationStatus };
