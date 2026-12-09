const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function extractComputeAge() {
  const source = read('components/ActiveEventParts.js');
  const match = source.match(/export function computeAge\([\s\S]*?\n\}/);
  assert.ok(match, 'computeAge helper is exported');
  const fnBody = match[0].replace(/^export /, '') + '\nreturn computeAge;';
  return new Function(fnBody)();
}

test('computeAge calculates accurate age from valid YYYY-MM-DD birth dates and ignores invalid/missing inputs', () => {
  const computeAge = extractComputeAge();
  const refDate = new Date(2026, 11, 7); // Dec 7, 2026
  assert.equal(computeAge('1950-05-10', refDate), 76);
  assert.equal(computeAge('1950-12-07', refDate), 76);
  assert.equal(computeAge('1950-12-08', refDate), 75);
  assert.equal(computeAge('', refDate), null);
  assert.equal(computeAge(null, refDate), null);
  assert.equal(computeAge('invalid', refDate), null);
  assert.equal(computeAge('2030-01-01', refDate), null);
});

test('all three Active Event screens use the shared hierarchy components and link to ProfileScreen', () => {
  for (const role of ['official', 'responder', 'guardian']) {
    const src = read(`screens/${role}/AlertDetailsScreen.js`);
    assert.match(src, /<RecipientSummary[\s\S]*?onViewProfile=/, `${role} renders RecipientSummary with View profile`);
    assert.match(src, /navigation\.navigate\('ProfileScreen', \{ residentId: alert\.residentId \}\)/, `${role} navigates to ProfileScreen`);
    assert.match(src, /<CaseLocationCard alert=\{alert\} /, `${role} renders consolidated CaseLocationCard`);
    assert.match(src, /<AssistanceNoteSection /, `${role} renders AssistanceNoteSection`);
    assert.match(src, /t\('responseTeam'\)/, `${role} groups personnel under Response team`);
    assert.match(src, /<PrimaryActionBar/, `${role} uses persistent PrimaryActionBar outside ScrollView`);
    assert.ok(
      src.indexOf('</ScrollView>') < src.indexOf('<PrimaryActionBar'),
      `${role} PrimaryActionBar sits outside ScrollView so it never covers scrollable content`,
    );
    // Primary hierarchy: RecipientSummary appears before CaseLocationCard, which appears before AssistanceNoteSection and Response Team.
    assert.ok(src.indexOf('<RecipientSummary') < src.indexOf('<CaseLocationCard'), `${role}: summary precedes location`);
    assert.ok(src.indexOf('<CaseLocationCard') < src.indexOf('<AssistanceNoteSection'), `${role}: location precedes assistance note`);
    assert.ok(src.indexOf('<AssistanceNoteSection') < src.indexOf("t('responseTeam')"), `${role}: assistance note precedes response team`);
  }
});

test('unresolved urgent safety observations auto-expand Safety observations so they are never hidden', () => {
  for (const role of ['official', 'responder', 'guardian']) {
    const src = read(`screens/${role}/AlertDetailsScreen.js`);
    assert.match(src, /const hasUrgentObservation = alert\.hasDiscrepancy[\s\S]*?alert\.guardianStatus === 'Not Safe'[\s\S]*?alert\.responderStatus === 'Not Safe'/);
    assert.match(src, /title=\{t\('safetyObservations'\)\}[\s\S]*?defaultOpen=\{hasUrgentObservation/);
  }
});

test('role permissions remain strictly isolated across Official, Responder, and Guardian screens', () => {
  const official = read('screens/official/AlertDetailsScreen.js');
  const responder = read('screens/responder/AlertDetailsScreen.js');
  const guardian = read('screens/guardian/AlertDetailsScreen.js');

  // Official retains assign/reassign, mark guardian unreachable, closure checks, and review & close.
  assert.match(official, /AssignResponder/);
  assert.match(official, /closeIncident/);
  assert.match(official, /markGuardianUnreachable/);
  assert.match(official, /t\('closureChecks'\)/);

  // Responder retains accept/decline, Safe/Not Safe observation, report submission/viewing, contact attempt, and unreachable location — NO official closure/assignment controls.
  assert.match(responder, /respond\('accepted'\)/);
  assert.match(responder, /respond\('declined', reason\)/);
  assert.match(responder, /markResponderUnreachable/);
  assert.match(responder, /markGuardianUnreachable/);
  assert.match(responder, /SubmittedIncidentReportScreen/);
  assert.match(responder, /IncidentReportScreen/);
  assert.doesNotMatch(responder, /closeIncident|AssignResponder|reviewAndClose/);

  // Guardian retains Safe/Not Safe observation, authorized EmergencyHelp contact, and read-only responder status — NO official or responder controls.
  assert.match(guardian, /ObservationActions/);
  assert.match(guardian, /navigation\.navigate\('EmergencyHelp'\)/);
  assert.doesNotMatch(guardian, /closeIncident|AssignResponder|markGuardianUnreachable|markResponderUnreachable|respondToAssignment|IncidentReportScreen/);
  assert.doesNotMatch(guardian, /resident\?\.guardianContact|confirmAndCallPhone/);
});

test('CaseLocationCard moves non-essential technical metadata into an expandable Location details disclosure while showing two-point Location Summary without intermediate trails', () => {
  const card = read('components/CaseLocationCard.js');
  assert.match(card, /const \[techDetailsOpen, setTechDetailsOpen\] = useState\(false\);/);
  assert.match(card, /const \[detailsOpen, setDetailsOpen\] = useState\(isClosedOrWithdrawn\);/);
  assert.match(card, /accessibilityState=\{\{ expanded: detailsOpen \}\}/);
  assert.match(card, /accessibilityState=\{\{ expanded: techDetailsOpen \}\}/);
  assert.match(card, /t\('locSummarySection'\)/);
  assert.match(card, /t\('locViewOnMap'\)/);
  assert.doesNotMatch(card, /additionalPoints|locShowExtraPoints|allPointsOpen/);
  // Technical disclaimer, accuracy, and map attribution sit inside techDetailsOpen, not cluttering the primary summary.
  const summaryStart = card.indexOf('{point && <View style={styles.summary}>');
  const techStart = card.indexOf('{techDetailsOpen && <View style={styles.techPanel}>');
  assert.ok(summaryStart > 0 && techStart > summaryStart);
  assert.ok(card.indexOf("t('locDisclaimer')") > techStart, 'locDisclaimer lives in expandable Location details');
  assert.ok(card.indexOf('OPENFREEMAP_ATTRIBUTION', summaryStart) > techStart, 'OpenFreeMap attribution lives in expandable Location details');
  assert.ok(card.indexOf('locationSummary.accuracyMeters') > techStart, 'accuracy lives in expandable Location details');
});

test('ActiveEventParts supports expandable long assistance notes without permanent truncation', () => {
  const parts = read('components/ActiveEventParts.js');
  assert.match(parts, /LONG_NOTE_THRESHOLD/);
  assert.match(parts, /numberOfLines=\{isLong && !expanded \? 3 : undefined\}/);
  assert.match(parts, /accessibilityState=\{\{ expanded \}\}/);
  assert.match(parts, /t\('readMore'\)/);
  assert.match(parts, /t\('showLess'\)/);
});
