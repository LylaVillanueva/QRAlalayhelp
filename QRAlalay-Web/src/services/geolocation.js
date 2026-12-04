const GOOD_ACCURACY_M = 25;

function readPosition(position) {
  const coords = position?.coords;
  if (!Number.isFinite(coords?.latitude) || !Number.isFinite(coords?.longitude)) return null;
  const capturedMs = Number.isFinite(position?.timestamp) ? position.timestamp : Date.now();
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    accuracy: Number.isFinite(coords.accuracy) && coords.accuracy >= 0 ? coords.accuracy : null,
    capturedAt: new Date(capturedMs).toISOString(),
  };
}

function failureFor(error) {
  if (error?.code === 1) return 'denied';
  if (error?.code === 3) return 'timeout';
  return 'unavailable';
}

// One GPS fix for the assistance request, taken only when the requester taps
// "Use my current location". This is the browser's one-shot API: no watcher is
// created, so nothing keeps running after the fix (or the failure) arrives.
export function getCurrentPosition({ timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    const geolocation = globalThis.navigator?.geolocation;
    if (!geolocation || typeof geolocation.getCurrentPosition !== 'function') {
      resolve({ status: 'unsupported', position: null });
      return;
    }
    let done = false;
    // Some browsers never call back when the permission prompt is ignored.
    const guard = setTimeout(() => finish({ status: 'timeout', position: null }), timeoutMs + 5000);
    function finish(result) {
      if (done) return;
      done = true;
      clearTimeout(guard);
      resolve(result);
    }
    try {
      geolocation.getCurrentPosition((raw) => {
        const position = readPosition(raw);
        if (!position) { finish({ status: 'unavailable', position: null }); return; }
        finish({
          status: 'acquired',
          position,
          accuracyLimited: position.accuracy === null || position.accuracy > GOOD_ACCURACY_M,
        });
      }, (error) => finish({ status: failureFor(error), position: null }),
      { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });
    } catch {
      finish({ status: 'unavailable', position: null });
    }
  });
}

// Continuous updates for live sharing. Only the explicit Start/Resume actions
// create this watcher; the returned function removes it.
export function watchCurrentPosition(onPosition, onError) {
  const geolocation = globalThis.navigator?.geolocation;
  if (!geolocation || typeof geolocation.watchPosition !== 'function') {
    onError?.({ code: 0, message: 'unsupported' });
    return () => {};
  }
  try {
    const watchId = geolocation.watchPosition(
      (raw) => { const position = readPosition(raw); if (position) onPosition(position); },
      onError,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    return () => geolocation.clearWatch(watchId);
  } catch (error) {
    onError?.({ code: 0, message: error?.message });
    return () => {};
  }
}
