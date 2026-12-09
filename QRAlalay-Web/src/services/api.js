const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || import.meta.env.EXPO_PUBLIC_SUPABASE_URL)?.replace(/\/$/, '');
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const FUNCTIONS_URL = SUPABASE_URL ? `${SUPABASE_URL}/functions/v1` : null;
const REQUEST_STORAGE_PREFIX = 'qralalay.public-request.';
const PUBLIC_REQUEST_STATUSES = new Set(['new', 'in_progress', 'escalated', 'closed']);
const LOCATION_CONSENT_NOTICE_VERSION = 'location-consent-2026-12-v3';

function configuration() {
  if (!FUNCTIONS_URL || !SUPABASE_ANON_KEY) {
    throw new Error('The public QR service is not configured.');
  }
  return { functionsUrl: FUNCTIONS_URL, supabaseUrl: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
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

async function publicRpc(name, body = {}) {
  const { supabaseUrl, anonKey } = configuration();
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('The public barangay contact could not be loaded.');
  const rows = await response.json().catch(() => null);
  if (!Array.isArray(rows)) throw new Error('The public barangay contact response was invalid.');
  return rows;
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
function newCapabilities() {
  return { idempotencyKey: crypto.randomUUID(), requestToken: randomCapability(), locationToken: randomCapability() };
}

function requirePublicRequestStatus(value) {
  if (!value || !PUBLIC_REQUEST_STATUSES.has(value.status) || typeof value.cancelled !== 'boolean') {
    throw new Error('The server returned an invalid request status. The existing request was kept; retry status before submitting again.');
  }
  for (const key of ['initialLocationSubmitted', 'initialLocationRetained']) {
    if (key in value && typeof value[key] !== 'boolean') {
      throw new Error('The server returned an invalid request status. The existing request was kept; retry status before submitting again.');
    }
  }
  return value;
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
    if (parsed?.requestToken) return parsed;
  } catch { /* Session storage is optional. */ }
  return null;
}

async function clearPublicRequestByCapability(requestToken) {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
        const parsed = JSON.parse(storage.getItem(key) || 'null');
        if (parsed?.requestToken === requestToken) storage.removeItem(key);
      }
    } catch { /* Continue with the other storage location. */ }
  }
}

