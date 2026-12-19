const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translate } = require('./english.cjs');
const source = fs.readFileSync(path.join(__dirname, '../utils/responderStatus.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const t = (key, params) => translate('en', key, params);

test('response-team status covers assignment and safety/report states', async () => {
  const { responderTeamStatus } = await load();
  assert.deepEqual(responderTeamStatus({}, t), { text: 'Waiting for an official', tone: 'neutral', note: null, reportSubmitted: false });
  assert.equal(responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'pending_acceptance' }, t).tone, 'pending');
  assert.equal(responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'accepted', responderStatus: 'Waiting' }, t).text, 'Assignment accepted');
  assert.deepEqual(responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'accepted', responderStatus: 'Safe' }, t),
    { text: 'Safe recorded', tone: 'success', note: null, reportSubmitted: false });
  const safeWithReport = responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'accepted', responderStatus: 'Safe',
    report_submitted_at: '2026-12-17T00:00:00Z', final_action_summary: 'Synthetic report' }, t);
  assert.equal(safeWithReport.text, 'Safe recorded · Report submitted');
  assert.equal(safeWithReport.reportSubmitted, true);
  assert.equal(responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'accepted', responderStatus: 'Not Safe' }, t).tone, 'danger');
});

test('an earlier unreachable note remains visible after a later observation', async () => {
  const { responderTeamStatus } = await load();
  const status = responderTeamStatus({ responderName: 'Synthetic', assignment_status: 'accepted', responderStatus: 'Safe',
    responderUnreachableReason: 'Gate locked' }, t);
  assert.equal(status.note, 'Earlier note: Could not reach the location: Gate locked');
});
