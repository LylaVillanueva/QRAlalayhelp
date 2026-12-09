// Source-level checks for the 2026-12-05 website refinements: translations,
// dialogs, location consent rules and call buttons.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = path.join(__dirname, '../src');
const read = (file) => fs.readFileSync(path.join(src, file), 'utf8');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}
const sourceFiles = walk(src).filter((file) => /\.(jsx?|cjs|mjs)$/.test(file));

const i18n = read('i18n.jsx');
const literal = i18n.slice(i18n.indexOf('const STRINGS = ') + 'const STRINGS = '.length, i18n.indexOf('\n};', i18n.indexOf('const STRINGS')) + 2);
const STRINGS = vm.runInNewContext(`(${literal})`);
const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('English and Filipino have the same keys and the same placeholders', () => {
  assert.deepEqual(Object.keys(STRINGS.fil).sort(), Object.keys(STRINGS.en).sort());
  for (const key of Object.keys(STRINGS.en)) {
    assert.deepEqual(placeholders(STRINGS.fil[key]), placeholders(STRINGS.en[key]), `placeholders differ for ${key}`);
    // legalEnglishOnly is intentionally blank in English (the note only matters in Filipino).
    if (key !== 'legalEnglishOnly') assert.ok(String(STRINGS.en[key]).trim(), `empty English string ${key}`);
    assert.ok(String(STRINGS.fil[key]).trim(), `empty Filipino string ${key}`);
  }
});

