const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, file), 'utf8'));

test('guardian contact information is restricted to confirmed scoped data and preserves a separate 911 action', () => {
  const screen = read('../screens/guardian/EmergencyHelpScreen.js');
  const actions = read('../components/BarangayContactActions.js');
  assert.match(screen, /contact\.isActive && contact\.verifiedAt/);
  assert.match(screen, /BarangayContactActions contacts=\{verifiedContacts\}/);
  assert.match(screen, /confirmCall\('911'\)/);
  assert.match(actions, /Linking\.canOpenURL\(url\)/);
  assert.match(actions, /Linking\.openURL\(url\)/);
  assert.match(actions, /Clipboard\.setStringAsync/);
  for (const type of ['phone', 'email', 'facebook', 'messenger']) assert.match(actions, new RegExp(`${type}:`));
});

test('officials alone manage and confirm centrally stored contact methods', () => {
  const officialRegistry = read('../navigation/screenRegistry.js').split('guardian:')[0];
  const settings = read('../screens/official/SettingsScreen.js');
  const migration = fs.readFileSync(path.join(__dirname, '../../QRAlalay-Backend/supabase/migrations/20261207110000_barangay_contact_information.sql'), 'utf8');
  assert.match(officialRegistry, /SettingsScreen: AdminSettingsScreen/);
  assert.match(settings, /Contact Information/);
  assert.match(settings, /saveBarangayContactMethod/);
  assert.match(settings, /verifyBarangayContact/);
  assert.match(settings, /\['phone', 'email', 'facebook', 'messenger'\]/);
  assert.match(migration, /v_actor\.role <> 'official'/);
  assert.match(migration, /c\.barangay_id = v_actor\.barangay_id/);
  assert.match(migration, /barangay_contact\.created/);
  assert.match(migration, /list_public_study_area_contact_methods/);
  assert.match(migration, /c\.is_active and c\.verified_by is not null and c\.verified_at is not null/);
});

test('public QR assistance displays all backend-approved contact methods and keeps 911 separate', () => {
  const screen = read('../screens/shared/BystanderPublicWebScreen.js');
  const migration = fs.readFileSync(path.join(__dirname, '../../QRAlalay-Backend/supabase/migrations/20261207110000_barangay_contact_information.sql'), 'utf8');
  assert.match(screen, /BarangayContactActions contacts=\{resident\.contacts \|\| \[\]\}/);
  assert.match(screen, /call\('911'\)/);
  assert.match(migration, /'contactType',bc\.contact_type,'value',bc\.contact_value/);
  assert.match(migration, /bc\.is_active and bc\.verified_by is not null and bc\.verified_at is not null/);
});

test('offline public help shows only saved active verified contact methods', () => {
  const screen = read('../screens/shared/PublicEmergencyHelpScreen.js');
  const cache = fs.readFileSync(path.join(__dirname, '../services/barangayContactCache.js'), 'utf8');
  assert.match(screen, /readLastVerifiedContacts/);
  assert.match(screen, /BarangayContactActions contacts=\{saved\.contacts\}/);
  assert.match(screen, /askToCall\('911'/);
  assert.match(cache, /contact\?\.value \|\| contact\?\.phone/);
  assert.match(cache, /contact\.isActive && contact\.verifiedAt/);
});

test('contact actions and translations are available in English and Filipino', () => {
  const { translations } = require('./english.cjs');
  const required = ['contactInformation', 'contactPhone', 'contactEmail', 'contactFacebook', 'contactMessenger', 'zone', 'district',
    'call', 'sendText', 'sendEmail', 'openFacebook', 'sendMessage', 'copy', 'noVerifiedContactMethods'];
  for (const key of required) {
    assert.ok(translations.en[key], `English translation exists for ${key}`);
    assert.ok(translations.fil[key], `Filipino translation exists for ${key}`);
  }
});
