const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const { groupRequesterHistory, normalizeCaseLocationEvents } = require('../utils/locationHistory');
const { boundsForLocations, coordinatesForMap, directionsUrlForLocation } = require('../utils/locationMapUtils');
const { buildLocationSummary } = require('../utils/locationPresentation');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function loadWebApi(fetchImpl) {
  const file = path.join(__dirname, '..', '..', 'QRAlalay-Web', 'src', 'services', 'api.js');
  const source = fs.readFileSync(file, 'utf8')
    .replace(/import\.meta\.env\.VITE_SUPABASE_URL/g, '"https://synthetic.supabase.test"')
    .replace(/import\.meta\.env\.EXPO_PUBLIC_SUPABASE_URL/g, '""')
    .replace(/import\.meta\.env\.VITE_SUPABASE_PUBLISHABLE_KEY/g, '"synthetic-publishable-key"')
    .replace(/import\.meta\.env\.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY/g, '""')
    .replace(/\bexport\s+const\s+api\s*=/g, 'const api =')
    + '\nmodule.exports = { api };\n';
  const makeStorage = () => {
    const map = new Map();
    return {
      get length() { return map.size; },
      key(i) { return [...map.keys()][i] ?? null; },
      getItem(k) { return map.has(k) ? map.get(k) : null; },
      setItem(k, v) { map.set(String(k), String(v)); },
      removeItem(k) { map.delete(String(k)); },
    };
  };
  const moduleObj = { exports: {} };
  vm.runInNewContext(source, {
    module: moduleObj,
    exports: moduleObj.exports,
    fetch: fetchImpl,
    localStorage: makeStorage(),
    sessionStorage: makeStorage(),
    crypto: crypto.webcrypto,
    TextEncoder,
    AbortSignal,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    URL, Date, Set, Map, JSON, Number, Error, console,
  }, { filename: file });
  return moduleObj.exports.api;
}

let seq = 0;
const residentPhotoModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '..', 'constants', 'residentPhoto.js'), 'utf8'),
).toString('base64')}`;
const locationConsentModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '..', 'constants', 'locationConsent.js'), 'utf8'),
).toString('base64')}`;

