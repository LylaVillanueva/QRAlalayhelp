const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || import.meta.env.EXPO_PUBLIC_SUPABASE_URL)?.replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const FUNCTIONS_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1` : null;
const REQUEST_STORAGE_PREFIX = 'qralalay.public-request.';

function configuration() {
  if (!FUNCTIONS_URL || !SUPABASE_ANON_KEY) {
    throw new Error('The public QR service is not configured.');
  }
  return { functionsUrl: FUNCTIONS_URL, anonKey: SUPABASE_ANON_KEY };
}

async function invoke(name, body) {
  const { functionsUrl, anonKey } = configuration();
  const response = await fetch(`${functionsUrl}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(json?.error?.message || `Request failed (${response.status})`);
    error.code = json?.error?.code;
    error.status = response.status;
    throw error;
  }
  return json?.data;
}

function randomCapability() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function storageKeyFor(token) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${REQUEST_STORAGE_PREFIX}${hex}`;
}

function legacyStorageKey(token) { return `${REQUEST_STORAGE_PREFIX}${token}`; }
const TERMINAL_RECEIPT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function isTerminalReceiptExpired(value) {
  return Number.isFinite(value?.terminalAt) && Date.now() - value.terminalAt >= TERMINAL_RECEIPT_TTL_MS;
}

function newCapabilities() {
  return { idempotencyKey: crypto.randomUUID(), requestToken: randomCapability(), locationToken: randomCapability() };
}

async function capabilitiesFor(token) {
  const storageKey = await storageKeyFor(token);
  try {
    const existing = localStorage.getItem(storageKey) || sessionStorage.getItem(legacyStorageKey(token));
    if (existing) {
      const parsed = JSON.parse(existing);
      if (parsed?.idempotencyKey && parsed?.requestToken && parsed?.locationToken) {
        localStorage.setItem(storageKey, JSON.stringify(parsed));
        sessionStorage.removeItem(legacyStorageKey(token));
        return { ...parsed, storageKey };
      }
    }
    const created = newCapabilities();
    localStorage.setItem(storageKey, JSON.stringify(created));
    sessionStorage.removeItem(legacyStorageKey(token));
    return { ...created, storageKey };
  } catch {
    // Without durable storage, a network timeout followed by rescan could
    // create a second requester session. Fail before sending instead.
    throw new Error('This browser could not save a private request session, so no request was sent. Enable site storage or use the QRAlalay mobile app.');
  }
}

async function savedCapabilitiesFor(token) {
  try {
    const key = await storageKeyFor(token);
    const existing = localStorage.getItem(key) || sessionStorage.getItem(legacyStorageKey(token));
    const parsed = JSON.parse(existing || 'null');
    if (parsed?.requestToken && !isTerminalReceiptExpired(parsed)) return parsed;
    if (parsed?.requestToken) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(legacyStorageKey(token));
    }
  } catch { /* Session storage is optional. */ }
  return null;
}

async function retainStatusCapability(token) {
  const saved = await savedCapabilitiesFor(token);
  if (!saved?.requestToken) return;
  try {
    const key = await storageKeyFor(token);
    localStorage.setItem(key, JSON.stringify({
      requestToken: saved.requestToken,
      terminalAt: Number.isFinite(saved.terminalAt) ? saved.terminalAt : Date.now(),
    }));
    sessionStorage.removeItem(legacyStorageKey(token));
  } catch { /* Session storage is optional. */ }
}

async function retainStatusCapabilityForRequest(requestToken) {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
        const parsed = JSON.parse(storage.getItem(key) || 'null');
        if (parsed?.requestToken === requestToken) storage.setItem(key, JSON.stringify({
          requestToken,
          terminalAt: Number.isFinite(parsed.terminalAt) ? parsed.terminalAt : Date.now(),
        }));
      }
    } catch { /* Continue with the other storage location. */ }
  }
}

export const api = {
  getPublicQrView: (token) => invoke('public-qr-view', { token }),

  async getSavedPublicRequest(token) {
    const saved = await savedCapabilitiesFor(token);
    return saved ? {
      requestToken: saved.requestToken,
      locationToken: saved.locationToken ?? null,
      retentionConsented: saved.retainLastKnown === true,
    } : null;
  },

  retainPublicRequestStatus(token) { return retainStatusCapability(token); },

  async recordScanEvent(token, body = {}) {
    let capabilities = await capabilitiesFor(token);
    let existing = null;
    try {
      existing = await invoke('public-assistance-status', { requestToken: capabilities.requestToken });
    } catch (error) {
      if (error?.status !== 404 || error?.code !== 'REQUEST_NOT_FOUND') throw error;
    }
    if (existing && !existing.cancelled && existing.status !== 'closed') {
      return {
        status: existing.status,
        joined: false,
        cancelToken: capabilities.requestToken,
        cancellableUntil: existing.cancellableUntil,
        locationShareToken: capabilities.locationToken,
        recovered: true,
      };
    }
    if (existing) {
      capabilities = newCapabilities();
      try {
        const storageKey = await storageKeyFor(token);
        localStorage.setItem(storageKey, JSON.stringify(capabilities));
        sessionStorage.removeItem(legacyStorageKey(token));
      } catch {
        throw new Error('This browser could not save a new private request session, so no request was sent. Enable site storage or use the QRAlalay mobile app.');
      }
    }
    const data = await invoke('submit-assistance-request', {
      token,
      idempotencyKey: capabilities.idempotencyKey,
      requestToken: capabilities.requestToken,
      locationToken: capabilities.locationToken,
      publicNote: body.bystanderNotes,
      latitude: body.latitude,
      longitude: body.longitude,
      accuracyMeters: body.accuracyMeters,
      locationDescription: body.locationDescription,
    });
    return {
      status: data.status,
      joined: data.joinedExisting,
      cancelToken: data.requestToken,
      cancellableUntil: data.cancellableUntil,
      locationShareToken: data.locationToken,
    };
  },

  async startLocationShare(locationToken, { retainLastKnown = false } = {}) {
    const result = await invoke('location-share', { action: 'start', locationToken, retainLastKnown });
    if (result?.sharing && retainLastKnown) rememberLocationRetentionConsent(locationToken);
    return result;
  },
  checkLocationShare: (locationToken) => invoke('location-share', { action: 'status', locationToken }),
  updateLocationShare: (locationToken, position) => invoke('location-share', {
    action: 'update', locationToken, latitude: position.latitude, longitude: position.longitude,
    accuracyMeters: Number.isFinite(position.accuracy) && position.accuracy >= 0 ? position.accuracy : null,
  }),
  stopLocationShare: (locationToken) => invoke('location-share', { action: 'stop', locationToken }),
  withdrawLocationRetention: (locationToken) => invoke('location-share', { action: 'withdraw', locationToken }),
  async renewLocationShare(token, requestToken) {
    const capabilities = await capabilitiesFor(token);
    if (capabilities.requestToken !== requestToken) throw new Error('This request session is unavailable.');
    const locationToken = randomCapability();
    const result = await invoke('location-share', { action: 'renew', requestToken, locationToken });
    if (result?.sharing) {
      const next = { ...capabilities, locationToken };
      if (capabilities.storageKey) {
        try { localStorage.setItem(capabilities.storageKey, JSON.stringify(next)); } catch { /* The server remains authoritative. */ }
      }
    }
    return { ...result, locationToken: result?.sharing ? locationToken : null };
  },

  async cancelScan(cancelToken) {
    const result = await invoke('cancel-assistance-request', { requestToken: cancelToken });
    if (result?.cancelled) await retainStatusCapabilityForRequest(cancelToken);
    return result;
  },

  // Status of the bystander's own request, authorized by the request token
  // created in this browser. Returns { status, createdAt, cancellableUntil, cancelled }.
  getRequestStatus: (requestToken) => invoke('public-assistance-status', { requestToken }),

};

function rememberLocationRetentionConsent(locationToken) {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      if (parsed?.locationToken === locationToken) {
        localStorage.setItem(key, JSON.stringify({ ...parsed, retainLastKnown: true }));
        break;
      }
    }
  } catch { /* Browser storage is optional for non-critical display state. */ }
}
