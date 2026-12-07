const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  groupRequesterHistory, locationsAreSamePlace, markerKind, normalizeCaseLocationEvents, normalizeHistoryRow, sanitizeLocationRpcError, sortHistory,
} = require('../utils/locationHistory');

const row = (extra) => ({
  record_id: null, update_id: null, request_session_id: 'req', location_session_id: 'loc', requester_number: 1,
  active_request_count: 2, record_type: 'live_update', sequence: 1, latitude: 14.6, longitude: 120.98,
  accuracy_meters: 10, device_captured_at: null, server_received_at: '2026-12-05T01:00:00Z', source: 'requester_reported_gps',
  location_description: null, record_state: 'historical', policy_version: null, retention_expires_at: null, ...extra,
});

test('rows without valid coordinates are dropped, never invented', () => {
  assert.equal(normalizeHistoryRow(row({ latitude: null })), null);
  assert.equal(normalizeHistoryRow(row({ latitude: 95 })), null);
  assert.equal(normalizeHistoryRow(row({})).accuracyMeters, 10);
});

test('saved estimated addresses travel with authorized history rows', () => {
  assert.equal(normalizeHistoryRow(row({ estimated_address: '12 Rizal Street, Manila' })).estimatedAddress,
    '12 Rizal Street, Manila');
  assert.equal(normalizeHistoryRow(row({ estimatedAddress: 'North gate' })).estimatedAddress, 'North gate');
});

test('order is server receipt time, then sequence, then update id (device time ignored)', () => {
  const records = [
    row({ update_id: 'b', sequence: 2, server_received_at: '2026-12-05T01:00:30Z', device_captured_at: '2026-12-05T00:00:00Z' }),
    row({ update_id: 'z', sequence: 1, server_received_at: '2026-12-05T01:00:30Z' }),
    row({ update_id: 'a', sequence: 2, server_received_at: '2026-12-05T01:00:30Z' }),
    row({ update_id: 'c', sequence: 9, server_received_at: '2026-12-05T01:00:00Z', device_captured_at: '2026-12-05T02:00:00Z' }),
  ].map(normalizeHistoryRow);
  assert.deepEqual(sortHistory(records).map((record) => record.updateId), ['c', 'z', 'a', 'b']);
});

test('requesters stay independent and retain at most two summary points (initial and last shared, no intermediate trail)', () => {
  const groups = groupRequesterHistory(
    [{ requesterNumber: 1, locationStatus: 'live' }, { requesterNumber: 2, locationStatus: 'unavailable' }, { requesterNumber: 3, locationStatus: 'live' }],
    [
      row({ record_type: 'initial', record_state: 'initial', update_id: 'i1', latitude: 14.6001, longitude: 120.9701, server_received_at: '2026-12-05T00:59:00Z' }),
      row({ record_id: 'h1', update_id: 'u1', sequence: 1, latitude: 14.6010, longitude: 120.9710, server_received_at: '2026-12-05T01:00:00Z' }),
      row({ record_type: 'latest', record_state: 'live', update_id: 'u2', sequence: 2, latitude: 14.6020, longitude: 120.9720, server_received_at: '2026-12-05T01:00:15Z' }),
      row({ requester_number: 3, record_id: 'h9', update_id: 'u9', record_state: 'last_known', server_received_at: '2026-12-05T01:01:00Z' }),
    ],
  );
  assert.deepEqual(groups.map((group) => group.requesterNumber), [1, 2, 3]);
  const [first, second, third] = groups;
  assert.equal(first.initial.updateId, 'i1');
  assert.equal(first.latest.updateId, 'u2');
  assert.equal(first.records.length, 2, 'at most two points retained per requester');
  assert.deepEqual(first.intermediate, [], 'intermediate updates are never retained or surfaced');
  assert.equal(first.sameLocation, false);
  assert.equal(markerKind(first.initial, first.latest), 'initial');
  assert.equal(markerKind(first.latest, first.latest), 'latest');
  assert.equal(second.records.length, 0);
  assert.equal(second.latest, null);
  // A retained point that is still the current one is treated as the latest.
  assert.equal(third.latest.updateId, 'u9');
  assert.equal(third.initial, null);
});

test('closed cases with no returned rows produce an empty history, not a guessed one', () => {
  const [group] = groupRequesterHistory([{ requesterNumber: 1, locationStatus: 'unavailable' }], []);
  assert.deepEqual([group.initial, group.latest, group.records.length], [null, null, 0]);
});

test('an empty successful history result does not hide an authorized current point', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([{
    requesterNumber: 4,
    activeRequestCount: 2,
    state: 'live',
    latitude: 14.6012,
    longitude: 120.9714,
    accuracyMeters: 11,
    lastSharedAt: '2026-12-05T02:00:00Z',
    requestSessionId: 'request-4',
    locationSessionId: 'location-4',
    updateId: 'update-4',
    expiresAt: '2026-12-06T00:30:00Z',
  }], [], now);
  assert.equal(group.latest.recordType, 'latest');
  assert.equal(group.latest.recordState, 'live');
  assert.equal(group.latest.requesterNumber, 4);
  assert.equal(group.latest.requestSessionId, 'request-4');
  assert.equal(group.latest.locationSessionId, 'location-4');
  assert.equal(group.records.length, 1);
});

