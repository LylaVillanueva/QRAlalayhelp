// Pure helpers for list_case_location_history (backend commit 6c31b75,
// docs/architecture/location-history-api-contract.md). Kept free of React so
// the grouping and ordering rules can be tested directly.
//
// Rules from the contract:
// - Every requester is independent: points are grouped by requester number and
//   never joined into one path across requesters or sessions.
// - Order is server receipt time, then sequence, then update ID. The device
//   time is shown for information only.
// - The latest point is either a `latest` row or, when that point is already
//   retained, the history row whose record_state is live, stale or last_known.
// - Only rows the server returned are shown. Nothing is interpolated.

const CURRENT_STATES = new Set(['live', 'stale', 'last_known']);

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function validCoordinates(latitude, longitude) {
  return latitude != null && longitude != null
    && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180;
}

function normalizeHistoryRow(row) {
  if (!row) return null;
  const latitude = numberOrNull(row.latitude);
  const longitude = numberOrNull(row.longitude);
  if (!validCoordinates(latitude, longitude)) return null;
  return {
    recordId: row.record_id || null,
    updateId: row.update_id || null,
    requestSessionId: row.request_session_id || null,
    locationSessionId: row.location_session_id || null,
    requesterNumber: numberOrNull(row.requester_number),
    activeRequestCount: numberOrNull(row.active_request_count) ?? 0,
    recordType: String(row.record_type || ''),
    sequence: numberOrNull(row.sequence),
    latitude,
    longitude,
    accuracyMeters: numberOrNull(row.accuracy_meters),
    deviceCapturedAt: row.device_captured_at || null,
    serverReceivedAt: row.server_received_at || null,
    source: row.source || null,
    locationDescription: row.location_description || null,
    estimatedAddress: row.estimated_address || row.estimatedAddress || null,
    recordState: String(row.record_state || ''),
    policyVersion: row.policy_version || null,
    retentionExpiresAt: row.retention_expires_at || null,
  };
}

function normalizeCurrentLocation(row) {
  if (!row) return null;
  const latitude = numberOrNull(row.latitude);
  const longitude = numberOrNull(row.longitude);
  if (!validCoordinates(latitude, longitude)) return null;
  const state = String(row.locationStatus || row.location_status || '');
  if (!CURRENT_STATES.has(state) && state !== 'historical') return null;
  const requesterNumber = numberOrNull(row.requesterNumber ?? row.requester_number);
  const serverReceivedAt = row.lastSharedAt || row.last_shared_at || null;
  return {
    recordId: null,
    updateId: row.updateId || row.update_id || null,
    requestSessionId: row.requestSessionId || row.request_session_id || `current-${requesterNumber ?? 'none'}`,
    locationSessionId: row.locationSessionId || row.location_session_id || null,
    requesterNumber,
    activeRequestCount: numberOrNull(row.activeRequestCount ?? row.active_request_count) ?? 0,
    recordType: 'latest',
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
    retentionExpiresAt: row.retentionExpiresAt || row.retention_expires_at || null,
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
  if (record.recordId) return `record-${record.recordId}`;
  return `${record.recordType}-${record.requestSessionId || ''}-${record.locationSessionId || ''}-${record.updateId || record.serverReceivedAt || ''}`;
}

// 'initial' (ring), 'latest' (pin) or 'intermediate' (small dot).
function markerKind(record, latest) {
  if (record.recordType === 'initial') return 'initial';
  if (latest && recordKey(record) === recordKey(latest)) return 'latest';
  return 'intermediate';
}

function pickLatest(records) {
  const latestRows = records.filter((record) => record.recordType === 'latest');
  if (latestRows.length) return latestRows[latestRows.length - 1];
  const current = records.filter((record) => record.recordType !== 'initial' && CURRENT_STATES.has(record.recordState));
  return current.length ? current[current.length - 1] : null;
}

function samePoint(left, right) {
  return left.requesterNumber === right.requesterNumber
    && left.latitude === right.latitude
    && left.longitude === right.longitude
    && left.serverReceivedAt
    && right.serverReceivedAt
    && Date.parse(left.serverReceivedAt) === Date.parse(right.serverReceivedAt);
}

// Groups the current per-requester rows (list_case_request_locations) with the
// evidence rows (list_case_location_history). A requester appears if either
// source mentions it, so "no location" is still shown for that requester.
function groupRequesterHistory(currentRows = [], historyRows = []) {
  const byRequester = new Map();
  const entry = (requesterNumber) => {
    const key = requesterNumber == null ? 'none' : String(requesterNumber);
    if (!byRequester.has(key)) byRequester.set(key, { requesterNumber, current: null, records: [] });
    return byRequester.get(key);
  };
  for (const current of currentRows || []) entry(current?.requesterNumber ?? null).current = current;
  for (const raw of historyRows || []) {
    const record = raw?.recordType ? raw : normalizeHistoryRow(raw);
    if (record) entry(record.requesterNumber).records.push(record);
  }
  for (const row of currentRows || []) {
    const record = normalizeCurrentLocation(row);
    if (!record) continue;
    const group = entry(record.requesterNumber);
    if (!group.records.some((existing) => samePoint(existing, record))) group.records.push(record);
  }
  return [...byRequester.values()]
    .map((group) => {
      const records = sortHistory(group.records);
      const latest = pickLatest(records);
      const initial = records.find((record) => record.recordType === 'initial') || null;
      const intermediate = records.filter((record) => record !== initial && record !== latest);
      return { ...group, records, initial, latest, intermediate };
    })
    .sort((left, right) => (left.requesterNumber ?? Infinity) - (right.requesterNumber ?? Infinity));
}

module.exports = {
  compareRecords,
  groupRequesterHistory,
  markerKind,
  normalizeHistoryRow,
  normalizeCurrentLocation,
  recordKey,
  sortHistory,
};
