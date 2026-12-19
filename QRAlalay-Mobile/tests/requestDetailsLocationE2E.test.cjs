const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');

const { groupRequesterHistory } = require('../utils/locationHistory');
const {
  coordinatesForMap,
  directionsUrlForLocation,
  hasUsableCoordinates,
  locationState,
} = require('../utils/locationMapUtils');
const { buildLocationSummary } = require('../utils/locationPresentation');

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

// Loads the real QRAlalay-Web/src/services/api.js module in a sandboxed VM with
// synthetic browser storage and a synthetic fetch handler simulating the exact
// Edge Function + PostgreSQL contract.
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
  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const localStorage = makeStorage();
  const sessionStorage = makeStorage();
  const sandbox = {
    module: moduleObj,
    exports: exportsObj,
    fetch: fetchImpl,
    localStorage,
    sessionStorage,
    crypto: crypto.webcrypto,
    TextEncoder,
    AbortSignal,
    btoa: (str) => Buffer.from(str, 'binary').toString('base64'),
    URL,
    Date,
    Set,
    Map,
    JSON,
    Number,
    Error,
    console,
  };
  vm.runInNewContext(source, sandbox, { filename: file });
  return { api: moduleObj.exports.api, localStorage, sessionStorage };
}

let mobileModuleSeq = 0;
const residentPhotoModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '..', 'constants', 'residentPhoto.js'), 'utf8'),
).toString('base64')}`;
const locationConsentModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '..', 'constants', 'locationConsent.js'), 'utf8'),
).toString('base64')}`;

// Loads the real QRAlalay-Mobile/services/supabaseApi.js module against a
// synthetic Supabase client exercising the exact RPC response shapes.
async function loadMobileSupabaseApi(rpcHandler) {
  const file = path.join(__dirname, '..', 'services', 'supabaseApi.js');
  const source = fs.readFileSync(file, 'utf8');
  const storageMap = new Map();
  const fixtureKey = `__qralalayE2EFixture${mobileModuleSeq++}`;
  globalThis[fixtureKey] = {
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
      getItem: async (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: async (k, v) => { storageMap.set(String(k), String(v)); },
      removeItem: async (k) => { storageMap.delete(String(k)); },
    },
    Crypto: {
      randomUUID: () => crypto.randomUUID(),
      getRandomBytesAsync: async (n) => crypto.randomBytes(n),
    },
  };
  const injected = source
    .replace("import { supabase } from './supabase';", `const { supabase } = globalThis.${fixtureKey};`)
    .replace("import { getExpoPushToken } from './notifications';", `const { getExpoPushToken } = globalThis.${fixtureKey};`)
    .replace("import { sessionStorage } from './sessionStorage';", `const { sessionStorage } = globalThis.${fixtureKey};`)
    .replace("import * as Crypto from 'expo-crypto';", `const { Crypto } = globalThis.${fixtureKey};`)
    .replace("from '../constants/locationConsent';", `from '${locationConsentModule}';`)
    .replace("from '../constants/residentPhoto';", `from '${residentPhotoModule}';`);
  const mod = await import(`data:text/javascript;base64,${Buffer.from(injected).toString('base64')}`);
  return { supabaseApi: mod.supabaseApi, storageMap };
}

