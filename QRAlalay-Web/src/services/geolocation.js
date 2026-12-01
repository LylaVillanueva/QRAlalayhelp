const GOOD_ACCURACY_M = 25;

// Called directly from the request button's user interaction. A location
// failure is returned as a distinct result so the UI can offer retry or
// continue-without-location before it submits the assistance request.
export function getCurrentPosition({ timeoutMs = 20000 } = {}) {
  return new Promise((resolve) => {
    const geolocation = globalThis.navigator?.geolocation;
    if (!geolocation) {
      resolve({ status: 'unsupported', position: null });
      return;
    }

    let best = null;
    let done = false;
    let watchId;
    const finish = (failure = 'unavailable') => {
      if (done) return;
      done = true;
      if (watchId !== undefined) geolocation.clearWatch(watchId);
      clearTimeout(timer);
      resolve(best
        ? { status: 'acquired', position: best, accuracyLimited: best.accuracy > GOOD_ACCURACY_M }
        : { status: failure, position: null });
    };
    const timer = setTimeout(() => finish('timeout'), timeoutMs);

    try {
      watchId = geolocation.watchPosition((pos) => {
        const coords = pos?.coords;
        if (!Number.isFinite(coords?.latitude) || !Number.isFinite(coords?.longitude)) return;
        const reading = {
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy: Number.isFinite(coords.accuracy) && coords.accuracy >= 0 ? coords.accuracy : null,
        };
        if (!best || (reading.accuracy ?? Infinity) < (best.accuracy ?? Infinity)) best = reading;
        if (best.accuracy !== null && best.accuracy <= GOOD_ACCURACY_M) finish();
      }, (error) => {
        const failure = error?.code === 1 ? 'denied' : error?.code === 3 ? 'timeout' : 'unavailable';
        finish(failure);
      }, { enableHighAccuracy: true, maximumAge: 0, timeout: timeoutMs });
      if (done && watchId !== undefined) geolocation.clearWatch(watchId);
    } catch {
      finish('unavailable');
    }
  });
}

export function watchCurrentPosition(onPosition, onError) {
  const geolocation = globalThis.navigator?.geolocation;
  if (!geolocation) {
    onError?.({ code: 0, message: 'unsupported' });
    return () => {};
  }
  try {
    const watchId = geolocation.watchPosition(
      (position) => onPosition({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        accuracy: Number.isFinite(position.coords.accuracy) && position.coords.accuracy >= 0 ? position.coords.accuracy : null,
      }),
      onError,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 },
    );
    return () => geolocation.clearWatch(watchId);
  } catch (error) {
    onError?.({ code: 0, message: error?.message });
    return () => {};
  }
}