async function loadMobileSupabaseApi(rpcHandler) {
  const file = path.join(__dirname, '..', 'services', 'supabaseApi.js');
  const source = fs.readFileSync(file, 'utf8');
  const key = `__qralalayRet90Fixture${seq++}`;
  const storage = new Map();
  globalThis[key] = {
    supabase: {
      rpc: async (name, args) => rpcHandler(name, args),
      functions: { invoke: async () => ({ data: { data: {} }, error: null }) },
      auth: {
        getUser: async () => ({ data: { user: { id: 'auth-1' } }, error: null }),
        getSession: async () => ({ data: { session: null }, error: null }),
      },
      storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
    },
    getExpoPushToken: async () => null,
    sessionStorage: {
      getItem: async (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: async (k, v) => { storage.set(String(k), String(v)); },
      removeItem: async (k) => { storage.delete(String(k)); },
    },
    Crypto: { randomUUID: () => crypto.randomUUID(), getRandomBytesAsync: async (n) => crypto.randomBytes(n) },
  };
  const injected = source
    .replace("import { supabase } from './supabase';", `const { supabase } = globalThis.${key};`)
    .replace("import { getExpoPushToken } from './notifications';", `const { getExpoPushToken } = globalThis.${key};`)
    .replace("import { sessionStorage } from './sessionStorage';", `const { sessionStorage } = globalThis.${key};`)
    .replace("import * as Crypto from 'expo-crypto';", `const { Crypto } = globalThis.${key};`)
    .replace("from '../constants/locationConsent';", `from '${locationConsentModule}';`)
    .replace("from '../constants/residentPhoto';", `from '${residentPhotoModule}';`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(injected).toString('base64')}`);
  return mod.supabaseApi;
}

// Isolated synthetic 90-day retention backend matching migrations through 20261207090000.
function createRetentionBackend({ policyEnabled = true, policyVersion = 'synthetic-90d-v1', retentionDays = 90 } = {}) {
  let nowMs = Date.parse('2026-12-07T02:00:00Z');
  const nowIso = () => new Date(nowMs).toISOString();
  const consents = [];
  const cases = new Map();
  const requests = new Map();
  const shares = new Map();
  const historyPoints = [];
  const caseEvents = [];
  const auditLogs = [];
  const assignments = new Map();
  const verifiedGuardians = new Map([
    ['resident-1', new Set(['guardian-1'])],
    ['resident-2', new Set(['guardian-1'])],
  ]);
  const qrCards = new Map([
    [sha256('SYNTHETIC_QR_90D_CARD_00000000000000001'), { id: 'card-1', residentId: 'resident-1', barangayId: 'brgy-206' }],
    [sha256('SYNTHETIC_QR_90D_CARD_00000000000000002'), { id: 'card-2', residentId: 'resident-2', barangayId: 'brgy-206' }],
  ]);

  const jsonResp = (data, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => (status >= 200 && status < 300 ? { data } : { error: data }),
  });

  function canViewCase(caseId, actor) {
    const c = cases.get(caseId);
    if (!c || actor.barangayId !== c.barangayId) return false;
    if (actor.role === 'official') return true;
    if (actor.role === 'responder') return assignments.get(caseId)?.has(actor.id) === true;
    if (actor.role === 'guardian') return verifiedGuardians.get(c.residentId)?.has(actor.id) === true;
    return false;
  }

  async function handleFetch(url, init) {
    const body = JSON.parse(init.body || '{}');
    const fn = String(url).split('/').pop();
    if (fn === 'public-assistance-status') {
      const req = [...requests.values()].find((r) => r.requestTokenHash === sha256(body.requestToken));
      if (!req) return jsonResp({ code: 'REQUEST_NOT_FOUND', message: 'Not found' }, 404);
      const c = cases.get(req.caseId);
      const s = shares.get(req.idempotencyKey);
      return jsonResp({
        status: c.status,
        cancelled: req.cancelledAt !== null,
        cancellableUntil: req.cancellableUntil,
        initialLocationSubmitted: req.initialLocationSubmittedAt !== null,
        initialLocationRetained: Boolean(s.initialLatitude != null && !req.cancelledAt && c.status !== 'closed'),
      });
    }
    if (fn === 'location-share') {
      if (body.action === 'policy') {
        return jsonResp({ policy: policyEnabled ? { enabled: true, policyVersion, retentionDays } : { enabled: false, policyVersion: null, retentionDays: null } });
      }
      if (body.action === 'consent') {
        consents.push({
          requestSessionId: body.idempotencyKey,
          requestTokenHash: sha256(body.requestToken),
          locationTokenHash: sha256(body.locationToken),
          consentType: body.consentType,
          granted: body.granted === true,
          policyVersion: body.policyVersion,
        });
        return jsonResp({ recorded: true, granted: body.granted === true });
      }
      if (body.action === 'start') {
        const s = [...shares.values()].find((row) => row.locationTokenHash === sha256(body.locationToken));
        s.startedAt = nowIso();
        s.stoppedAt = null;
        if (body.retainLastKnown) s.retentionConsentAt = nowIso();
        return jsonResp({ sharing: true, expiresAt: s.expiresAt });
      }
      if (body.action === 'update') {
        const s = [...shares.values()].find((row) => row.locationTokenHash === sha256(body.locationToken));
        if (!s || s.stoppedAt) return jsonResp({ accepted: false, sharing: false });
        nowMs += 30_000;
        s.latitude = body.latitude; s.longitude = body.longitude; s.accuracyMeters = body.accuracyMeters;
        s.lastSharedAt = nowIso(); s.lastUpdateId = body.updateId; s.lastSequence += 1;
        s.lastEstimatedAddress = body.estimatedAddress || null;
        if (policyEnabled && s.historyConsentAt && !s.historyConsentWithdrawnAt) {
          // Two-point Location Summary upsert: replace any prior non-initial
          // point for this requester instead of accumulating intermediate rows.
          const existingIdx = historyPoints.findIndex(
            (h) => h.request_session_id === s.idempotencyKey && h.record_type !== 'initial',
          );
          const nextRow = {
            record_id: existingIdx >= 0 ? historyPoints[existingIdx].record_id : crypto.randomUUID(),
            update_id: body.updateId,
            request_session_id: s.idempotencyKey, location_session_id: s.locationSessionId,
            case_id: s.caseId, record_type: 'live_update', sequence: s.lastSequence,
            latitude: body.latitude, longitude: body.longitude, accuracy_meters: body.accuracyMeters,
            device_captured_at: body.deviceCapturedAt || nowIso(), server_received_at: nowIso(),
            source: 'requester_reported_gps', location_description: requests.get(s.idempotencyKey).locationDescription,
            estimated_address: body.estimatedAddress || null, policy_version: policyVersion,
            retention_expires_at: new Date(nowMs + retentionDays * 86400_000).toISOString(),
          };
          if (existingIdx >= 0) historyPoints[existingIdx] = nextRow;
          else historyPoints.push(nextRow);
        }
        return jsonResp({ accepted: true, sharing: true, sequence: s.lastSequence });
      }
      if (body.action === 'renew') {
        const req = [...requests.values()].find((r) => r.requestTokenHash === sha256(body.requestToken));
        const s = req ? shares.get(req.idempotencyKey) : null;
        if (!s || req.cancelledAt) return jsonResp({ sharing: false });
        const nextHash = sha256(body.locationToken);
        req.locationTokenHash = nextHash;
        s.locationTokenHash = nextHash;
        s.locationSessionId = crypto.randomUUID();
        s.startedAt = null;
        s.stoppedAt = null;
        s.expiresAt = new Date(nowMs + 30 * 60_000).toISOString();
        s.latitude = null; s.longitude = null; s.lastSharedAt = null; s.lastUpdateId = null; s.lastSequence = 0;
        return jsonResp({ sharing: true, expiresAt: s.expiresAt });
      }
      if (body.action === 'stop') {
        const s = [...shares.values()].find((row) => row.locationTokenHash === sha256(body.locationToken));
        s.stoppedAt = nowIso();
        if (!s.retentionConsentAt) { s.latitude = null; s.longitude = null; s.lastSharedAt = null; }
        return jsonResp({ sharing: false });
      }
      if (body.action === 'history_withdraw') {
        const s = [...shares.values()].find((row) => row.locationTokenHash === sha256(body.locationToken));
        s.historyConsentAt = null; s.historyPolicyVersion = null; s.historyConsentWithdrawnAt = nowIso();
        let erased = 0;
        for (let i = historyPoints.length - 1; i >= 0; i -= 1) {
          if (historyPoints[i].request_session_id === s.idempotencyKey) { historyPoints.splice(i, 1); erased += 1; }
        }
        auditLogs.push({ action: 'public_location.history_consent_withdrawn', caseId: s.caseId, result: erased ? 'evidence_erased' : 'no_history_to_erase' });
        return jsonResp({ withdrawn: true });
      }
    }
    if (fn === 'submit-assistance-request') {
      const card = qrCards.get(sha256(body.token));
      const reqHash = sha256(body.requestToken);
      const locHash = sha256(body.locationToken);
      const gpsGranted = [...consents].reverse().find((e) => e.requestSessionId === body.idempotencyKey && e.consentType === 'one_time_gps')?.granted === true;
      const histGranted = [...consents].reverse().find((e) => e.requestSessionId === body.idempotencyKey && e.consentType === 'historical_retention')?.granted === true;
      let existingCase = [...cases.values()].find((c) => c.residentId === card.residentId && c.status !== 'closed');
      let joinedExisting = Boolean(existingCase);
      if (!existingCase) {
        existingCase = { id: crypto.randomUUID(), residentId: card.residentId, barangayId: card.barangayId, status: 'new', outcome: null, createdAt: nowIso(), closedAt: null };
        cases.set(existingCase.id, existingCase);
      }
      const req = {
        idempotencyKey: body.idempotencyKey, caseId: existingCase.id,
        requestTokenHash: reqHash, locationTokenHash: locHash,
        locationDescription: body.locationDescription || null,
        cancellableUntil: new Date(nowMs + 5 * 60_000).toISOString(),
        cancelledAt: null, initialLocationSubmittedAt: gpsGranted && body.latitude != null ? nowIso() : null,
        createdAt: nowIso(),
      };
      requests.set(body.idempotencyKey, req);
      const initialUpdateId = gpsGranted && body.latitude != null ? crypto.randomUUID() : null;
      const locationSessionId = crypto.randomUUID();
      const share = {
        idempotencyKey: body.idempotencyKey, caseId: existingCase.id, locationTokenHash: locHash, locationSessionId,
        initialLocationSessionId: initialUpdateId ? locationSessionId : null, initialUpdateId,
        initialLatitude: gpsGranted ? (body.latitude ?? null) : null, initialLongitude: gpsGranted ? (body.longitude ?? null) : null,
        initialAccuracyMeters: gpsGranted ? (body.accuracyMeters ?? null) : null,
        initialReceivedAt: initialUpdateId ? nowIso() : null, initialExpiresAt: initialUpdateId ? new Date(nowMs + 30 * 60_000).toISOString() : null,
        initialEstimatedAddress: gpsGranted ? (body.initialEstimatedAddress || null) : null,
        startedAt: null, stoppedAt: null, expiresAt: new Date(nowMs + 30 * 60_000).toISOString(),
        latitude: null, longitude: null, accuracyMeters: null, lastSharedAt: null, lastUpdateId: null, lastSequence: initialUpdateId ? 1 : 0,
        lastEstimatedAddress: null, retentionConsentAt: null, retentionWithdrawnAt: null,
        historyConsentAt: policyEnabled && histGranted ? nowIso() : null,
        historyPolicyVersion: policyEnabled && histGranted ? policyVersion : null,
        historyConsentWithdrawnAt: null,
      };
      shares.set(body.idempotencyKey, share);
      if (share.historyConsentAt && initialUpdateId) {
        historyPoints.push({
          record_id: crypto.randomUUID(), update_id: initialUpdateId,
          request_session_id: share.idempotencyKey, location_session_id: share.initialLocationSessionId,
          case_id: existingCase.id, record_type: 'initial', sequence: 1,
          latitude: share.initialLatitude, longitude: share.initialLongitude, accuracy_meters: share.initialAccuracyMeters,
          device_captured_at: body.deviceCapturedAt || nowIso(), server_received_at: share.initialReceivedAt,
          source: 'requester_reported_gps', location_description: req.locationDescription,
          estimated_address: share.initialEstimatedAddress, policy_version: policyVersion,
          retention_expires_at: new Date(nowMs + retentionDays * 86400_000).toISOString(),
        });
      }
      return jsonResp({
        status: existingCase.status, joinedExisting, cancellableUntil: req.cancellableUntil,
        requestToken: body.requestToken, locationToken: body.locationToken,
        historyRetentionConsented: Boolean(share.historyConsentAt),
        initialLocationSubmitted: req.initialLocationSubmittedAt !== null,
        initialLocationRetained: share.initialLatitude != null,
      });
    }
    if (fn === 'cancel-assistance-request') {
      nowMs += 30_000;
      const req = [...requests.values()].find((r) => r.requestTokenHash === sha256(body.requestToken));
      req.cancelledAt = nowIso();
      const c = cases.get(req.caseId);
      const s = shares.get(req.idempotencyKey);
      s.stoppedAt = s.stoppedAt || nowIso();
      s.initialLatitude = null; s.initialLongitude = null; s.initialUpdateId = null;
      s.latitude = null; s.longitude = null; s.lastSharedAt = null;
      const keep = policyEnabled && Boolean(s.historyConsentAt) && !s.historyConsentWithdrawnAt;
      if (!keep) {
        for (let i = historyPoints.length - 1; i >= 0; i -= 1) {
          if (historyPoints[i].request_session_id === req.idempotencyKey) historyPoints.splice(i, 1);
        }
      }
      const remainingActive = [...requests.values()].filter((r) => r.caseId === c.id && r.cancelledAt === null);
      if (remainingActive.length === 0) {
        c.status = 'closed'; c.outcome = 'cancelled'; c.closedAt = nowIso();
        caseEvents.push({ event_id: crypto.randomUUID(), case_id: c.id, event_type: 'all_requests_withdrawn', created_at: nowIso() });
      } else {
        caseEvents.push({ event_id: crypto.randomUUID(), case_id: c.id, event_type: 'public_requester_withdrew', created_at: nowIso() });
      }
      return jsonResp({ cancelled: true });
    }
    throw new Error(`Unhandled fn: ${fn}`);
  }

  function closeCase(caseId) {
    nowMs += 30_000;
    const c = cases.get(caseId);
    c.status = 'closed'; c.outcome = 'assisted'; c.closedAt = nowIso();
    for (const s of shares.values()) {
      if (s.caseId !== caseId) continue;
      s.stoppedAt = s.stoppedAt || nowIso();
      s.initialLatitude = null; s.initialLongitude = null; s.initialUpdateId = null;
      s.latitude = null; s.longitude = null; s.lastSharedAt = null;
    }
    caseEvents.push({ event_id: crypto.randomUUID(), case_id: caseId, event_type: 'case_closed', created_at: nowIso() });
    auditLogs.push({ action: 'assistance_case.closed', caseId, result: 'success' });
  }

  function runExpiryCleanup() {
    let erased = 0;
    for (let i = historyPoints.length - 1; i >= 0; i -= 1) {
      if (Date.parse(historyPoints[i].retention_expires_at) <= nowMs) {
        const removed = historyPoints.splice(i, 1)[0];
        erased += 1;
        auditLogs.push({ action: 'public_location.history_points_expired', caseId: removed.case_id, result: 'erased' });
      }
    }
    return erased;
  }

  function rpcForActor(actor) {
    return async (name, args = {}) => {
      if (name === 'list_resident_case_history') {
        const residentCases = [...cases.values()].filter((c) => c.residentId === args.p_resident_id && canViewCase(c.id, actor));
        return { data: residentCases.map((c) => ({ case_id: c.id, status: c.status, outcome: c.outcome, created_at: c.createdAt, closed_at: c.closedAt, version: 1 })), error: null };
      }
      if (name === 'list_assistance_cases') {
        const list = [...cases.values()].filter((c) => canViewCase(c.id, actor));
        return { data: list.map((c) => ({ case_id: c.id, resident_id: c.residentId, status: c.status, outcome: c.outcome, created_at: c.createdAt, closed_at: c.closedAt })), error: null };
      }
      if (name === 'list_accessible_case_responder_photos') return { data: [], error: null };
      if (name === 'get_assistance_case') {
        if (!canViewCase(args.p_case_id, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
        const c = cases.get(args.p_case_id);
        return { data: [{ case_id: c.id, resident_id: c.residentId, status: c.status, outcome: c.outcome, created_at: c.createdAt, closed_at: c.closedAt }], error: null };
      }
      const caseId = args.p_case_id;
      if (!canViewCase(caseId, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
      const c = cases.get(caseId);
      const caseReqs = [...requests.values()].filter((r) => r.caseId === caseId);
      const activeCount = caseReqs.filter((r) => !r.cancelledAt && c.status !== 'closed').length;
      if (name === 'list_case_request_locations') {
        return {
          data: caseReqs.map((r, idx) => {
            const s = shares.get(r.idempotencyKey);
            const active = c.status !== 'closed' && !r.cancelledAt && !s.retentionWithdrawnAt;
            if (active && s.initialLatitude != null && !s.latitude) {
              return { requester_number: idx + 1, active_request_count: activeCount, sharing_status: 'unavailable', location_status: 'initial', latitude: s.initialLatitude, longitude: s.initialLongitude, accuracy_meters: s.initialAccuracyMeters, last_shared_at: s.initialReceivedAt, expires_at: s.initialExpiresAt };
            }
            return { requester_number: idx + 1, active_request_count: activeCount, sharing_status: active ? 'live' : 'stopped', location_status: active && s.latitude != null ? 'live' : 'unavailable', latitude: active ? s.latitude : null, longitude: active ? s.longitude : null, accuracy_meters: active ? s.accuracyMeters : null, last_shared_at: active ? s.lastSharedAt : null, expires_at: s.expiresAt };
          }),
          error: null,
        };
      }
      if (name === 'list_case_location_history_with_addresses') {
        const out = [];
        caseReqs.forEach((r, idx) => {
          const s = shares.get(r.idempotencyKey);
          for (const h of historyPoints.filter((pt) => pt.request_session_id === r.idempotencyKey && Date.parse(pt.retention_expires_at) > nowMs && !s.historyConsentWithdrawnAt)) {
            out.push({ ...h, requester_number: idx + 1, active_request_count: activeCount, record_state: (r.cancelledAt || c.status === 'closed') ? 'historical' : (h.record_type === 'initial' ? 'initial' : 'live') });
          }
        });
        return { data: out, error: null };
      }
      if (name === 'list_case_location_history_status') {
        return {
          data: caseReqs.map((r, idx) => {
            const s = shares.get(r.idempotencyKey);
            const hasRetained = historyPoints.some((pt) => pt.request_session_id === r.idempotencyKey && Date.parse(pt.retention_expires_at) > nowMs);
            const declined = [...consents].reverse().find((e) => e.requestSessionId === r.idempotencyKey && e.consentType === 'historical_retention')?.granted === false;
            return {
              requester_number: idx + 1,
              history_status: hasRetained ? 'history_available' : !policyEnabled ? 'retention_disabled' : declined ? 'retention_declined' : s.historyConsentWithdrawnAt ? 'evidence_deleted' : 'retention_expired',
              location_submission_status: r.initialLocationSubmittedAt ? 'submitted' : 'not_submitted',
            };
          }),
          error: null,
        };
      }
      if (name === 'get_case_history') {
        return { data: caseEvents.filter((ev) => ev.case_id === caseId), error: null };
      }
      throw new Error(`Unhandled RPC: ${name}`);
    };
  }

  return {
    handleFetch,
    rpcForActor,
    closeCase,
    runExpiryCleanup,
    advanceDays: (days) => { nowMs += days * 86400_000; },
    nowMs: () => nowMs,
    assignResponder: (caseId, responderId) => {
      if (!assignments.has(caseId)) assignments.set(caseId, new Set());
      assignments.get(caseId).add(responderId);
    },
    getCases: () => [...cases.values()],
    getAuditLogs: () => auditLogs,
  };
}

test('Section 8 full 15-point verification: 90-day retention across initial-only, live stop, withdrawal, case closure, Recipient Assistance History, multi-requester independence, consent withdrawal, 90-day expiry, and disabled state', async () => {
  const backend = createRetentionBackend({ policyEnabled: true, policyVersion: 'synthetic-90d-v1', retentionDays: 90 });
  const webApi1 = loadWebApi(backend.handleFetch);
  const webApi2 = loadWebApi(backend.handleFetch);
  const webApi3 = loadWebApi(backend.handleFetch);
  const card1 = 'SYNTHETIC_QR_90D_CARD_00000000000000001';
  const card2 = 'SYNTHETIC_QR_90D_CARD_00000000000000002';

  // (1, 2, 3, 4, 5, 11, 14) Case 1 has TWO independent requesters:
  // Requester 1 consents to 90-day history, submits initial GPS, sends live update, stops live sharing, then withdraws.
  // Requester 2 declines 90-day history, submits initial GPS, and stays active when Requester 1 withdraws.
  await webApi1.recordLocationConsentDecision(card1, 'one_time_gps', true);
  await webApi1.recordLocationConsentDecision(card1, 'historical_retention', true, 'synthetic-90d-v1');
  const req1 = await webApi1.recordScanEvent(card1, {
    locationDescription: 'Near Barangay 206 Hall', latitude: 14.6115, longitude: 120.9685, accuracyMeters: 12,
    deviceCapturedAt: new Date(backend.nowMs()).toISOString(),
    initialEstimatedAddress: 'Juan Luna Street, Barangay 206, Tondo, Manila',
    historyPolicyVersion: 'synthetic-90d-v1', historyRetentionDays: 90,
  });
  await webApi1.startLocationShare(req1.locationShareToken, { retainLastKnown: true });
  // Multiple successive live updates: intermediate points MUST be replaced, never accumulated!
  const intermediateUpdateId1 = crypto.randomUUID();
  await webApi1.updateLocationShare(req1.locationShareToken, {
    updateId: intermediateUpdateId1, latitude: 14.6118, longitude: 120.9688, accuracy: 11,
    capturedAt: new Date(backend.nowMs()).toISOString(),
    estimatedAddress: 'Intermediate Point 1, Tondo, Manila',
  });
  const intermediateUpdateId2 = crypto.randomUUID();
  await webApi1.updateLocationShare(req1.locationShareToken, {
    updateId: intermediateUpdateId2, latitude: 14.6120, longitude: 120.9690, accuracy: 10,
    capturedAt: new Date(backend.nowMs()).toISOString(),
    estimatedAddress: 'Intermediate Point 2, Tondo, Manila',
  });
  await webApi1.stopLocationShare(req1.locationShareToken);
  // Resume (renew) live sharing, send a new final update, and stop again -> STILL strictly 2 points!
  const renewed = await webApi1.renewLocationShare(card1, req1.cancelToken);
  assert.equal(renewed.sharing, true);
  await webApi1.startLocationShare(renewed.locationToken, { retainLastKnown: true });
  await webApi1.updateLocationShare(renewed.locationToken, {
    updateId: crypto.randomUUID(), latitude: 14.6122, longitude: 120.9691, accuracy: 9,
    capturedAt: new Date(backend.nowMs()).toISOString(),
    estimatedAddress: 'Dagupan Street, Barangay 206, Tondo, Manila',
  });
  await webApi1.stopLocationShare(renewed.locationToken);

  await webApi2.recordLocationConsentDecision(card1, 'one_time_gps', true);
  await webApi2.recordLocationConsentDecision(card1, 'historical_retention', false, 'synthetic-90d-v1');
  const req2 = await webApi2.recordScanEvent(card1, {
    locationDescription: 'Across pharmacy', latitude: 14.6130, longitude: 120.9700, accuracyMeters: 15,
    deviceCapturedAt: new Date(backend.nowMs()).toISOString(),
  });
  assert.equal(req2.joined, true);
  assert.equal(req2.historyRetentionConsented, false);

  // Requester 1 withdraws — must NOT terminate Requester 2's active session (14).
  await webApi1.cancelScan(req1.cancelToken, { historyPolicyVersion: 'synthetic-90d-v1' });
  const case1 = backend.getCases()[0];
  backend.assignResponder(case1.id, 'responder-1');
  assert.equal(case1.status, 'new', 'withdrawing requester 1 leaves case active for requester 2');

  // (2, 6) Case 2: initial location ONLY (live sharing NEVER started), 90-day consent granted, then case closed by official.
  await webApi3.recordLocationConsentDecision(card2, 'one_time_gps', true);
  await webApi3.recordLocationConsentDecision(card2, 'historical_retention', true, 'synthetic-90d-v1');
  await webApi3.recordScanEvent(card2, {
    locationDescription: 'Near chapel', latitude: 14.6140, longitude: 120.9710, accuracyMeters: 11,
    deviceCapturedAt: new Date(backend.nowMs()).toISOString(),
    initialEstimatedAddress: 'Barangay 206, Tondo, Manila',
    historyPolicyVersion: 'synthetic-90d-v1', historyRetentionDays: 90,
  });
  const case2 = backend.getCases()[1];
  backend.assignResponder(case2.id, 'responder-1');
  backend.closeCase(case2.id);

  // (7, 8, 9) Verify Official, Assigned Responder, and Verified Guardian can retrieve BOTH cases
  // via Recipient Assistance History (listResidentHistory -> getIncident -> CaseLocationCard RPCs).
  for (const actor of [
    { id: 'official-1', role: 'official', barangayId: 'brgy-206' },
    { id: 'responder-1', role: 'responder', barangayId: 'brgy-206' },
    { id: 'guardian-1', role: 'guardian', barangayId: 'brgy-206' },
  ]) {
    const mobileApi = await loadMobileSupabaseApi(backend.rpcForActor(actor));

    // Case 1 via Recipient 1 Assistance History: Requester 1 has 2 retained historical points; Requester 2 still has active initial point and 0 historical points.
    const r1History = await mobileApi.listResidentHistory('resident-1');
    assert.equal(r1History[0].id, case1.id);
    const c1Detail = await mobileApi.getIncident(case1.id);
    assert.equal(c1Detail.id, case1.id);
    const [c1Current, c1Hist, c1Status, c1Events] = await Promise.all([
      mobileApi.listCaseRequestLocations(case1.id),
      mobileApi.listCaseLocationHistory(case1.id),
      mobileApi.listCaseLocationHistoryStatus(case1.id),
      mobileApi.getCaseHistory(case1.id),
    ]);
    const c1Groups = groupRequesterHistory(c1Current, c1Hist, backend.nowMs());
    const g1 = c1Groups.find((g) => g.requesterNumber === 1);
    const g2 = c1Groups.find((g) => g.requesterNumber === 2);
    assert.equal(g1.records.length, 2, 'withdrawn requester 1 preserves strictly 2 summary points (initial + final after 3 updates & renewal)');
    assert.deepEqual(g1.intermediate, [], 'no intermediate movement points are retained');
    assert.equal(c1Hist.filter((r) => (r.requester_number ?? r.requesterNumber) === 1).length, 2, 'server returns at most 2 rows per requester');
    assert.equal(c1Hist.some((r) => [intermediateUpdateId1, intermediateUpdateId2].includes(r.update_id ?? r.updateId)), false, 'intermediate updates are absent from storage');
    assert.equal(g1.initial.estimatedAddress, 'Juan Luna Street, Barangay 206, Tondo, Manila');
    assert.equal(g1.latest.estimatedAddress, 'Dagupan Street, Barangay 206, Tondo, Manila');
    assert.ok(g1.latest.retentionExpiresAt, 'expiration date present for 90-day retained point');
    assert.equal(boundsForLocations([g1.initial, g1.latest]).length, 4, 'map bounds available');
    assert.ok(directionsUrlForLocation(g1.latest).includes('14.6122,120.9691'));
    assert.equal(c1Status.find((s) => s.requesterNumber === 1).historyStatus, 'history_available');
    assert.equal(c1Status.find((s) => s.requesterNumber === 2).historyStatus, 'retention_declined');
    assert.equal(g2.current.locationStatus, 'initial', 'requester 2 active initial point unaffected by requester 1 withdrawal');
    assert.equal(normalizeCaseLocationEvents(c1Events)[0].kind, 'request_withdrawn');

    // Case 2 via Recipient 2 Assistance History (closed case with initial-only 90-day retention).
    const r2History = await mobileApi.listResidentHistory('resident-2');
    assert.equal(r2History[0].id, case2.id);
    assert.equal(r2History[0].status, 'closed');
    const [c2Current, c2Hist, c2Events] = await Promise.all([
      mobileApi.listCaseRequestLocations(case2.id),
      mobileApi.listCaseLocationHistory(case2.id),
      mobileApi.getCaseHistory(case2.id),
    ]);
    const c2Groups = groupRequesterHistory(c2Current, c2Hist, backend.nowMs());
    assert.equal(c2Groups[0].records.length, 1, 'closed case preserves initial-only location without live sharing');
    assert.equal(buildLocationSummary(c2Groups[0].initial).estimatedAddress, 'Barangay 206, Tondo, Manila');
    assert.deepEqual(coordinatesForMap(c2Groups[0].initial), [120.971, 14.614]);
    assert.equal(normalizeCaseLocationEvents(c2Events)[0].kind, 'case_closed');
  }

  // (10) Unauthorized users denied (unassigned responder, unlinked guardian, foreign official).
  for (const unauthorized of [
    { id: 'responder-other', role: 'responder', barangayId: 'brgy-206' },
    { id: 'guardian-unlinked', role: 'guardian', barangayId: 'brgy-206' },
    { id: 'official-foreign', role: 'official', barangayId: 'brgy-999' },
  ]) {
    const unauthApi = await loadMobileSupabaseApi(backend.rpcForActor(unauthorized));
    await assert.rejects(() => unauthApi.listCaseLocationHistory(case1.id), /Not authorized/);
    await assert.rejects(() => unauthApi.listCaseLocationHistory(case2.id), /Not authorized/);
  }

  // (12) Separate historical consent withdrawal erases Requester 1's retained points immediately.
  const withdrewHist = await webApi1.withdrawLocationHistoryConsent(renewed.locationToken);
  assert.equal(withdrewHist.withdrawn, true);
  const officialApi = await loadMobileSupabaseApi(backend.rpcForActor({ id: 'official-1', role: 'official', barangayId: 'brgy-206' }));
  assert.equal((await officialApi.listCaseLocationHistory(case1.id)).length, 0);
  assert.equal((await officialApi.listCaseLocationHistoryStatus(case1.id)).find((s) => s.requesterNumber === 1).historyStatus, 'evidence_deleted');

  // (13) Simulated 90-day expiration removes Case 2's expired points while preserving the closed case & audit records.
  backend.advanceDays(91);
  assert.equal(backend.runExpiryCleanup(), 1, 'cleanup deletes expired 90-day record');
  assert.equal((await officialApi.listCaseLocationHistory(case2.id)).length, 0);
  assert.equal((await officialApi.getIncident(case2.id)).status, 'closed', 'non-location case record preserved');
  assert.ok(backend.getAuditLogs().some((a) => a.action === 'public_location.history_points_expired' && a.result === 'erased'));

  // (15) Disabled production retention is accurately represented.
  const disabledBackend = createRetentionBackend({ policyEnabled: false });
  const disabledWebApi = loadWebApi(disabledBackend.handleFetch);
  const disabledPolicy = await disabledWebApi.getLocationRetentionPolicy();
  assert.deepEqual(disabledPolicy, { enabled: false, policyVersion: null, retentionDays: null });
  await disabledWebApi.recordLocationConsentDecision(card1, 'one_time_gps', true);
  const disabledReq = await disabledWebApi.recordScanEvent(card1, {
    latitude: 14.6115, longitude: 120.9685, accuracyMeters: 12,
    deviceCapturedAt: new Date(disabledBackend.nowMs()).toISOString(),
  });
  await disabledWebApi.cancelScan(disabledReq.cancelToken);
  const disabledCase = disabledBackend.getCases()[0];
  const disabledOfficial = await loadMobileSupabaseApi(disabledBackend.rpcForActor({ id: 'official-1', role: 'official', barangayId: 'brgy-206' }));
  assert.equal((await disabledOfficial.listCaseLocationHistory(disabledCase.id)).length, 0);
  assert.equal((await disabledOfficial.listCaseLocationHistoryStatus(disabledCase.id))[0].historyStatus, 'retention_disabled');
});
