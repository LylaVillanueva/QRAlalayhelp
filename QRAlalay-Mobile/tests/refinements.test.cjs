const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { english, translations } = require('./english.cjs');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const asModule = (text) => `data:text/javascript;base64,${Buffer.from(text).toString('base64')}`;
const labels = import(asModule(source('utils/labels.js')));

test('care recipient totals count people who are both senior and PWD once', async () => {
  const { careRecipientCounts, isSenior, isPwd, SENIOR, PWD, SENIOR_AND_PWD, CARE_CATEGORIES } = await labels;
  const people = [{ type: SENIOR }, { type: SENIOR }, { type: PWD }, { type: SENIOR_AND_PWD }, { type: SENIOR_AND_PWD }];
  assert.deepEqual(careRecipientCounts(people), { total: 5, seniors: 4, pwd: 3, both: 2 });
  assert.equal(careRecipientCounts([]).total, 0);
  assert.ok(isSenior(SENIOR_AND_PWD) && isPwd(SENIOR_AND_PWD));
  assert.ok(!isSenior(PWD) && !isPwd(SENIOR));
  assert.deepEqual(CARE_CATEGORIES.map((item) => item.value ?? item), [SENIOR, PWD, SENIOR_AND_PWD]);
});

test('the care recipient list uses the unique totals and keeps stored identifiers', () => {
  const screen = source('screens/official/ResidentScreen.js');
  assert.match(screen, /careRecipientCounts\(/);
  assert.match(screen, /t\('careRecipients'\)/);
  assert.match(screen, /t\('careRecipientsSubtitle'\)/);
  assert.match(screen, /isSenior\(/);
  assert.match(screen, /isPwd\(/);
  // Stored values and API routes keep the resident identifiers.
  assert.match(source('utils/labels.js'), /'Senior Citizen and Person with Disability'/);
});

test('Add User creates the account once and retries only the photo for that account', () => {
  const screen = source('screens/official/AddUserScreen.js');
  assert.equal((screen.match(/await addUser\(/g) || []).length, 1);
  assert.match(screen, /if \(inFlight\.current\) return;/);
  assert.match(screen, /if \(existing\) \{ await uploadPhoto\(existing\); return; \}/);
  assert.match(screen, /setCreated\(target\);\s*await uploadPhoto\(target\);/);
  assert.match(screen, /text: t\('tryAgain'\), onPress: \(\) => runSubmit\(target\)/);
  assert.match(screen, /text: t\('skipPhoto'\), style: 'cancel', onPress: \(\) => finish\(target, false\)/);
  assert.match(screen, /if \(created\) \{\s*if \(!photo\) \{ finish\(created, false\); return; \}/);
  assert.match(screen, /pointerEvents=\{created \? 'none' : 'auto'\}/);
  // The photo is optional for staff and guardians but needs consent when chosen.
  assert.match(screen, /if \(photo && !photoConsent\)/);
  assert.match(screen, /if \(!photo\) \{ finish\(target, false\); return; \}/);
});

test('account photo field offers camera, gallery, preview, removal and consent', () => {
  const field = english(source('components/AccountPhotoField.js'));
  assert.match(field, /choose\('camera'\)/);
  assert.match(field, /choose\('library'\)/);
  assert.match(field, /accessibilityRole="checkbox"/);
  assert.match(field, /Retake photo/);
  assert.match(field, /Replace photo from gallery/);
  assert.match(field, /optional/);
});

test('OTP request acknowledgment does not promise delivery or reveal account existence', () => {
  const { en, fil } = translations;
  assert.equal(en.checkYourEmail, 'Check your email');
  assert.equal(fil.checkYourEmail, 'Tingnan ang iyong email');
  assert.match(en.checkYourEmailBody, /if one arrives/i);
  assert.match(en.checkYourEmailBody, /same message whether or not/i);
  assert.match(fil.checkYourEmailBody, /kung matanggap/i);
  assert.match(fil.checkYourEmailBody, /pareho ang mensahe/i);
  assert.doesNotMatch(en.checkYourEmail, /sent|delivered/i);
  assert.doesNotMatch(fil.checkYourEmail, /naipadala|ipinadala/i);
});

test('privacy pages describe photo visibility consistently with the private storage rules', () => {
  const mobile = source('constants/legalContent.js');
  const website = fs.readFileSync(path.join(__dirname, '../../QRAlalay-Web/src/content/legal.js'), 'utf8');
  for (const content of [mobile, website]) {
    assert.match(content, /not included in public QR results/i);
    assert.match(content, /same-barangay official/i);
    assert.match(content, /verified linked guardian/i);
    assert.match(content, /responder assigned to a case/i);
    assert.match(content, /optional account photo/i);
    assert.match(content, /time-limited/i);
  }
});

test('stat tiles show one icon, one number and one label in pastel tones', () => {
  const parts = source('components/CaseParts.js');
  assert.match(parts, /TILE_TONES/);
  for (const tone of ['coral', 'yellow', 'blue', 'green']) assert.match(parts, new RegExp(`brandTones\\.${tone}`));
  for (const [file, keys] of [
    ['screens/official/HomeScreen.js', ['tileOpen', 'tileNeedResponder', 'careRecipients']],
    ['screens/guardian/HomeScreen.js', ['tileInMyCare', 'tileOpenRequests']],
    ['screens/responder/HomeScreen.js', ['tileAssigned', 'tileCompleted']],
    ['screens/official/ResidentScreen.js', ['tileTotal', 'tileSeniors', 'tilePwd']],
  ]) {
    const screen = source(file);
    for (const key of keys) assert.match(screen, new RegExp(`'${key}'`), `${file} uses ${key}`);
  }
});

test('no screen or component still calls the native Alert directly', () => {
  const dirs = ['screens', 'components', 'utils', 'contexts', 'services'];
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(__dirname, '..', dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(rel);
      else if (rel.endsWith('.js') && /\bAlert\.alert\(/.test(source(rel).replace(/\/\/.*$/gm, ''))) offenders.push(rel);
    }
  };
  dirs.forEach((dir) => fs.existsSync(path.join(__dirname, '..', dir)) && walk(dir));
  assert.deepEqual(offenders, []);
});

test('everyday labels say "Recipients"; Filipino keeps "Mga Inaalalayan"', () => {
  const en = translations.en;
  const fil = translations.fil;
  for (const key of ['residents', 'careRecipients', 'navRecipients', 'auditCareRecipients']) assert.equal(en[key], 'Recipients', key);
  assert.equal(en.myResidents, 'My Recipients');
  assert.equal(en.registerResident, 'Register recipient');
  assert.equal(en.residentProfile, 'Recipient profile');
  assert.equal(en.noResidentsFound, 'No recipients found');
  assert.equal(en.careRecipientsSubtitle, 'Senior Citizens & Persons with Disabilities');
  assert.equal(fil.careRecipients, 'Mga Inaalalayan');
  assert.equal(fil.residents, 'Mga Inaalalayan');
  // Explanatory and consent text keeps the fuller term where it adds clarity.
  assert.match(en.photoConsent, /care recipient/);
  assert.match(en.confirmGuardianAuthorized, /care recipient/);
});

test('bottom navigation uses the short Recipients label on one line at standard size', () => {
  assert.match(source('components/tabs/OfficialTabButtons.js'), /key: 'residents', labelKey: 'navRecipients', screen: 'ResidentScreen'/);
  assert.match(source('components/tabs/GuardianTabButtons.js'), /key: 'wards', labelKey: 'navRecipients', screen: 'ResidentScreen'/);
  assert.equal(translations.fil.navRecipients, 'Inaalalayan');
  const bar = source('components/tabs/TabBar.js');
  assert.match(bar, /fontScale > 1 \? \{ numberOfLines: 2 \} : \{ numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0\.85 \}/);
  assert.match(bar, /tabLabel: \{ fontSize: 12,/);
});
