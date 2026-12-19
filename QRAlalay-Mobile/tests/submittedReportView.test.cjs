const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, file), 'utf8'));

test('submitted responder report reloads authorized persisted revisions in a read-only view', () => {
  const screen = read('../screens/responder/SubmittedIncidentReportScreen.js');
  const api = read('../services/supabaseApi.js');
  const registry = read('../navigation/screenRegistry.js');
  assert.match(screen, /getCaseReports\(caseId\)/);
  assert.match(screen, /useFocusEffect/);
  for (const field of ['responderName', 'submittedAt', 'reviewedAt', 'reviewerName', 'actionsTaken', 'residentCondition', 'outcome', 'handoverDetails']) {
    assert.match(screen, new RegExp(`report\\.${field}`));
  }
  assert.match(api, /rpc\('get_case_report_details'/);
  assert.match(registry, /SubmittedIncidentReportScreen: ResponderSubmittedIncidentReportScreen/);
  assert.doesNotMatch(screen, /api\.submitCaseReport|TextInput|submitIncidentReport/);
  assert.match(screen, /Corrections are saved as a new audited report submission/);
});

test('a report can be reopened from the authorized responder case details', () => {
  const screen = read('../screens/responder/AlertDetailsScreen.js');
  assert.match(screen, /reportSubmitted \? 'SubmittedIncidentReportScreen'/);
  assert.match(screen, /View Submitted Assistance Report/);
});