// Faithful in-memory model of the PostgreSQL location tables & RPCs after
// migration 20261207090000 so the entire 9-layer path can be exercised in Node.
function createSyntheticBackend({ policyEnabled = false, policyVersion = 'fictional-90d-v1', retentionDays = 90 } = {}) {
  const consents = [];
  const cases = new Map();
  const requests = new Map(); // idempotencyKey -> row
  const shares = new Map();   // idempotencyKey -> row
  const historyPoints = [];
  const assignments = new Map(); // caseId -> Set(responderId)
  const verifiedGuardians = new Map([['resident-1', new Set(['guardian-1'])]]);
  const qrCards = new Map([[sha256('SYNTHETIC_QR_TOKEN_00000000000000000001'), {
    id: 'card-1', residentId: 'resident-1', barangayId: 'brgy-206',
  }]]);

  const jsonResp = (data, status = 200) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => (status >= 200 && status < 300 ? { data } : { error: data }),
  });

  function isAuthorized(caseId, actor) {
    const c = cases.get(caseId);
    if (!c || actor.barangayId !== c.barangayId) return false;
    if (actor.role === 'official') return true;
    if (actor.role === 'responder') return assignments.get(caseId)?.has(actor.id) === true;
    if (actor.role === 'guardian') return verifiedGuardians.get(c.residentId)?.has(actor.id) === true;
    return false;
  }

  async function handleFetch(url, init) {
    const body = JSON.parse(init.body || '{}');
    const fnName = String(url).split('/').pop();

    if (fnName === 'public-assistance-status') {
      const reqHash = sha256(body.requestToken);
      const req = [...requests.values()].find((r) => r.requestTokenHash === reqHash);
      if (!req) return jsonResp({ code: 'REQUEST_NOT_FOUND', message: 'Not found' }, 404);
      const c = cases.get(req.caseId);
      const s = shares.get(req.idempotencyKey);
      return jsonResp({
        status: c.status,
        cancelled: req.cancelledAt !== null,
        cancellableUntil: req.cancellableUntil,
        initialLocationSubmitted: req.initialLocationSubmittedAt !== null,
        initialLocationRetained: Boolean(s && s.initialLatitude != null && !req.cancelledAt && c.status !== 'closed' && Date.parse(s.initialExpiresAt) > Date.now()),
      });
    }

    if (fnName === 'location-share') {
      if (body.action === 'policy') {
        return jsonResp({
          policy: policyEnabled
            ? { enabled: true, policyVersion, retentionDays }
            : { enabled: false },
        });
      }
      if (body.action === 'consent') {
        const card = qrCards.get(sha256(body.token));
        if (!card) return jsonResp({ code: 'QR_NOT_ACTIVE', message: 'Inactive' }, 404);
        consents.push({
          eventId: body.eventId,
          requestSessionId: body.idempotencyKey,
          requestTokenHash: sha256(body.requestToken),
          locationTokenHash: sha256(body.locationToken),
          qrCardId: card.id,
          consentType: body.consentType,
          granted: body.granted === true,
          policyVersion: body.policyVersion,
          decidedAt: new Date().toISOString(),
        });
        return jsonResp({ recorded: true, granted: body.granted === true });
      }
      if (body.action === 'start') {
        const locHash = sha256(body.locationToken);
        const s = [...shares.values()].find((row) => row.locationTokenHash === locHash);
        if (!s) return jsonResp({ sharing: false });
        s.startedAt = new Date().toISOString();
        s.stoppedAt = null;
        if (body.retainLastKnown) s.retentionConsentAt = new Date().toISOString();
        return jsonResp({ sharing: true, expiresAt: s.expiresAt });
      }
      if (body.action === 'update') {
        const locHash = sha256(body.locationToken);
        const s = [...shares.values()].find((row) => row.locationTokenHash === locHash);
        if (!s || s.stoppedAt) return jsonResp({ accepted: false, sharing: false });
        const nowIso = new Date().toISOString();
        s.latitude = body.latitude;
        s.longitude = body.longitude;
        s.accuracyMeters = body.accuracyMeters ?? null;
        s.lastSharedAt = nowIso;
        s.lastUpdateId = body.updateId;
        s.lastSequence += 1;
        s.lastEstimatedAddress = body.estimatedAddress || null;
        if (policyEnabled && s.historyConsentAt && !s.historyConsentWithdrawnAt) {
          historyPoints.push({
            record_id: crypto.randomUUID(),
            update_id: body.updateId,
            request_session_id: s.idempotencyKey,
            location_session_id: s.locationSessionId,
            case_id: s.caseId,
            record_type: 'live_update',
            sequence: s.lastSequence,
            latitude: body.latitude,
            longitude: body.longitude,
            accuracy_meters: body.accuracyMeters ?? null,
            device_captured_at: body.deviceCapturedAt || nowIso,
            server_received_at: nowIso,
            source: 'requester_reported_gps',
            location_description: requests.get(s.idempotencyKey)?.locationDescription || null,
            estimated_address: body.estimatedAddress || null,
            policy_version: s.historyPolicyVersion,
            retention_expires_at: new Date(Date.now() + retentionDays * 86400_000).toISOString(),
          });
        }
        return jsonResp({ accepted: true, sharing: true, sequence: s.lastSequence });
      }
      if (body.action === 'stop') {
        const locHash = sha256(body.locationToken);
        const s = [...shares.values()].find((row) => row.locationTokenHash === locHash);
        if (s) {
          s.stoppedAt = new Date().toISOString();
          if (!s.retentionConsentAt) {
            s.latitude = null; s.longitude = null; s.accuracyMeters = null; s.lastSharedAt = null;
          }
        }
        return jsonResp({ sharing: false });
      }
      return jsonResp({});
    }

    if (fnName === 'submit-assistance-request') {
      const card = qrCards.get(sha256(body.token));
      if (!card) return jsonResp({ code: 'QR_NOT_ACTIVE', message: 'Inactive' }, 404);
      const reqHash = sha256(body.requestToken);
      const locHash = sha256(body.locationToken);
      const matchingConsent = [...consents].reverse().find((e) =>
        e.requestSessionId === body.idempotencyKey
        && e.requestTokenHash === reqHash
        && e.locationTokenHash === locHash
        && e.consentType === 'one_time_gps');
      const granted = matchingConsent?.granted === true;
      const historyConsent = [...consents].reverse().find((e) =>
        e.requestSessionId === body.idempotencyKey
        && e.requestTokenHash === reqHash
        && e.locationTokenHash === locHash
        && e.consentType === 'historical_retention');
      const nowIso = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
      const caseId = crypto.randomUUID();
      cases.set(caseId, {
        id: caseId, residentId: card.residentId, barangayId: card.barangayId,
        status: 'new', outcome: null, locationDescription: body.locationDescription || null,
        createdAt: nowIso,
      });
      const req = {
        idempotencyKey: body.idempotencyKey,
        caseId,
        requestTokenHash: reqHash,
        locationTokenHash: locHash,
        locationDescription: body.locationDescription || null,
        cancellableUntil: new Date(Date.now() + 5 * 60_000).toISOString(),
        cancelledAt: null,
        initialLocationSubmittedAt: granted && body.latitude != null ? nowIso : null,
        createdAt: nowIso,
      };
      requests.set(body.idempotencyKey, req);
      const initialUpdateId = granted && body.latitude != null ? crypto.randomUUID() : null;
      const locationSessionId = crypto.randomUUID();
      const share = {
        idempotencyKey: body.idempotencyKey,
        caseId,
        locationTokenHash: locHash,
        locationSessionId,
        initialLocationSessionId: initialUpdateId ? locationSessionId : null,
        initialUpdateId,
        initialSequence: initialUpdateId ? 1 : null,
        initialLatitude: granted ? (body.latitude ?? null) : null,
        initialLongitude: granted ? (body.longitude ?? null) : null,
        initialAccuracyMeters: granted ? (body.accuracyMeters ?? null) : null,
        initialDeviceCapturedAt: granted && body.latitude != null ? (body.deviceCapturedAt || nowIso) : null,
        initialReceivedAt: initialUpdateId ? nowIso : null,
        initialExpiresAt: initialUpdateId ? expiresAt : null,
        initialEstimatedAddress: granted ? (body.initialEstimatedAddress || null) : null,
        startedAt: null,
        stoppedAt: null,
        expiresAt,
        latitude: null,
        longitude: null,
        accuracyMeters: null,
        lastSharedAt: null,
        lastUpdateId: null,
        lastSequence: initialUpdateId ? 1 : 0,
        lastEstimatedAddress: null,
        retentionConsentAt: null,
        retentionWithdrawnAt: null,
        historyConsentAt: policyEnabled && historyConsent?.granted ? nowIso : null,
        historyPolicyVersion: policyEnabled && historyConsent?.granted ? policyVersion : null,
        historyConsentWithdrawnAt: null,
      };
      shares.set(body.idempotencyKey, share);
      if (share.historyConsentAt && initialUpdateId) {
        historyPoints.push({
          record_id: crypto.randomUUID(),
          update_id: initialUpdateId,
          request_session_id: share.idempotencyKey,
          location_session_id: share.initialLocationSessionId,
          case_id: caseId,
          record_type: 'initial',
          sequence: 1,
          latitude: share.initialLatitude,
          longitude: share.initialLongitude,
          accuracy_meters: share.initialAccuracyMeters,
          device_captured_at: share.initialDeviceCapturedAt,
          server_received_at: share.initialReceivedAt,
          source: 'requester_reported_gps',
          location_description: req.locationDescription,
          estimated_address: share.initialEstimatedAddress,
          policy_version: policyVersion,
          retention_expires_at: new Date(Date.now() + retentionDays * 86400_000).toISOString(),
        });
      }
      return jsonResp({
        caseId,
        status: 'new',
        joinedExisting: false,
        cancellableUntil: req.cancellableUntil,
        requestToken: body.requestToken,
        locationToken: body.locationToken,
        historyRetentionConsented: Boolean(share.historyConsentAt),
        initialLocationSubmitted: req.initialLocationSubmittedAt !== null,
        initialLocationRetained: share.initialLatitude != null,
      });
    }

    if (fnName === 'cancel-assistance-request') {
      const reqHash = sha256(body.requestToken);
      const req = [...requests.values()].find((r) => r.requestTokenHash === reqHash);
      if (!req) return jsonResp({ cancelled: false });
      req.cancelledAt = new Date().toISOString();
      const c = cases.get(req.caseId);
      const s = shares.get(req.idempotencyKey);
      // Mirrors DB cancellation triggers: temporary coordinates are cleared;
      // consented 90-day history points survive when policy is enabled.
      s.stoppedAt = s.stoppedAt || req.cancelledAt;
      s.initialLatitude = null; s.initialLongitude = null; s.initialUpdateId = null;
      s.latitude = null; s.longitude = null; s.lastSharedAt = null;
      const keep = policyEnabled && Boolean(s.historyConsentAt) && !s.historyConsentWithdrawnAt;
      if (!keep) {
        for (let i = historyPoints.length - 1; i >= 0; i -= 1) {
          if (historyPoints[i].request_session_id === req.idempotencyKey) historyPoints.splice(i, 1);
        }
      }
      c.status = 'closed';
      c.outcome = 'cancelled';
      return jsonResp({ cancelled: true });
    }

    throw new Error(`Unexpected endpoint: ${fnName}`);
  }

  function rpcForActor(actor) {
    return async (name, args = {}) => {
      const caseId = args.p_case_id;
      if (name === 'list_case_request_locations') {
        if (!isAuthorized(caseId, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
        const c = cases.get(caseId);
        const caseReqs = [...requests.values()].filter((r) => r.caseId === caseId);
        const activeCount = caseReqs.filter((r) => !r.cancelledAt && c.status !== 'closed').length;
        return {
          data: caseReqs.map((r, idx) => {
            const s = shares.get(r.idempotencyKey);
            const inactive = c.status === 'closed' || r.cancelledAt != null || s.retentionWithdrawnAt != null;
            let pointState = 'unavailable';
            let lat = null; let lon = null; let acc = null; let ts = null; let exp = s.expiresAt;
            if (!inactive) {
              if (s.startedAt && s.latitude != null && s.longitude != null && s.lastSharedAt && Date.parse(s.expiresAt) > Date.now()) {
                if (s.stoppedAt && s.retentionConsentAt) pointState = 'last_known';
                else if (!s.stoppedAt) pointState = 'live';
                if (pointState !== 'unavailable') {
                  lat = s.latitude; lon = s.longitude; acc = s.accuracyMeters; ts = s.lastSharedAt;
                }
              } else if (s.initialLatitude != null && s.initialLongitude != null && s.initialReceivedAt && Date.parse(s.initialExpiresAt) > Date.now()) {
                pointState = 'initial';
                lat = s.initialLatitude; lon = s.initialLongitude; acc = s.initialAccuracyMeters;
                ts = s.initialReceivedAt; exp = s.initialExpiresAt;
              }
            }
            const shareState = (c.status === 'closed' || r.cancelledAt || s.stoppedAt) ? 'stopped'
              : (s.startedAt && s.latitude != null ? 'live' : 'unavailable');
            return {
              requester_number: idx + 1,
              active_request_count: activeCount,
              sharing_status: shareState,
              location_status: pointState,
              latitude: lat,
              longitude: lon,
              accuracy_meters: acc,
              last_shared_at: ts,
              expires_at: exp,
            };
          }),
          error: null,
        };
      }

      if (name === 'list_case_location_history_with_addresses') {
        if (!isAuthorized(caseId, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
        const c = cases.get(caseId);
        const caseReqs = [...requests.values()].filter((r) => r.caseId === caseId);
        const activeCount = caseReqs.filter((r) => !r.cancelledAt && c.status !== 'closed').length;
        const out = [];
        caseReqs.forEach((r, idx) => {
          const s = shares.get(r.idempotencyKey);
          const stored = historyPoints.filter((h) => h.request_session_id === r.idempotencyKey
            && Date.parse(h.retention_expires_at) > Date.now() && !s.historyConsentWithdrawnAt);
          for (const h of stored) {
            out.push({
              ...h,
              requester_number: idx + 1,
              active_request_count: activeCount,
              record_state: r.cancelledAt ? 'historical'
                : h.record_type === 'initial' ? 'initial'
                  : (s.lastUpdateId === h.update_id && !s.stoppedAt && c.status !== 'closed') ? 'live' : 'historical',
            });
          }
          if (!r.cancelledAt && c.status !== 'closed' && s.initialUpdateId && !s.retentionWithdrawnAt
            && Date.parse(s.initialExpiresAt) > Date.now()
            && !stored.some((h) => h.update_id === s.initialUpdateId)) {
            out.push({
              record_id: null,
              update_id: s.initialUpdateId,
              request_session_id: r.idempotencyKey,
              location_session_id: s.initialLocationSessionId,
              requester_number: idx + 1,
              active_request_count: activeCount,
              record_type: 'initial',
              sequence: 1,
              latitude: s.initialLatitude,
              longitude: s.initialLongitude,
              accuracy_meters: s.initialAccuracyMeters,
              device_captured_at: s.initialDeviceCapturedAt,
              server_received_at: s.initialReceivedAt,
              source: 'requester_reported_gps',
              location_description: r.locationDescription,
              record_state: 'initial',
              policy_version: null,
              retention_expires_at: s.initialExpiresAt,
              estimated_address: s.initialEstimatedAddress,
            });
          }
        });
        return { data: out, error: null };
      }

      if (name === 'get_case_live_location_with_address') {
        if (!isAuthorized(caseId, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
        const c = cases.get(caseId);
        const s = [...shares.values()].find((row) => row.caseId === caseId && !requests.get(row.idempotencyKey)?.cancelledAt);
        if (!s || c.status === 'closed') {
          return { data: [{ share_state: 'unavailable', latitude: null, longitude: null, accuracy_meters: null, last_shared_at: null, expires_at: null, estimated_address: null, location_description: c.locationDescription }], error: null };
        }
        if (s.latitude != null) {
          return { data: [{ share_state: s.stoppedAt ? 'last_known' : 'live', latitude: s.latitude, longitude: s.longitude, accuracy_meters: s.accuracyMeters, last_shared_at: s.lastSharedAt, expires_at: s.expiresAt, estimated_address: s.lastEstimatedAddress, location_description: c.locationDescription }], error: null };
        }
        if (s.initialLatitude != null) {
          return { data: [{ share_state: 'initial', latitude: s.initialLatitude, longitude: s.initialLongitude, accuracy_meters: s.initialAccuracyMeters, last_shared_at: s.initialReceivedAt, expires_at: s.initialExpiresAt, estimated_address: s.initialEstimatedAddress, location_description: c.locationDescription }], error: null };
        }
        return { data: [{ share_state: 'unavailable', latitude: null, longitude: null }], error: null };
      }

      if (name === 'list_case_location_history_status') {
        if (!isAuthorized(caseId, actor)) return { data: null, error: { code: '42501', message: 'Not authorized for this case' } };
        const caseReqs = [...requests.values()].filter((r) => r.caseId === caseId);
        return {
          data: caseReqs.map((r, idx) => {
            const hasRetained = historyPoints.some((h) => h.request_session_id === r.idempotencyKey);
            const s = shares.get(r.idempotencyKey);
            const hasTemp = !r.cancelledAt && s.initialLatitude != null;
            return {
              requester_number: idx + 1,
              history_status: hasRetained ? 'history_available'
                : hasTemp ? 'temporary_location_available'
                  : !policyEnabled ? 'retention_disabled' : 'no_location_submitted',
              location_submission_status: r.initialLocationSubmittedAt ? 'submitted' : 'not_submitted',
            };
          }),
          error: null,
        };
      }

      throw new Error(`Unhandled RPC: ${name}`);
    };
  }

  return {
    handleFetch,
    rpcForActor,
    assignResponder: (caseId, responderId) => {
      if (!assignments.has(caseId)) assignments.set(caseId, new Set());
      assignments.get(caseId).add(responderId);
    },
    getOnlyCaseId: () => [...cases.keys()][0],
    getLatestCaseId: () => [...cases.keys()][cases.size - 1],
  };
}

function renderPipeline(currentRows, historyRows) {
  const groups = groupRequesterHistory(currentRows, historyRows);
  const group = groups.find((item) => item.records.length) || groups[0] || null;
  const point = group?.latest || group?.initial || group?.records?.[group.records.length - 1] || null;
  const state = group?.current ? locationState(group.current) : (point?.recordState || 'unavailable');
  return {
    groups,
    group,
    point,
    state: state === 'unavailable' && group?.initial ? 'initial' : state,
    summary: buildLocationSummary(point),
    mapCoords: point ? coordinatesForMap(point) : null,
    directionsUrl: point ? directionsUrlForLocation(point) : null,
  };
}

test('E2E Scenario A: active request with initial GPS ONLY (live sharing OFF, historical retention OFF, Photon OFF, no address) is viewable across Official, Assigned Responder, and Verified Guardian Request Details', async () => {
  const backend = createSyntheticBackend({ policyEnabled: false });
  const { api: webApi } = loadWebApi(backend.handleFetch);
  const token = 'SYNTHETIC_QR_TOKEN_00000000000000000001';

  // 1-2. Public website captures initial GPS after explicit one_time_gps consent and submits WITHOUT live sharing.
  const consent = await webApi.recordLocationConsentDecision(token, 'one_time_gps', true);
  assert.equal(consent.recorded, true);
  assert.equal(consent.granted, true);
  const submitted = await webApi.recordScanEvent(token, {
    bystanderNotes: 'Found near corner',
    locationDescription: 'Near Barangay 206 Hall',
    latitude: 14.6115,
    longitude: 120.9685,
    accuracyMeters: 12,
    deviceCapturedAt: new Date().toISOString(),
    initialEstimatedAddress: null,
  });
  assert.equal(submitted.initialLocationSubmitted, true);
  assert.equal(submitted.initialLocationRetained, true);

  const caseId = backend.getOnlyCaseId();
  backend.assignResponder(caseId, 'responder-1');

  // 3. Official, Assigned Responder, and Verified Guardian each open Request Details.
  const authorizedActors = [
    { id: 'official-1', role: 'official', barangayId: 'brgy-206' },
    { id: 'responder-1', role: 'responder', barangayId: 'brgy-206' },
    { id: 'guardian-1', role: 'guardian', barangayId: 'brgy-206' },
  ];
  for (const actor of authorizedActors) {
    const { supabaseApi } = await loadMobileSupabaseApi(backend.rpcForActor(actor));
    // Verify BOTH primary list_case_request_locations ALONE (even if history RPC hasn't finished yet)
    // AND merged list_case_request_locations + list_case_location_history_with_addresses.
    const currentRows = await supabaseApi.listCaseRequestLocations(caseId);
    assert.equal(currentRows.length, 1);
    assert.equal(currentRows[0].locationStatus, 'initial');
    assert.equal(currentRows[0].latitude, 14.6115);
    assert.equal(currentRows[0].longitude, 120.9685);
    assert.equal(hasUsableCoordinates(currentRows[0]), true);

    const currentOnly = renderPipeline(currentRows, []);
    assert.ok(currentOnly.point, `${actor.role} must render initial GPS even before history loads`);
    assert.equal(currentOnly.state, 'initial');
    assert.equal(currentOnly.summary.coordinates, '14.61150, 120.96850');
    assert.deepEqual(currentOnly.mapCoords, [120.9685, 14.6115]);
    assert.equal(currentOnly.directionsUrl, 'https://www.google.com/maps/dir/?api=1&destination=14.6115,120.9685');

    const historyRows = await supabaseApi.listCaseLocationHistory(caseId);
    const merged = renderPipeline(currentRows, historyRows);
    assert.equal(merged.group.records.length, 1, 'initial point must not duplicate when current + history merge');
    assert.equal(merged.state, 'initial');
    assert.equal(merged.summary.landmark, 'Near Barangay 206 Hall');
    assert.equal(merged.summary.coordinates, '14.61150, 120.96850');

    // Also verify single-location fallback RPC (get_case_live_location_with_address).
    const liveFallback = await supabaseApi.getCaseLiveLocation(caseId);
    assert.equal(liveFallback.state, 'initial');
    assert.equal(locationState(liveFallback), 'initial');
    assert.equal(liveFallback.latitude, 14.6115);
  }

  // 4. Unassigned responder is strictly denied.
  const { supabaseApi: unassignedApi } = await loadMobileSupabaseApi(
    backend.rpcForActor({ id: 'responder-unassigned', role: 'responder', barangayId: 'brgy-206' }),
  );
  await assert.rejects(() => unassignedApi.listCaseRequestLocations(caseId), /Not authorized/);
});

test('E2E Scenario B: full 18-step lifecycle with synthetic 90-day retention preserves location history after live stop and request withdrawal across Official, Assigned Responder, and Verified Guardian', async () => {
  const backend = createSyntheticBackend({ policyEnabled: true, policyVersion: 'fictional-90d-v1', retentionDays: 90 });
  const { api: webApi } = loadWebApi(backend.handleFetch);
  const token = 'SYNTHETIC_QR_TOKEN_00000000000000000001';

  const policy = await webApi.getLocationRetentionPolicy();
  assert.equal(policy.enabled, true);
  assert.equal(policy.retentionDays, 90);

  await webApi.recordLocationConsentDecision(token, 'one_time_gps', true);
  await webApi.recordLocationConsentDecision(token, 'historical_retention', true, policy.policyVersion);
  const sent = await webApi.recordScanEvent(token, {
    locationDescription: 'Near Barangay 206 Hall',
    latitude: 14.6115,
    longitude: 120.9685,
    accuracyMeters: 12,
    deviceCapturedAt: new Date().toISOString(),
    initialEstimatedAddress: 'Juan Luna Street, Barangay 206, Tondo, Manila',
    historyPolicyVersion: policy.policyVersion,
    historyRetentionDays: policy.retentionDays,
  });
  assert.equal(sent.historyRetentionConsented, true);

  const caseId = backend.getOnlyCaseId();
  backend.assignResponder(caseId, 'responder-1');

  // Start live sharing, send a movement update with resolved address, stop, then withdraw request.
  await webApi.startLocationShare(sent.locationShareToken, { retainLastKnown: true });
  await webApi.updateLocationShare(sent.locationShareToken, {
    updateId: crypto.randomUUID(),
    latitude: 14.6122,
    longitude: 120.9691,
    accuracy: 9,
    capturedAt: new Date().toISOString(),
    estimatedAddress: 'Dagupan Street, Barangay 206, Tondo, Manila',
  });
  await webApi.stopLocationShare(sent.locationShareToken);
  const cancelled = await webApi.cancelScan(sent.cancelToken, { historyPolicyVersion: policy.policyVersion });
  assert.equal(cancelled.cancelled, true);

  // Official, Assigned Responder, and Verified Guardian all open Request Details after withdrawal.
  for (const actor of [
    { id: 'official-1', role: 'official', barangayId: 'brgy-206' },
    { id: 'responder-1', role: 'responder', barangayId: 'brgy-206' },
    { id: 'guardian-1', role: 'guardian', barangayId: 'brgy-206' },
  ]) {
    const { supabaseApi } = await loadMobileSupabaseApi(backend.rpcForActor(actor));
    const [currentRows, historyRows, statusRows] = await Promise.all([
      supabaseApi.listCaseRequestLocations(caseId),
      supabaseApi.listCaseLocationHistory(caseId),
      supabaseApi.listCaseLocationHistoryStatus(caseId),
    ]);
    assert.equal(currentRows[0].locationStatus, 'unavailable');
    assert.equal(statusRows[0].historyStatus, 'history_available');

    const rendered = renderPipeline(currentRows, historyRows);
    assert.equal(rendered.group.records.length, 2);
    assert.equal(rendered.group.initial.estimatedAddress, 'Juan Luna Street, Barangay 206, Tondo, Manila');
    assert.equal(rendered.group.latest.estimatedAddress, 'Dagupan Street, Barangay 206, Tondo, Manila');
    assert.equal(rendered.point.estimatedAddress, 'Dagupan Street, Barangay 206, Tondo, Manila');
    assert.equal(rendered.summary.estimatedAddress, 'Dagupan Street, Barangay 206, Tondo, Manila');
    assert.deepEqual(rendered.mapCoords, [120.9691, 14.6122]);
  }
});

test('E2E Scenario C: repeat request after prior cancellation rotates stale capability BEFORE recording one_time_gps consent so GPS is never silently dropped', async () => {
  const backend = createSyntheticBackend({ policyEnabled: true, policyVersion: 'fictional-90d-v1', retentionDays: 90 });
  const { api: webApi } = loadWebApi(backend.handleFetch);
  const token = 'SYNTHETIC_QR_TOKEN_00000000000000000001';

  // First request submitted with history consent, then cancelled (so localStorage keeps the capability).
  await webApi.recordLocationConsentDecision(token, 'one_time_gps', true);
  await webApi.recordLocationConsentDecision(token, 'historical_retention', true, 'fictional-90d-v1');
  const first = await webApi.recordScanEvent(token, {
    latitude: 14.6100, longitude: 120.9680, accuracyMeters: 15,
    deviceCapturedAt: new Date().toISOString(),
    historyPolicyVersion: 'fictional-90d-v1', historyRetentionDays: 90,
  });
  await webApi.cancelScan(first.cancelToken, { historyPolicyVersion: 'fictional-90d-v1' });

  // Second request on the SAME QR card: consent must rotate away from the cancelled request's capability.
  await webApi.recordLocationConsentDecision(token, 'one_time_gps', true);
  const second = await webApi.recordScanEvent(token, {
    latitude: 14.6155, longitude: 120.9725, accuracyMeters: 10,
    deviceCapturedAt: new Date().toISOString(),
  });
  assert.notEqual(second.cancelToken, first.cancelToken);
  assert.equal(second.initialLocationSubmitted, true, 'second request initial GPS must NOT be dropped');
  assert.equal(second.initialLocationRetained, true);

  const secondCaseId = backend.getLatestCaseId();
  const { supabaseApi } = await loadMobileSupabaseApi(
    backend.rpcForActor({ id: 'official-1', role: 'official', barangayId: 'brgy-206' }),
  );
  const rows = await supabaseApi.listCaseRequestLocations(secondCaseId);
  assert.equal(rows[0].locationStatus, 'initial');
  assert.equal(rows[0].latitude, 14.6155);
  assert.equal(rows[0].longitude, 120.9725);
});

test('all three Request Details screens use useAlertDetails fallback and pass role-scoped allowRequesterLocations to CaseLocationCard', () => {
  const screens = [
    ['official', path.join(__dirname, '..', 'screens', 'official', 'AlertDetailsScreen.js'), /allowRequesterLocations=\{account\?\.role === 'barangay_official'\}/],
    ['responder', path.join(__dirname, '..', 'screens', 'responder', 'AlertDetailsScreen.js'), /allowRequesterLocations=\{isAssignedResponder\}/],
    ['guardian', path.join(__dirname, '..', 'screens', 'guardian', 'AlertDetailsScreen.js'), /allowRequesterLocations=\{account\?\.role === 'guardian'\}/],
  ];
  for (const [role, file, propPattern] of screens) {
    const source = fs.readFileSync(file, 'utf8');
    assert.match(source, /import useAlertDetails from "\.\.\/\.\.\/hooks\/useAlertDetails"/, `${role} Request Details must use useAlertDetails fallback`);
    assert.match(source, /<CaseLocationCard alert=\{alert\} /, `${role} Request Details must render CaseLocationCard`);
    assert.match(source, propPattern, `${role} Request Details must pass role-scoped allowRequesterLocations`);
  }
});
