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

module.exports = { buildLocationSummary };
