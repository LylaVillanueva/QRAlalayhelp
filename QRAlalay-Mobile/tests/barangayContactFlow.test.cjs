const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, file), 'utf8'));

test('Call Barangay uses only active verified scoped contact data and offers 911 when none exists', () => {
  const screen = read('../screens/guardian/EmergencyHelpScreen.js');
  assert.match(screen, /contact\.isActive && contact\.verifiedAt/);
  assert.match(screen, /Linking\.canOpenURL\(url\)/);
  assert.match(screen, /Linking\.openURL\(url\)/);
  assert.match(screen, /Call 911/);
  assert.match(screen, /No Verified Barangay Number/);
  assert.match(screen, /add and confirm a number in Barangay Contact Numbers in Settings/);
});

test('barangay contact configuration is present only in the official screens', () => {
  const officialRegistry = read('../navigation/screenRegistry.js').split('guardian:')[0];
  const settings = read('../screens/official/SettingsScreen.js');
  const migration = read('../../QRAlalay-Backend/supabase/migrations/20261125138000_barangay_contacts.sql');
  assert.match(officialRegistry, /SettingsScreen: AdminSettingsScreen/);
  assert.match(settings, /Barangay Contact Numbers/);
  assert.match(settings, /verifyBarangayContact/);
  assert.match(migration, /public\.list_my_barangay_contacts/);
  assert.match(migration, /v_actor\.barangay_id/);
  assert.match(migration, /barangay_contact\.verification_changed/);
});

test('public QR help only displays backend-provided confirmed contacts and keeps emergency calling separate', () => {
  const screen = read('../screens/shared/BystanderPublicWebScreen.js');
  const publicView = read('../../QRAlalay-Backend/supabase/migrations/20261125130000_public_assistance_gateway.sql');
  assert.match(screen, /resident\.contacts \|\| \[\]/);
  assert.match(screen, /Call 911/);
  assert.match(publicView, /bc\.is_active and bc\.verified_by is not null and bc\.verified_at is not null/);
});

test('unauthenticated public emergency help opens only saved verified local numbers or the independent 911 dialer', () => {
  const screen = read('../screens/shared/PublicEmergencyHelpScreen.js');
  assert.match(screen, /readLastVerifiedContacts/);
  assert.match(screen, /Call barangay/i);
  assert.match(screen, /Call 911/);
  assert.match(screen, /Linking\.openURL\(url\)/);
  assert.match(screen, /last saved confirmed public number/);
  assert.match(screen, /No confirmed barangay number is saved/);
});