test('a valid current coordinate remains visible when a status field says unavailable', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([{
    requesterNumber: 6, locationStatus: 'unavailable', state: 'unavailable',
    latitude: 14.602, longitude: 120.972, lastSharedAt: '2026-12-05T23:59:00Z',
    expiresAt: '2026-12-06T00:30:00Z',
  }], [], now);
  assert.equal(group.latest.latitude, 14.602);
  assert.equal(group.latest.longitude, 120.972);
  assert.equal(group.latest.recordState, 'unavailable');
});

test('the initial GPS point stays independent of retention and is never inferred from latest', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([{
    requesterNumber: 1, requestSessionId: 'req', locationSessionId: 'loc', updateId: 'latest-1',
    recordType: 'latest', locationStatus: 'live', latitude: 14.6015, longitude: 120.9718,
    lastSharedAt: '2026-12-05T23:59:30Z', expiresAt: '2026-12-06T00:30:00Z',
  }], [row({
    record_type: 'initial', record_state: 'initial', request_session_id: 'req', location_session_id: 'loc',
    update_id: 'initial-1', latitude: 14.6001, longitude: 120.9701,
    server_received_at: '2026-12-05T23:59:00Z', retention_expires_at: '2026-12-06T00:30:00Z',
    estimated_address: null, policy_version: null,
  })], now);
  assert.equal(group.initial.recordType, 'initial');
  assert.equal(group.initial.updateId, 'initial-1');
  assert.equal(group.initial.policyVersion, null);
  assert.equal(group.initial.latitude, 14.6001);
  assert.equal(group.initial.estimatedAddress, null);
  assert.equal(group.latest.updateId, 'latest-1');
  assert.equal(group.records.length, 2);

  const [latestOnly] = groupRequesterHistory([{
    requesterNumber: 2, recordType: 'latest', state: 'live', latitude: 14.61, longitude: 120.98,
    lastSharedAt: '2026-12-05T23:59:30Z', expiresAt: '2026-12-06T00:30:00Z',
  }], [], now);
  assert.equal(latestOnly.initial, null);
});

test('an absent readable address does not hide valid coordinates or timestamps', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([], [row({
    record_type: 'initial', record_state: 'initial', latitude: 14.6002, longitude: 120.9702,
    server_received_at: '2026-12-05T23:59:00Z', retention_expires_at: '2026-12-06T00:30:00Z',
    estimated_address: null,
  })], now);
  assert.equal(group.initial.latitude, 14.6002);
  assert.equal(group.initial.longitude, 120.9702);
  assert.equal(group.initial.serverReceivedAt, '2026-12-05T23:59:00Z');
  assert.equal(group.initial.estimatedAddress, null);
});

test('expired current and history points are omitted even when an RPC returns them', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([{
    requesterNumber: 1, locationStatus: 'last_known', latitude: 14.6, longitude: 120.98,
    lastSharedAt: '2026-12-05T23:30:00Z', expiresAt: '2026-12-05T23:59:59Z',
  }], [row({ retention_expires_at: '2026-12-05T23:59:59Z' })], now);
  assert.equal(group.records.length, 0);
  assert.equal(group.initial, null);
  assert.equal(group.latest, null);
});

test('current latest and initial history merge without replacing the initial point', () => {
  const [group] = groupRequesterHistory([{
    requesterNumber: 1, locationStatus: 'stale', latitude: 14.6015, longitude: 120.9718,
    accuracyMeters: 15, lastSharedAt: '2026-12-05T02:00:30Z',
  }], [
    row({ record_type: 'initial', record_state: 'initial', update_id: 'initial-1',
      latitude: 14.6001, longitude: 120.9701, server_received_at: '2026-12-05T02:00:00Z' }),
  ]);
  assert.equal(group.initial.latitude, 14.6001);
  assert.equal(group.latest.latitude, 14.6015);
  assert.equal(group.records.length, 2);
});

test('identical current and history copies of the latest point are deduplicated', () => {
  const [group] = groupRequesterHistory([{
    requesterNumber: 1, locationStatus: 'live', latitude: 14.6, longitude: 120.97,
    lastSharedAt: '2026-12-05T02:00:00Z',
  }], [row({ record_type: 'live_update', record_state: 'live', latitude: 14.6, longitude: 120.97,
    server_received_at: '2026-12-05T02:00:00Z' })]);
  assert.equal(group.records.length, 1);
  assert.equal(group.latest.recordType, 'live_update');
});

