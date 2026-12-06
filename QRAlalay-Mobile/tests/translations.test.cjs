const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations, translate } = require('./english.cjs');

const root = path.join(__dirname, '..');
function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}
const files = ['screens', 'components', 'navigation', 'utils', 'hooks', 'contexts', 'constants']
  .filter((dir) => fs.existsSync(path.join(root, dir)))
  .flatMap((dir) => sourceFiles(path.join(root, dir)))
  .filter((file) => !file.endsWith('translations.js'));

test('English and Filipino define the same keys, and none is empty', () => {
  const en = Object.keys(translations.en).sort();
  const fil = Object.keys(translations.fil).sort();
  assert.deepEqual(en.filter((key) => !fil.includes(key)), [], 'keys missing from Filipino');
  assert.deepEqual(fil.filter((key) => !en.includes(key)), [], 'keys missing from English');
  for (const lang of ['en', 'fil']) {
    for (const [key, value] of Object.entries(translations[lang])) {
      assert.ok(typeof value === 'string' && value.trim(), `${lang}.${key} is empty`);
    }
  }
});

test('both languages use the same {placeholders} for each key', () => {
  const names = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
  for (const key of Object.keys(translations.en)) {
    assert.deepEqual(names(translations.fil[key] || ''), names(translations.en[key]), `placeholders differ for ${key}`);
  }
});

test("every t('key') used in the app is defined", () => {
  const missing = [];
  for (const file of files) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(/\bt\(\s*['"]([A-Za-z0-9_]+)['"]/g)) {
      if (!(match[1] in translations.en)) missing.push(`${path.relative(root, file)}: ${match[1]}`);
    }
    // Keys referenced through a lookup table: labelKey: 'x', or arrays of note keys.
    for (const match of source.matchAll(/\b(?:labelKey|titleKey|bodyKey):\s*'([A-Za-z0-9_]+)'/g)) {
      if (!(match[1] in translations.en)) missing.push(`${path.relative(root, file)}: ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('translate fills placeholders and falls back to English, then to the key', () => {
  assert.equal(translate('fil', 'greeting', { name: 'Ana' }), 'Magandang araw, Ana!');
  assert.equal(translate('xx', 'cancel'), translations.en.cancel);
  assert.equal(translate('fil', 'no-such-key'), 'no-such-key');
});

test('location consent is concise in both languages and external lookup is unchecked by default', () => {
  const screen = fs.readFileSync(path.join(root, 'screens/shared/BystanderPublicWebScreen.js'), 'utf8');
  assert.match(screen, /\[addressLookupChoice,\s*setAddressLookupChoice\]\s*=\s*useState\(false\)/);
  assert.match(screen, /function declineLocationConsent\(\)[\s\S]*?setAddressLookupChoice\(false\)/);
  assert.match(screen, /oneTimeLocationConsentShort/);
  assert.match(screen, /EXPO_PUBLIC_PHOTON_EXTERNAL_LOOKUP_ENABLED === 'true'/);
  assert.match(screen, /externalAddressLookupUnavailable/);
  assert.match(translations.en.oneTimeLocationConsentShort, /30 minutes/);
  assert.match(translations.fil.oneTimeLocationConsentShort, /30 minuto/);
  assert.ok(translations.en.oneTimeLocationConsentShort.length <= 200);
  assert.ok(translations.fil.oneTimeLocationConsentShort.length <= 200);
  assert.match(screen, /\[historyChoice,\s*setHistoryChoice\]\s*=\s*useState\(false\)/);
  assert.match(screen, /historyDetailsExpanded/);
  assert.match(screen, /historyRetentionDetails/);
  assert.match(translations.en.historyRetentionDetails, /assigned responder/);
  assert.match(translations.en.historyRetentionDetails, /withdraw this consent/);
  assert.match(translations.fil.historyRetentionDetails, /nakatalagang responder/);
  assert.match(translations.fil.historyRetentionDetails, /bawiin ang pahintulot/);
  assert.match(translations.en.locationPrivacyDetails, /not a confirmed resident location/);
  assert.match(translations.fil.locationPrivacyDetails, /hindi kumpirmadong lokasyon ng residente/);
  assert.match(translations.en.addressLookupPrivacyDetails, /Photon/);
  assert.match(translations.fil.addressLookupPrivacyDetails, /Photon/);
  assert.match(translations.en.locAddressAttribution, /OpenStreetMap contributors.*Geocoding by Photon/);
  assert.match(translations.fil.locAddressAttribution, /OpenStreetMap contributors.*Geocoding by Photon/);
});
