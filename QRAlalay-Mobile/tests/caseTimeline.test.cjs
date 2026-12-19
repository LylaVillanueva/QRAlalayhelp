const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
const load = () => import(`data:text/javascript;base64,${Buffer.from(read('utils/caseTimeline.js')).toString('base64')}`);

test('the activity timeline uses only events that happened, oldest first', async () => {
  const { buildCaseTimeline } = await load();
  const items = buildCaseTimeline({
    id: 'case-1', scannedBy: 'Public bystander', created_at: '2026-12-03T01:15:00Z',
    report_submitted_at: '2026-12-03T02:05:00Z', responderName: 'Carlo Reyes', closed_at: null,
  });
  assert.deepEqual(items.map((item) => item.title), ['Request created', 'Assistance report submitted']);
  assert.equal(items[0].subtitle, 'Person who scanned the QR card');
});

test('case audit rows are merged with the case timestamps without listing an action twice', async () => {
  const { buildCaseTimeline } = await load();
  const items = buildCaseTimeline({ id: 'case-1', created_at: '2026-12-03T01:15:00Z', closed_at: '2026-12-03T03:00:00Z' }, [
    { id: 'a2', target_type: 'assistance_case', target_id: 'case-1', action: 'assistance_case.escalated', title: 'Case escalated', actor: 'System', created_at: '2026-12-03T01:42:00Z' },
    { id: 'a1', target_type: 'assistance_case', target_id: 'case-1', action: 'assistance_case.assigned', title: 'Responder assigned', actor: 'Marites Ocampo', created_at: '2026-12-03T01:20:00Z' },
    { id: 'a3', target_type: 'assistance_case', target_id: 'case-1', action: 'assistance_case.closed', title: 'Assistance case closed', actor: 'Marites Ocampo', created_at: '2026-12-03T03:00:05Z' },
    { id: 'x', target_type: 'assistance_case', target_id: 'case-2', action: 'assistance_case.closed', title: 'Other case', created_at: '2026-12-03T01:30:00Z' },
    { id: 'y', target_type: 'resident', target_id: 'case-1', action: 'resident.updated', title: 'Not a case event', created_at: '2026-12-03T01:31:00Z' },
  ]);
  assert.deepEqual(items.map((item) => [item.title, item.tone]), [
    ['Request created', 'info'], ['Responder assigned', 'info'], ['Case escalated', 'danger'], ['Assistance case closed', 'success'],
  ]);
  assert.equal(items[1].subtitle, 'Marites Ocampo');
  assert.equal(items[2].subtitle, '');
});

test('events without a valid time are left out, and titles follow the language', async () => {
  const { buildCaseTimeline } = await load();
  assert.deepEqual(buildCaseTimeline({ id: 'case-1', created_at: 'not a date' }), []);
  const items = buildCaseTimeline({ id: 'case-1', created_at: '2026-12-03T01:15:00Z', outcome: 'cancelled', closed_at: '2026-12-03T01:16:00Z' },
    [], (key) => `fil:${key}`);
  assert.deepEqual(items.map((item) => item.title), ['fil:timelineCreated', 'fil:timelineWithdrawn']);
});

test('safety observation outcomes have explicit labels and safe tones; legacy success stays neutral', async () => {
  const { buildCaseTimeline } = await load();
  const base = { id: 'case-1', target_type: 'assistance_case', target_id: 'case-1',
    action: 'safety_observation.recorded', title: 'Safety observation recorded', actor: 'Synthetic observer',
    created_at: '2026-12-03T01:15:00Z' };
  const outcome = (result) => buildCaseTimeline({ id: 'case-1' }, [{ ...base, id: result, result }])[0];
  const notSafe = outcome('not_safe');
  assert.equal(notSafe.title, 'Not Safe observation recorded');
  assert.equal(notSafe.tone, 'danger');
  assert.equal(outcome('safe').title, 'Safe observation recorded');
  assert.equal(outcome('safe').tone, 'success');
  assert.equal(outcome('unable_to_verify').tone, 'pending');
  const legacy = outcome('success');
  assert.equal(legacy.title, 'Safety observation recorded');
  assert.equal(legacy.tone, 'info');
  assert.doesNotMatch(legacy.title.toLowerCase(), /\bsafe\b/);
});

test('every details screen hides the activity section when nothing was recorded', () => {
  for (const role of ['official', 'responder', 'guardian']) {
    const details = read(`screens/${role}/AlertDetailsScreen.js`);
    assert.match(details, /buildCaseTimeline\(alert, auditLogs, t\)/);
    assert.match(details, /timeline\.length \? \(/);
  }
});

test('the guardian dashboard never implies safety when there are no open requests', () => {
  const home = read('screens/guardian/HomeScreen.js');
  const empty = home.match(/<EmptyState icon="bell"[^\n]*\/>/)[0];
  assert.match(empty, /No open requests/);
  assert.doesNotMatch(empty, /check-circle|safe|success/i);
  assert.match(home, /navigation\.navigate\('EmergencyHelp', \{ call: 'barangay' \}\)/);
  assert.match(home, /navigation\.navigate\('EmergencyHelp', \{ call: '911' \}\)/);
});

test('responders still accept before reporting, and decline needs a reason', () => {
  const home = read('screens/responder/HomeScreen.js');
  const details = read('screens/responder/AlertDetailsScreen.js');
  for (const screen of [home, details]) {
    assert.match(screen, /assignment_status === 'pending_acceptance'|awaitingAcceptance/);
    assert.match(screen, /respond\('accepted'\)/);
    assert.match(screen, /respond\('declined', reason\)/);
  }
});
