const { test } = require('node:test');
const assert = require('node:assert/strict');
const { groupRequesterHistory, markerKind, normalizeHistoryRow, sortHistory } = require('../components/locationHistory');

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

test('order is server receipt time, then sequence, then update id (device time ignored)', () => {
  const records = [
    row({ update_id: 'b', sequence: 2, server_received_at: '2026-12-05T01:00:30Z', device_captured_at: '2026-12-05T00:00:00Z' }),
    row({ update_id: 'z', sequence: 1, server_received_at: '2026-12-05T01:00:30Z' }),
    row({ update_id: 'a', sequence: 2, server_received_at: '2026-12-05T01:00:30Z' }),
    row({ update_id: 'c', sequence: 9, server_received_at: '2026-12-05T01:00:00Z', device_captured_at: '2026-12-05T02:00:00Z' }),
  ].map(normalizeHistoryRow);
  assert.deepEqual(sortHistory(records).map((record) => record.updateId), ['c', 'z', 'a', 'b']);
});

test('requesters stay independent and each has its own initial, intermediate and latest points', () => {
  const groups = groupRequesterHistory(
    [{ requesterNumber: 1, locationStatus: 'live' }, { requesterNumber: 2, locationStatus: 'unavailable' }, { requesterNumber: 3, locationStatus: 'live' }],
    [
      row({ record_type: 'initial', record_state: 'initial', update_id: 'i1', server_received_at: '2026-12-05T00:59:00Z' }),
      row({ record_id: 'h1', update_id: 'u1', sequence: 1, server_received_at: '2026-12-05T01:00:00Z' }),
      row({ record_type: 'latest', record_state: 'live', update_id: 'u2', sequence: 2, server_received_at: '2026-12-05T01:00:15Z' }),
      row({ requester_number: 3, record_id: 'h9', update_id: 'u9', record_state: 'last_known', server_received_at: '2026-12-05T01:01:00Z' }),
    ],
  );
  assert.deepEqual(groups.map((group) => group.requesterNumber), [1, 2, 3]);
  const [first, second, third] = groups;
  assert.equal(first.initial.updateId, 'i1');
  assert.equal(first.latest.updateId, 'u2');
  assert.deepEqual(first.intermediate.map((record) => record.updateId), ['u1']);
  assert.equal(markerKind(first.initial, first.latest), 'initial');
  assert.equal(markerKind(first.latest, first.latest), 'latest');
  assert.equal(markerKind(first.intermediate[0], first.latest), 'intermediate');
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
