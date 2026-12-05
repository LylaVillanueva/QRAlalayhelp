// Shared with QRAlalay-Web/src/services/liveLocation.js. Keep both copies identical.
// Live location sharing for one assistance request, kept separate from the
// one-time initial fix. The page renders `state.status`:
//
//   off         never started in this browser (the default)
//   starting    the requester confirmed; waiting for the server to start the
//               session AND accept a first location update
//   active      the server accepted the latest update (never set before that)
//   paused      the page was hidden; the watcher is gone until the requester
//               taps Resume (never resumed automatically)
//   stale       sharing, but no update has been accepted for 2 minutes
//   unavailable location permission was refused or the start failed
//   stopped     the requester stopped and the server confirmed it
//   stopFailed  the page stopped sending but the server did not confirm the stop
//   ended       the server reports a terminal state and a supported reason
//   limit       the server will not accept more points in this session
export const STALE_AFTER_MS = 2 * 60 * 1000; // matches the server's "live" window
export const MIN_UPDATE_INTERVAL_MS = 15 * 1000; // the server accepts one point per 15 s
const STATUS_CHECK_MS = 20 * 1000;
const NETWORK_RETRY_MS = 5 * 1000;
// A watcher may stay silent while the phone is still (iOS reports movement
// only), so after this long without an accepted point the controller asks for
// one fresh reading. It never re-sends an old point as a new one.
const FRESH_FIX_AFTER_MS = 45 * 1000;

const SENDING = new Set(['starting', 'active', 'stale']);

// Browsers throw "Illegal invocation" if their timer functions are called as
// methods of another object, so the defaults are wrapped.
const BROWSER_TIMERS = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id),
  setInterval: (fn, ms) => globalThis.setInterval(fn, ms),
  clearInterval: (id) => globalThis.clearInterval(id),
};