export const api = {
  getPublicQrView: (token) => invoke('public-qr-view', { token }),
  async getPublicBarangayContacts() {
    return publicRpc('list_public_study_area_contact_methods').then((rows) => rows.map((row) => ({
      id: row.contact_id,
      label: row.label,
      contactType: row.contact_type,
      value: row.contact_value,
      phone: row.phone,
      availability: row.availability || '',
      verifiedAt: row.verified_at,
      barangayName: row.barangay_name,
      zoneNumber: row.zone_number ?? null,
      districtNumber: row.district_number ?? null,
      locality: row.locality || null,
    })));
  },

  async getSavedPublicRequest(token) {
    const saved = await savedCapabilitiesFor(token);
    return saved ? {
      requestToken: saved.requestToken,
      locationToken: saved.locationToken ?? null,
      retentionConsented: saved.retainLastKnown === true,
      liveStarted: saved.liveStarted === true,
      ...(saved.historyPolicyVersion ? {
        historyPolicyVersion: saved.historyPolicyVersion,
        historyRetentionDays: Number.isInteger(saved.historyRetentionDays) ? saved.historyRetentionDays : null,
      } : {}),
    } : null;
  },

  async clearPublicRequest(token, expectedRequestToken) {
    const key = await storageKeyFor(token);
    const legacyKey = legacyStorageKey(token);
    for (const storage of [localStorage, sessionStorage]) {
      for (const storageKey of [key, legacyKey]) {
        try {
          const current = JSON.parse(storage.getItem(storageKey) || 'null');
          if (!expectedRequestToken || current?.requestToken === expectedRequestToken) storage.removeItem(storageKey);
        } catch { /* A storage adapter may reject one key while the other remains usable. */ }
      }
    }
  },

  async recordScanEvent(token, body = {}) {
    let capabilities = await capabilitiesFor(token);
    let existing = null;
    try {
      existing = await invoke('public-assistance-status', { requestToken: capabilities.requestToken });
      existing = requirePublicRequestStatus(existing);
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
        ...(capabilities.historyPolicyVersion ? {
          historyRetentionConsented: true,
          historyPolicyVersion: capabilities.historyPolicyVersion,
          historyRetentionDays: capabilities.historyRetentionDays,
        } : {}),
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
      deviceCapturedAt: body.deviceCapturedAt,
      locationDescription: body.locationDescription,
      initialEstimatedAddress: body.initialEstimatedAddress,
    });
    try {
      const storageKey = await storageKeyFor(token);
      const stored = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (stored?.requestToken === capabilities.requestToken) {
        localStorage.setItem(storageKey, JSON.stringify({ ...stored, submitted: true }));
      }
    } catch { /* Non-fatal: the server remains authoritative. */ }
    if (data.historyRetentionConsented === true && body.historyPolicyVersion
      && Number.isInteger(body.historyRetentionDays) && body.historyRetentionDays > 0) {
      rememberLocationHistoryConsent(
        capabilities.locationToken, body.historyPolicyVersion, body.historyRetentionDays,
      );
    }
    return {
      status: data.status,
      joined: data.joinedExisting,
      cancelToken: data.requestToken,
      cancellableUntil: data.cancellableUntil,
      locationShareToken: data.locationToken,
      ...(typeof data.historyRetentionConsented === 'boolean'
        ? { historyRetentionConsented: data.historyRetentionConsented } : {}),
      ...(data.historyRetentionConsented === true && body.historyPolicyVersion ? {
        historyPolicyVersion: body.historyPolicyVersion,
        historyRetentionDays: body.historyRetentionDays,
      } : {}),
      ...(typeof data.initialLocationSubmitted === 'boolean' ? { initialLocationSubmitted: data.initialLocationSubmitted } : {}),
      ...(typeof data.initialLocationRetained === 'boolean' ? { initialLocationRetained: data.initialLocationRetained } : {}),
    };
  },

  async recordLocationConsentDecision(token, consentType, granted, policyVersion = LOCATION_CONSENT_NOTICE_VERSION) {
    let capability = await capabilitiesFor(token);
    // If a stored capability belongs to an already-cancelled or closed request,
    // rotate to a fresh capability BEFORE recording pre-request consent so the
    // subsequent submit-assistance-request matches the recorded consent event.
    if (capability.submitted === true) {
      let existing = null;
      try {
        existing = requirePublicRequestStatus(await invoke('public-assistance-status', { requestToken: capability.requestToken }));
      } catch (error) {
        if (error?.status !== 404 || error?.code !== 'REQUEST_NOT_FOUND') throw error;
      }
      if (existing && (existing.cancelled || existing.status === 'closed')) {
        const fresh = newCapabilities();
        if (capability.storageKey) {
          localStorage.setItem(capability.storageKey, JSON.stringify(fresh));
          sessionStorage.removeItem(legacyStorageKey(token));
        }
        capability = { ...fresh, storageKey: capability.storageKey };
      }
    }
    return invoke('location-share', {
      action: 'consent', token, idempotencyKey: capability.idempotencyKey,
      requestToken: capability.requestToken, locationToken: capability.locationToken,
      eventId: crypto.randomUUID(), consentType, granted: granted === true, policyVersion,
    });
  },

  // The Edge Function resolves only the accepted initial point, after the
  // matching requester recorded the separate external-address opt-in.
  async resolveInitialLocationAddress(locationToken) {
    return invoke('location-share', { action: 'resolve_initial_address', locationToken });
  },

  // Called only from the requester's explicit "Start sharing" confirmation,
  // never from request submission. retainLastKnown is the separate, optional
  // consent to keep the last point until this 30-minute session ends.
  async startLocationShare(locationToken, { retainLastKnown = false, historyConsent = null } = {}) {
    const result = await invoke('location-share', {
      action: 'start', locationToken, explicitConsent: true,
      retainLastKnown: retainLastKnown === true,
      consentPolicyVersion: LOCATION_CONSENT_NOTICE_VERSION,
      ...(historyConsent && typeof historyConsent.granted === 'boolean' ? {
        historyConsent: historyConsent.granted,
        historyPolicyVersion: historyConsent.policyVersion,
      } : {}),
    });
    if (result?.sharing) {
      rememberLiveSession(locationToken, retainLastKnown === true);
      if (result.historyConsented === true && historyConsent?.granted === true) {
        rememberLocationHistoryConsent(locationToken, historyConsent.policyVersion, historyConsent.retentionDays);
      }
    }
    return result;
  },
  async getLocationRetentionPolicy() {
    const result = await invoke('location-share', { action: 'policy' });
    const policy = result?.policy;
    if (!policy || typeof policy.enabled !== 'boolean'
      || (policy.enabled && (typeof policy.policyVersion !== 'string' || !Number.isInteger(policy.retentionDays) || policy.retentionDays < 1))) {
      throw new Error('The location retention policy could not be verified. Continue without sharing your location.');
    }
    return policy;
  },
  async consentLocationHistory(locationToken, policyVersion, retentionDays) {
    const result = await invoke('location-share', { action: 'history_consent', locationToken, policyVersion });
    if (result?.consented) rememberLocationHistoryConsent(locationToken, policyVersion, retentionDays);
    return result;
  },
  async withdrawLocationHistoryConsent(locationToken) {
    const result = await invoke('location-share', { action: 'history_withdraw', locationToken });
    if (result?.withdrawn) clearLocationHistoryConsent(locationToken);
    return result;
  },
  checkLocationShare: (locationToken) => invoke('location-share', { action: 'status', locationToken }),
  // One GPS fix = one update ID. Retrying the same fix reuses its ID, so the
  // server acknowledges a repeat instead of recording the point twice.
  updateLocationShare: (locationToken, point) => invoke('location-share', {
    action: 'update',
    locationToken,
    updateId: point.updateId,
    latitude: point.latitude,
    longitude: point.longitude,
    accuracyMeters: Number.isFinite(point.accuracy) && point.accuracy >= 0 ? point.accuracy : null,
    ...(point.capturedAt ? { deviceCapturedAt: point.capturedAt } : {}),
    ...(point.estimatedAddress ? { estimatedAddress: point.estimatedAddress } : {}),
  }),
  saveLocationAddress: (locationToken, updateId, estimatedAddress) => invoke('location-share', {
    action: 'address',
    locationToken,
    updateId: updateId || null,
    estimatedAddress,
  }),
  newLocationUpdateId: () => crypto.randomUUID(),
  stopLocationShare: (locationToken) => invoke('location-share', { action: 'stop', locationToken }),
  withdrawLocationRetention: (locationToken) => invoke('location-share', { action: 'withdraw', locationToken }),
  async renewLocationShare(token, requestToken) {
    const capabilities = await capabilitiesFor(token);
    if (capabilities.requestToken !== requestToken) throw new Error('This request session is unavailable.');
    const locationToken = randomCapability();
    const result = await invoke('location-share', { action: 'renew', requestToken, locationToken, explicitConsent: true });
    if (result?.sharing) {
      const next = { ...capabilities, locationToken };
      if (capabilities.storageKey) {
        try { localStorage.setItem(capabilities.storageKey, JSON.stringify(next)); } catch { /* The server remains authoritative. */ }
      }
    }
    return { ...result, locationToken: result?.sharing ? locationToken : null };
  },

  async cancelScan(cancelToken, { historyPolicyVersion = null } = {}) {
    const result = await invoke('cancel-assistance-request', { requestToken: cancelToken });
    if (result?.cancelled && !historyPolicyVersion && !hasHistoryConsentForRequest(cancelToken)) {
      await clearPublicRequestByCapability(cancelToken);
    }
    return result;
  },

  // Status of the bystander's own request, authorized by the request token
  // created in this browser. Returns { status, createdAt, cancellableUntil, cancelled }.
  async getRequestStatus(requestToken) {
    return requirePublicRequestStatus(await invoke('public-assistance-status', { requestToken }));
  },

};

