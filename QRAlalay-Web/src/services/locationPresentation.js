export function mergeInitialLocationStatus(current, status) {
  if (typeof status?.initialLocationSubmitted !== 'boolean') return current;
  if (!status.initialLocationSubmitted) return { shared: false, retained: false };
  // The public status contract reports availability of the temporary point.
  // Once it is no longer available, do not keep displaying a local copy.
  return {
    ...(status.initialLocationRetained === true ? current || {} : {}),
    shared: true,
    retained: status.initialLocationRetained === true,
    pending: false,
  };
}

export function formatLocationCoordinates(latitude, longitude) {
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (latitude == null || longitude == null || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}