test('every literal t(key) used in the website is translated', () => {
  const missing = [];
  for (const file of sourceFiles) {
    for (const match of fs.readFileSync(file, 'utf8').matchAll(/\bt\(\s*'([A-Za-z0-9_]+)'/g)) {
      if (!(match[1] in STRINGS.en)) missing.push(`${path.relative(src, file)}: ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('ordinary labels say Recipient, not Care Recipient', () => {
  assert.equal(STRINGS.en.recipient, 'Recipient');
  for (const value of Object.values(STRINGS.en)) assert.doesNotMatch(String(value), /Care Recipient/);
});

test('the website never uses native browser alert, confirm or prompt', () => {
  for (const file of sourceFiles) {
    const code = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /\bwindow\.(alert|confirm|prompt)\s*\(|(^|[^.\w])(alert|confirm|prompt)\s*\(/m, path.relative(src, file));
  }
});

test('submitting a request never starts live sharing; live start needs the consent dialog', () => {
  const scan = read('pages/ScanPage.jsx');
  const submitBody = scan.slice(scan.indexOf('async function submit'), scan.indexOf('\n  }\n', scan.indexOf('async function submit')));
  assert.ok(submitBody.length > 50, 'submit() found');
  assert.doesNotMatch(submitBody, /startLocationShare|liveSession\.start\(|\.resume\(/);
  // Only the dialog confirmation handlers start or resume live sharing.
  const starts = [...scan.matchAll(/liveSession\.(start|resume)\(/g)].length;
  assert.ok(starts >= 1);
  assert.match(scan, /function confirmStart/);
  const api = read('services/api.js');
  assert.match(api, /explicitConsent:\s*true/);
});

test('returning to the page never auto-resumes live sharing', () => {
  const scan = read('pages/ScanPage.jsx');
  const handler = scan.slice(scan.indexOf('visibilitychange') - 400, scan.indexOf('visibilitychange') + 400);
  assert.match(handler, /\.pause\(\)/);
  assert.doesNotMatch(handler, /\.resume\(\)|\.start\(/);
});

test('cancellation is shown only from the server deadline', () => {
  const scan = read('pages/ScanPage.jsx');
  assert.match(scan, /cancellableUntil/);
  assert.doesNotMatch(scan, /Date\.now\(\)\s*\+\s*\d+\s*\*\s*60/);
});

test('branded dialog is accessible: modal semantics, focus management, Escape, destructive styling', () => {
  const dialog = read('components/Dialog.jsx');
  assert.match(dialog, /aria-modal="true"/);
  assert.match(dialog, /alertdialog/);
  assert.match(dialog, /aria-labelledby/);
  assert.match(dialog, /Escape/);
  assert.match(dialog, /inert/);
  assert.match(dialog, /button--danger/);
  assert.match(dialog, /createPortal/);
});

test('Call Barangay appears only for a configured contact; Call 911 is always rendered', () => {
  const actions = read('components/CallActions.jsx');
  assert.match(actions, /showBarangay\s*&&\s*methods\.map/);
  assert.match(actions, /validContact\(type,\s*value\)/);
  assert.equal([...actions.matchAll(/href="tel:911"/g)].length, 2);
  const scan = read('pages/ScanPage.jsx');
  assert.match(scan, /<CallActions/);
  for (const value of Object.values(STRINGS.en)) {
    assert.doesNotMatch(String(value), /responder (has been|was) (notified|dispatched)|help is on the way/i);
  }
});

test('expanded historical retention stays off unless the server policy enables it', () => {
  const scan = read('pages/ScanPage.jsx');
  assert.match(scan, /locationPolicy\?*\.enabled/);
});

test('GPS and external address lookup remain separate optional choices with a safe fallback', () => {
  const scan = read('pages/ScanPage.jsx');
  const api = read('services/api.js');
  assert.match(scan, /\[addressLookupChoice,\s*setAddressLookupChoice\]\s*=\s*useState\(false\)/);
  assert.match(scan, /external_address_lookup/);
  assert.match(scan, /VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED === 'true'/);
  assert.match(scan, /externalAddressLookupUnavailable/);
  assert.match(scan, /setAddressLookupChoice\(false\)/);
  assert.match(scan, /canResolveInitialLocationAddress\(/);
  assert.match(api, /action:\s*'resolve_initial_address'/);
  assert.match(STRINGS.en.oneTimeLocationConsentShort, /authorized officials/);
  assert.match(STRINGS.en.oneTimeLocationConsentShort, /find this request/);
  assert.match(STRINGS.en.oneTimeLocationConsentShort, /30 minutes/);
  assert.match(STRINGS.en.dlgStartBody, /assigned responder/);
  assert.match(STRINGS.en.dlgHistoryLabel, /up to \{days\} days/);
  assert.match(scan, /<summary>\{t\('showHistoryPrivacy'\)\}<\/summary>/);
  assert.match(STRINGS.en.historyRetentionDetails, /withdraw this consent/);
  assert.match(STRINGS.en.addressLookupPrivacyDetails, /rounded/);
  assert.match(STRINGS.en.addressLookupPrivacyDetails, /Photon/);
  assert.match(STRINGS.en.addressLookupPrivacyDetails, /QR token or request credentials/);
  assert.match(STRINGS.en.addressLookupPrivacyDetails, /no uptime guarantee or published usage cap/);
  assert.match(STRINGS.fil.addressLookupPrivacyDetails, /walang garantisadong uptime o inilathalang usage cap/i);
  assert.match(STRINGS.en.locAddressAttribution, /OpenStreetMap contributors.*Geocoding by Photon/);
});

test('public website Location Summary retention copy accurately distinguishes enabled policy from disabled state', () => {
  const scan = read('pages/ScanPage.jsx');
  assert.match(scan, /locationPolicy\?\.enabled\s*\?\s*t\('locDetailHistoryEnabled'/);
  assert.match(scan, /locationPolicy\?\.enabled\s*\?\s*t\('locationPrivacyDetailsEnabled'/);
  assert.match(STRINGS.en.locDetailHistoryEnabled, /With your consent, only your initial and last shared locations may be retained for up to \{days\} days for assistance documentation\. Your movement history will not be stored\./);
  assert.match(STRINGS.en.locDetailHistoryEnabled, /optional and separate from live location sharing/i);
  assert.match(STRINGS.en.dlgHistoryLabel, /With your consent, only your initial and last shared locations may be retained for up to \{days\} days for assistance documentation\. Your movement history will not be stored\./);
  assert.match(STRINGS.en.locDetailHistory, /off while its privacy policy is under review/i);
  assert.doesNotMatch(STRINGS.en.locDetailHistory, /90 days/);
  assert.doesNotMatch(STRINGS.en.locationPrivacyDetails, /90 days/);
  assert.match(STRINGS.fil.locDetailHistoryEnabled, /ang una at huling lokasyong ibinahagi mo lamang ang maaaring itago nang hanggang \{days\} araw para sa dokumentasyon ng pag-alalay\. Hindi itatago ang kasaysayan ng iyong paggalaw\./);
  assert.match(STRINGS.fil.dlgHistoryLabel, /ang una at huling lokasyong ibinahagi mo lamang ang maaaring itago nang hanggang \{days\} araw para sa dokumentasyon ng pag-alalay\. Hindi itatago ang kasaysayan ng iyong paggalaw\./);
});