test('identical initial and final coordinates are flagged as sameLocation while preserving both timestamps', () => {
  const now = Date.parse('2026-12-06T00:00:00Z');
  const [group] = groupRequesterHistory([], [
    row({ record_type: 'initial', record_state: 'initial', update_id: 'point-1', sequence: 1,
      latitude: 14.6115, longitude: 120.9685, server_received_at: '2026-12-05T23:55:00Z',
      retention_expires_at: '2026-12-06T00:30:00Z' }),
    row({ record_type: 'live_update', record_state: 'historical', update_id: 'point-2', sequence: 2,
      latitude: 14.6115, longitude: 120.9685, server_received_at: '2026-12-05T23:59:00Z',
      retention_expires_at: '2026-12-06T00:30:00Z' }),
  ], now);
  assert.equal(group.records.length, 2);
  assert.equal(group.sameLocation, true);
  assert.equal(locationsAreSamePlace(group.initial, group.latest), true);
  assert.equal(group.initial.serverReceivedAt, '2026-12-05T23:55:00Z');
  assert.equal(group.latest.serverReceivedAt, '2026-12-05T23:59:00Z');
});

test('RPC failure diagnostics expose only allowlisted function names and sanitized codes', () => {
  const diagnostic = sanitizeLocationRpcError('list_case_location_history_with_addresses', {
    code: 'PGRST202', status: 403, message: 'private token and internal request data',
  });
  assert.deepEqual(diagnostic, {
    rpc: 'list_case_location_history_with_addresses', code: 'PGRST202',
  });
  assert.equal(JSON.stringify(diagnostic).includes('private token'), false);
  assert.deepEqual(sanitizeLocationRpcError('malicious-name', { status: 401 }), {
    rpc: 'location_rpc', code: 'HTTP_401',
  });
  assert.deepEqual(sanitizeLocationRpcError('list_case_request_locations', {
    code: 'credential-like-value', status: 500,
  }), { rpc: 'list_case_request_locations', code: 'HTTP_500' });
});

test('location history includes only real withdrawal and case lifecycle events without reasons or actor IDs', () => {
  const events = normalizeCaseLocationEvents([
    { event_id: 'closed', event_type: 'case_closed', created_at: '2026-12-06T03:20:00Z', reason: 'private reason', actor_id: 'private-user' },
    { event_id: 'withdrawn', event_type: 'public_requester_withdrew', created_at: '2026-12-06T03:10:00Z' },
    { event_id: 'all-withdrew', event_type: 'public_requesters_cancelled', created_at: '2026-12-06T03:15:00Z' },
    { event_id: 'ignored', event_type: 'guardian_contact_attempt_recorded', created_at: '2026-12-06T03:15:00Z' },
    { event_id: 'bad-time', event_type: 'case_reopened', created_at: 'not-a-date' },
  ]);
  assert.deepEqual(events, [
    { id: 'withdrawn', kind: 'request_withdrawn', createdAt: '2026-12-06T03:10:00Z' },
    { id: 'all-withdrew', kind: 'all_requests_withdrawn', createdAt: '2026-12-06T03:15:00Z' },
    { id: 'closed', kind: 'case_closed', createdAt: '2026-12-06T03:20:00Z' },
  ]);
});

test('withdrawn requests keep only initial and last shared summary points (no intermediate points)', () => {
  const now = Date.parse('2026-12-07T00:00:00Z');
  const [group] = groupRequesterHistory(
    [{ requesterNumber: 1, locationStatus: 'stopped' }],
    [
      row({
        record_id: 'h-init', record_type: 'initial', record_state: 'historical', update_id: 'u-init', sequence: 0,
        latitude: 14.6115, longitude: 120.9685, server_received_at: '2026-12-06T01:00:00Z',
        estimated_address: 'Juan Luna Street, Barangay 206, Tondo, Manila',
        policy_version: 'policy-90d-v1', retention_expires_at: '2027-03-06T01:00:00Z',
      }),
      row({
        record_id: 'h-mid', record_type: 'live_update', record_state: 'historical', update_id: 'u-mid', sequence: 1,
        latitude: 14.6118, longitude: 120.9688, server_received_at: '2026-12-06T01:01:00Z',
        estimated_address: 'Dagupan Street, Barangay 206, Tondo, Manila',
        policy_version: 'policy-90d-v1', retention_expires_at: '2027-03-06T01:01:00Z',
      }),
      row({
        record_id: 'h-last', record_type: 'live_update', record_state: 'historical', update_id: 'u-last', sequence: 2,
        latitude: 14.6122, longitude: 120.9691, server_received_at: '2026-12-06T01:02:00Z',
        estimated_address: 'Rizal Avenue, Barangay 206, Tondo, Manila',
        policy_version: 'policy-90d-v1', retention_expires_at: '2027-03-06T01:02:00Z',
      }),
    ],
    now,
  );
  assert.equal(group.records.length, 2);
  assert.equal(group.initial.updateId, 'u-init');
  assert.equal(group.initial.estimatedAddress, 'Juan Luna Street, Barangay 206, Tondo, Manila');
  assert.equal(group.latest.updateId, 'u-last');
  assert.equal(group.latest.estimatedAddress, 'Rizal Avenue, Barangay 206, Tondo, Manila');
  assert.deepEqual(group.intermediate, []);
});