export function createLiveLocation({
  api,
  watchPosition,
  requestFix = null,
  renew,
  onChange,
  resolveAddress = null,
  now = () => Date.now(),
  timers = BROWSER_TIMERS,
  newUpdateId = () => api.newLocationUpdateId(),
}) {
  let state = {
    status: 'off', lastAcceptedAt: null, accuracy: null, problem: null,
    expiresAt: null, terminatedAt: null, terminationReason: null, historyConsented: false,
  };
  let token = null;
  let stopWatch = null;
  let heartbeat = null;
  let retryTimer = null;
  let pending = null;
  let sending = false;
  let nextAllowedAt = 0;
  let generation = 0; // ignores late answers that belong to an earlier session

  function set(patch) {
    state = { ...state, ...patch };
    onChange?.(state);
  }

  function teardown() {
    generation += 1;
    stopWatch?.();
    stopWatch = null;
    if (heartbeat) timers.clearInterval(heartbeat);
    heartbeat = null;
    if (retryTimer) timers.clearTimeout(retryTimer);
    retryTimer = null;
    pending = null;
    sending = false;
  }

  function scheduleFlush(delay) {
    if (retryTimer) return;
    retryTimer = timers.setTimeout(() => { retryTimer = null; void flush(); }, Math.max(0, delay));
  }

  async function flush() {
    if (sending || !pending || !token) return;
    const wait = nextAllowedAt - now();
    if (wait > 0) { scheduleFlush(wait); return; }
    const point = pending;
    const mine = generation;
    sending = true;
    try {
      const result = await api.updateLocationShare(token, point);
      if (mine !== generation) return;
      if (!result?.sharing) {
        teardown();
        set({
          status: 'ended', problem: null,
          expiresAt: result?.expiresAt ?? state.expiresAt,
          terminatedAt: result?.terminatedAt ?? null,
          terminationReason: result?.terminationReason ?? result?.reason ?? null,
        });
        return;
      }
      if (result.accepted) {
        if (pending === point) pending = null;
        nextAllowedAt = now() + MIN_UPDATE_INTERVAL_MS;
        const received = result.serverReceivedAt ? new Date(result.serverReceivedAt) : null;
        set({
          status: 'active',
          lastAcceptedAt: received && Number.isFinite(received.getTime()) ? received : new Date(now()),
          accuracy: Number.isFinite(point.accuracy) ? Math.round(point.accuracy) : null,
          expiresAt: result?.expiresAt ?? state.expiresAt,
          terminatedAt: null,
          terminationReason: null,
          problem: null,
        });
        if (resolveAddress && typeof api.saveLocationAddress === 'function') {
          const addressToken = token;
          Promise.resolve().then(() => resolveAddress(point)).then((address) => {
            const cleanAddress = typeof address === 'string' ? address.trim() : '';
            if (!cleanAddress || mine !== generation || token !== addressToken) return;
            return api.saveLocationAddress(addressToken, point.updateId, cleanAddress);
          }).catch(() => {});
        }
      } else if (result.reason === 'too_soon' || Number.isFinite(result.retryAfterSeconds)) {
        // Throttled: still sharing. Keep this point (same update ID) unless a
        // newer fix replaces it, and try again when the server allows.
        nextAllowedAt = now() + (Number.isFinite(result.retryAfterSeconds)
          ? result.retryAfterSeconds
          : MIN_UPDATE_INTERVAL_MS / 1000) * 1000;
        scheduleFlush(nextAllowedAt - now());
      } else if (result.reason === 'out_of_order' || result.reason === 'device_timestamp_unavailable') {
        if (pending === point) pending = null;
        set({ status: 'stale', problem: result.reason });
        nextAllowedAt = now();
      } else if (result.reason === 'session_limit' || (!result.reason && result.sharing)) {
        teardown();
        set({ status: 'limit', problem: null, expiresAt: result?.expiresAt ?? state.expiresAt });
        return;
      } else {
        if (pending === point) pending = null;
        set({ status: 'stale', problem: 'serverRejected' });
      }
    } catch {
      if (mine !== generation) return;
      // Network failure: retry the same point with the same update ID.
      markStaleIfDue();
      nextAllowedAt = Math.max(nextAllowedAt, now() + NETWORK_RETRY_MS);
      scheduleFlush(NETWORK_RETRY_MS);
    } finally {
      if (mine === generation) sending = false;
    }
    if (mine === generation && pending) void flush();
  }

  function markStaleIfDue() {
    if (state.status !== 'active') return;
    const last = state.lastAcceptedAt?.getTime?.() ?? 0;
    if (now() - last > STALE_AFTER_MS) set({ status: 'stale' });
  }

  function openWatcher() {
    stopWatch?.();
    stopWatch = watchPosition((position) => {
      pending = { ...position, updateId: newUpdateId() };
      void flush();
    }, (error) => {
      if (error?.code === 1) {
        const refused = token;
        teardown();
        if (refused) void api.stopLocationShare(refused).catch(() => {});
        set({ status: 'unavailable', problem: 'denied' });
      } else if (state.status === 'active') {
        markStaleIfDue();
      }
    });
    if (heartbeat) timers.clearInterval(heartbeat);
    const mine = generation;
    heartbeat = timers.setInterval(async () => {
      markStaleIfDue();
      const lastAccepted = state.lastAcceptedAt?.getTime?.() ?? 0;
      if (requestFix && !pending && !sending && SENDING.has(state.status) && now() - lastAccepted >= FRESH_FIX_AFTER_MS) {
        requestFix().then((position) => {
          if (!position || mine !== generation || !SENDING.has(state.status) || pending) return;
          pending = { ...position, updateId: newUpdateId() };
          void flush();
        }).catch(() => { /* The stale state reports a lasting problem. */ });
      }
      try {
        const latest = await api.checkLocationShare(token);
        if (mine === generation && !latest?.sharing) {
          teardown();
          set({
            status: 'ended', problem: null,
            expiresAt: latest?.expiresAt ?? state.expiresAt,
            terminatedAt: latest?.terminatedAt ?? null,
            terminationReason: latest?.terminationReason ?? null,
          });
        }
      } catch { /* A failed check is shown through the stale timer instead. */ }
    }, STATUS_CHECK_MS);
  }

  return {
    get state() { return state; },
    get token() { return token; },

    // Restores what the server reports after a reload. A session that is
    // still sharing is shown as paused; nothing resumes without a tap.
    restore({ locationToken, sharing, liveStarted, expiresAt = null, terminatedAt = null, terminationReason = null }) {
      token = locationToken || null;
      set({
        status: sharing ? 'paused' : liveStarted ? 'ended' : 'off',
        expiresAt, terminatedAt, terminationReason,
      });
    },

    setToken(locationToken) { token = locationToken || null; },

    // Explicit start after the requester confirmed the consent dialog.
    // `renewFirst` rotates the capability for a stopped or ended session.
    async start({ retainLastKnown = false, historyConsent = null, renewFirst = false } = {}) {
      if (SENDING.has(state.status)) return state;
      teardown();
      const mine = generation;
      set({
        status: 'starting', problem: null, lastAcceptedAt: null, accuracy: null,
        expiresAt: null, terminatedAt: null, terminationReason: null, historyConsented: false,
      });
      try {
        if (renewFirst || !token) {
          const rotated = await renew();
          if (mine !== generation) return state;
          if (!rotated) { set({ status: 'ended' }); return state; }
          token = rotated;
        }
        const startOptions = { retainLastKnown };
        if (historyConsent && typeof historyConsent.granted === 'boolean') {
          startOptions.historyConsent = historyConsent;
        }
        let started = await api.startLocationShare(token, startOptions);
        if (!started?.sharing && !renewFirst) {
          // The old capability has ended; the same confirmation covers renewal.
          const rotated = await renew();
          if (mine !== generation) return state;
          if (!rotated) { set({ status: 'ended' }); return state; }
          token = rotated;
          started = await api.startLocationShare(token, startOptions);
        }
        if (mine !== generation) return state;
        if (!started?.sharing) {
          set({ status: 'ended', expiresAt: started?.expiresAt ?? null,
            terminatedAt: started?.terminatedAt ?? null,
            terminationReason: started?.terminationReason ?? null });
          return state;
        }
        set({ expiresAt: started.expiresAt ?? null, terminatedAt: null, terminationReason: null,
          historyConsented: started.historyConsented === true });
        nextAllowedAt = 0;
        openWatcher();
      } catch {
        if (mine !== generation) return state;
        teardown();
        set({ status: 'unavailable', problem: 'startFailed' });
      }
      return state;
    },

    // Resume after a pause, only from an explicit tap. Checks the server first.
    async resume() {
      if (state.status !== 'paused' || !token) return state;
      const mine = generation;
      set({ status: 'starting', problem: null });
      try {
        const latest = await api.checkLocationShare(token);
        if (mine !== generation) return state;
        if (!latest?.sharing) {
          teardown();
          set({ status: 'ended', expiresAt: latest?.expiresAt ?? state.expiresAt,
            terminatedAt: latest?.terminatedAt ?? null,
            terminationReason: latest?.terminationReason ?? null });
          return state;
        }
        set({ expiresAt: latest.expiresAt ?? state.expiresAt });
        openWatcher();
      } catch {
        if (mine === generation) set({ status: 'paused', problem: 'resumeFailed' });
      }
      return state;
    },

    // The page was hidden: stop the watcher. It is not recreated on return.
    pause() {
      if (!SENDING.has(state.status)) return;
      teardown();
      set({ status: 'paused' });
    },

    async stop() {
      const current = token;
      teardown();
      if (!current) { set({ status: 'stopped' }); return state; }
      try {
        const response = await api.stopLocationShare(current);
        if (!response?.ok) throw new Error('not confirmed');
        set({ status: 'stopped', problem: null,
          expiresAt: response?.expiresAt ?? state.expiresAt,
          terminatedAt: response?.terminatedAt ?? null,
          terminationReason: response?.terminationReason ?? 'manual_stop' });
      } catch {
        set({ status: 'stopFailed' });
      }
      return state;
    },

    dispose() { teardown(); },
  };
}
