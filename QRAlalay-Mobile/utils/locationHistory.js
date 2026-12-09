// Pure helpers for two-point Assistance Location Summary retrieval
// (list_case_location_history_with_addresses). Kept free of React so grouping,
// two-point minimization, identical-location detection, and ordering rules can
// be tested directly.
//
// Rules from the contract:
// - Every requester is independent: points are grouped by requester number and
//   never joined into one path across requesters or sessions.
// - At most TWO geographic points are kept per requester:
//     1) Initial reported location (`record_type === 'initial'`)
//     2) Last shared location (newest non-initial point, when live sharing occurred)
//   Intermediate GPS updates and movement trails are never retained or displayed.
// - Order is server receipt time, then sequence, then update ID. The device
//   time is shown for information only.
// - Only rows the server returned are shown. Nothing is fabricated or interpolated.

const CURRENT_STATES = new Set(['live', 'stale', 'last_known']);
const SAME_LOCATION_EPSILON = 1e-5; // ~1.1 meters at the equator (5 decimal places)
const LOCATION_RPC_NAMES = new Set([
  'list_case_request_locations',
  'list_case_location_history_with_addresses',
  'list_case_location_history_status',
  'get_case_shared_location',
  'get_case_history',
]);

const CASE_LOCATION_EVENT_KINDS = new Map([
  ['public_requester_withdrew', 'request_withdrawn'],
  ['public_requesters_cancelled', 'all_requests_withdrawn'],
  ['case_closed', 'case_closed'],
  ['case_reopened', 'case_reopened'],
]);

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function validCoordinates(latitude, longitude) {
  return latitude != null && longitude != null
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function expiredAt(value, nowMs) {
  if (value == null || value === '') return false;
  const expiry = Date.parse(value);
  return !Number.isFinite(expiry) || expiry <= nowMs;
}

// Returns true when two points represent the same reported location (within 5
// decimal places / ~1 meter) so the UI avoids duplicating identical initial
// and last shared locations while preserving both timestamps.
function locationsAreSamePlace(left, right) {
  if (!left || !right) return false;
  if (!validCoordinates(left.latitude, left.longitude) || !validCoordinates(right.latitude, right.longitude)) {
    return false;
  }
  return Math.abs(left.latitude - right.latitude) < SAME_LOCATION_EPSILON
    && Math.abs(left.longitude - right.longitude) < SAME_LOCATION_EPSILON;
}

function normalizeHistoryRow(row, nowMs = Date.now()) {
  if (!row) return null;
  const latitude = numberOrNull(row.latitude);
  const longitude = numberOrNull(row.longitude);
  if (!validCoordinates(latitude, longitude)) return null;
  const retentionExpiresAt = row.retention_expires_at || row.retentionExpiresAt || null;
  if (expiredAt(retentionExpiresAt, nowMs)) return null;
  return {
    recordId: row.record_id || row.recordId || null,
    updateId: row.update_id || row.updateId || null,
    requestSessionId: row.request_session_id || row.requestSessionId || null,
    locationSessionId: row.location_session_id || row.locationSessionId || null,
    requesterNumber: numberOrNull(row.requester_number ?? row.requesterNumber),
    activeRequestCount: numberOrNull(row.active_request_count ?? row.activeRequestCount) ?? 0,
    recordType: String(row.record_type || row.recordType || ''),
    sequence: numberOrNull(row.sequence),
    latitude,
    longitude,
    accuracyMeters: numberOrNull(row.accuracy_meters ?? row.accuracyMeters),
    deviceCapturedAt: row.device_captured_at || row.deviceCapturedAt || null,
    serverReceivedAt: row.server_received_at || row.serverReceivedAt || null,
    source: row.source || null,
    locationDescription: row.location_description || row.locationDescription || null,
    estimatedAddress: row.estimated_address || row.estimatedAddress || null,
    recordState: String(row.record_state || row.recordState || ''),
    policyVersion: row.policy_version || row.policyVersion || null,
    retentionExpiresAt,
  };
}

function normalizeCurrentLocation(row, nowMs = Date.now()) {
  if (!row) return null;
  const latitude = numberOrNull(row.latitude);
  const longitude = numberOrNull(row.longitude);
  if (!validCoordinates(latitude, longitude)) return null;
  const expiresAt = row.expiresAt || row.expires_at || row.retentionExpiresAt || row.retention_expires_at || null;
  if (expiredAt(expiresAt, nowMs)) return null;
  // Coordinates are authoritative evidence returned by the scoped RPC. A
  // sharing/history status can be `unavailable` while an eligible point is
  // still present, so status must not discard coordinates. Preserve the
  // reported status without relabeling the point as initial or live.
  const state = String(row.locationStatus || row.location_status || row.recordState
    || row.record_state || row.state || row.sharingStatus || row.sharing_status || 'unavailable');
  const requesterNumber = numberOrNull(row.requesterNumber ?? row.requester_number);
  const serverReceivedAt = row.lastSharedAt || row.last_shared_at || null;
  return {
    recordId: row.recordId || row.record_id || null,
    updateId: row.updateId || row.update_id || null,
    requestSessionId: row.requestSessionId || row.request_session_id || null,
    locationSessionId: row.locationSessionId || row.location_session_id || null,
    requesterNumber,
    activeRequestCount: numberOrNull(row.activeRequestCount ?? row.active_request_count) ?? 0,
    recordType: String(row.recordType || row.record_type || (state === 'initial' ? 'initial' : 'latest')),
    sequence: numberOrNull(row.sequence),
    latitude,
    longitude,
    accuracyMeters: numberOrNull(row.accuracyMeters ?? row.accuracy_meters),
    deviceCapturedAt: row.deviceCapturedAt || row.device_captured_at || null,
    serverReceivedAt,
    source: row.source || 'current_location_query',
    locationDescription: row.locationDescription || row.location_description || null,
    estimatedAddress: row.estimatedAddress || row.estimated_address || null,
    recordState: state,
    policyVersion: null,
    retentionExpiresAt: expiresAt,
  };
}

function compareRecords(left, right) {
  const leftTime = Date.parse(left.serverReceivedAt || '');
  const rightTime = Date.parse(right.serverReceivedAt || '');
  const a = Number.isFinite(leftTime) ? leftTime : Infinity;
  const b = Number.isFinite(rightTime) ? rightTime : Infinity;
  if (a !== b) return a - b;
  const leftSequence = left.sequence ?? Infinity;
  const rightSequence = right.sequence ?? Infinity;
  if (leftSequence !== rightSequence) return leftSequence - rightSequence;
  return String(left.updateId || '').localeCompare(String(right.updateId || ''));
}

function sortHistory(records) {
  return [...records].sort(compareRecords);
}

// Stable key for one point. Rows without record_id (initial/latest) use their
// session and update ID; the server never returns the same point twice.
function recordKey(record) {
  const requester = `requester-${record.requesterNumber ?? 'unknown'}`;
  if (record.recordId) return `${requester}-record-${record.recordId}`;
  if (record.updateId) {
    return `${requester}-${record.requestSessionId || record.locationSessionId || 'session-unknown'}-update-${record.updateId}`;
  }
  return `${requester}-${record.recordType}-${record.serverReceivedAt || 'time-unknown'}-${record.latitude},${record.longitude}`;
}

// 'initial' (ring) or 'latest' (pin). Intermediate route dots are not used.
function markerKind(record, latest) {
  if (record.recordType === 'initial') return 'initial';
  if (latest && recordKey(record) === recordKey(latest)) return 'latest';
  return 'latest';
}

function pickLatest(records) {
  const latestRows = records.filter((record) => record.recordType === 'latest');
  if (latestRows.length) return latestRows[latestRows.length - 1];
  const current = records.filter((record) => record.recordType !== 'initial' && CURRENT_STATES.has(record.recordState));
  if (current.length) return current[current.length - 1];
  // Withdrawn and closed requests mark retained points as `historical`. Pick
  // the single newest non-initial retained point so the last shared location
  // remains visible in the Location Summary and on the map.
  const retained = records.filter((record) => record.recordType !== 'initial' && record.recordState === 'historical');
  if (retained.length) return retained[retained.length - 1];
  const nonInitial = records.filter((record) => record.recordType !== 'initial');
  return nonInitial.length ? nonInitial[nonInitial.length - 1] : null;
}

function samePoint(left, right) {
  if (left.requesterNumber !== right.requesterNumber) return false;
  if (left.recordId && right.recordId) return left.recordId === right.recordId;
  if (left.updateId && right.updateId) {
    if (left.requestSessionId && right.requestSessionId
        && left.requestSessionId !== right.requestSessionId) return false;
    if (left.locationSessionId && right.locationSessionId
        && left.locationSessionId !== right.locationSessionId) return false;
    return left.updateId === right.updateId;
  }
  if (left.requestSessionId && right.requestSessionId
      && left.requestSessionId !== right.requestSessionId) return false;
  if (left.locationSessionId && right.locationSessionId
      && left.locationSessionId !== right.locationSessionId) return false;
  const leftTime = Date.parse(left.serverReceivedAt || '');
  const rightTime = Date.parse(right.serverReceivedAt || '');
  return left.latitude === right.latitude
    && left.longitude === right.longitude
    && Number.isFinite(leftTime)
    && Number.isFinite(rightTime)
    && leftTime === rightTime;
}

// Groups the current per-requester rows (list_case_request_locations) with the
// retained summary rows (list_case_location_history_with_addresses). Enforces
// the two-point Location Summary cap (initial + last shared only; never an
// intermediate movement trail) while keeping independent requesters isolated.
function groupRequesterHistory(currentRows = [], historyRows = [], nowMs = Date.now()) {
  const byRequester = new Map();
  const entry = (requesterNumber) => {
    const key = requesterNumber == null ? 'none' : String(requesterNumber);
    if (!byRequester.has(key)) byRequester.set(key, { requesterNumber, current: null, records: [] });
    return byRequester.get(key);
  };
  for (const current of currentRows || []) entry(current?.requesterNumber ?? null).current = current;
  for (const raw of historyRows || []) {
    const record = normalizeHistoryRow(raw, nowMs);
    if (record) entry(record.requesterNumber).records.push(record);
  }
  for (const row of currentRows || []) {
    const record = normalizeCurrentLocation(row, nowMs);
    if (!record) continue;
    const group = entry(record.requesterNumber);
    if (!group.records.some((existing) => samePoint(existing, record))) group.records.push(record);
  }
  return [...byRequester.values()]
    .map((group) => {
      const sorted = sortHistory(group.records);
      const initial = sorted.find((record) => record.recordType === 'initial') || null;
      const latest = pickLatest(sorted);
      const present = [initial, latest].filter(Boolean);
      const summary = present.length === 2 && recordKey(present[0]) === recordKey(present[1])
        ? [present[0]]
        : present;
      const sameLocation = Boolean(initial && latest && locationsAreSamePlace(initial, latest));
      return {
        ...group,
        records: summary,
        initial,
        latest,
        sameLocation,
        intermediate: [],
      };
    })
    .sort((left, right) => (left.requesterNumber ?? Infinity) - (right.requesterNumber ?? Infinity));
}

function sanitizeLocationRpcError(rpc, error) {
  const safeRpc = LOCATION_RPC_NAMES.has(rpc) ? rpc : 'location_rpc';
  const rawCode = typeof error?.code === 'string' ? error.code : '';
  const code = /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(rawCode)
    ? rawCode
    : Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
      ? `HTTP_${error.status}`
      : 'UNKNOWN';
  return { rpc: safeRpc, code };
}

// Only present real, case-scoped lifecycle events alongside location evidence.
// Reasons, actor IDs and other case events are deliberately omitted here.
function normalizeCaseLocationEvents(events = []) {
  return (Array.isArray(events) ? events : [])
    .map((event) => {
      const eventType = String(event?.event_type || event?.eventType || '');
      const kind = CASE_LOCATION_EVENT_KINDS.get(eventType);
      const createdAt = event?.created_at || event?.createdAt || null;
      if (!kind || !createdAt || !Number.isFinite(Date.parse(createdAt))) return null;
      return {
        id: String(event.event_id || event.id || `${eventType}:${createdAt}`),
        kind,
        createdAt,
      };
    })
    .filter(Boolean)
    .sort((left, right) => Date.parse(left.createdAt) - Date.parse(right.createdAt));
}

module.exports = {
  compareRecords,
  groupRequesterHistory,
  locationsAreSamePlace,
  markerKind,
  normalizeCaseLocationEvents,
  normalizeHistoryRow,
  normalizeCurrentLocation,
  recordKey,
  sanitizeLocationRpcError,
  sortHistory,
};