// Remembers only that this browser started live sharing (and whether the
// optional last-point consent was given), so a reload shows "paused" or
// "ended" rather than "off". No coordinates are stored in the browser.
function rememberLiveSession(locationToken, retainLastKnown) {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      if (parsed?.locationToken === locationToken) {
        localStorage.setItem(key, JSON.stringify({ ...parsed, liveStarted: true, retainLastKnown }));
        break;
      }
    }
  } catch { /* Browser storage is optional for non-critical display state. */ }
}

function rememberLocationHistoryConsent(locationToken, policyVersion, retentionDays) {
  try {
    for (let index = localStorage.length - 1; index >= 0; index -= 1) {
      const key = localStorage.key(index);
      if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
      const parsed = JSON.parse(localStorage.getItem(key) || 'null');
      if (parsed?.locationToken === locationToken) {
        localStorage.setItem(key, JSON.stringify({ ...parsed, historyPolicyVersion: policyVersion, historyRetentionDays: retentionDays }));
        break;
      }
    }
  } catch { /* Server authorization remains authoritative if browser storage is unavailable. */ }
}

function clearLocationHistoryConsent(locationToken) {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
        const parsed = JSON.parse(storage.getItem(key) || 'null');
        if (parsed?.locationToken === locationToken) {
          storage.setItem(key, JSON.stringify({ ...parsed, historyPolicyVersion: null, historyRetentionDays: null }));
          break;
        }
      }
    } catch { /* The server remains authoritative if browser storage is unavailable. */ }
  }
}

function hasHistoryConsentForRequest(requestToken) {
  for (const storage of [localStorage, sessionStorage]) {
    try {
      for (let index = storage.length - 1; index >= 0; index -= 1) {
        const key = storage.key(index);
        if (!key?.startsWith(REQUEST_STORAGE_PREFIX)) continue;
        const parsed = JSON.parse(storage.getItem(key) || 'null');
        if (parsed?.requestToken === requestToken && parsed.historyPolicyVersion) return true;
      }
    } catch { /* Continue with the other browser storage location. */ }
  }
  return false;
}
