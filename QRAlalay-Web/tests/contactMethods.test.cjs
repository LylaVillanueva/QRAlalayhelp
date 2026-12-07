const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('public contact UI supports verified phone, SMS, email, Facebook, Messenger and copy actions', () => {
  const actions = read('src/components/CallActions.jsx');
  const api = read('src/services/api.js');
  assert.match(api, /list_public_study_area_contact_methods/);
  assert.match(api, /contactType: row\.contact_type/);
  assert.match(api, /value: row\.contact_value/);
  for (const type of ['phone', 'email', 'facebook', 'messenger']) assert.match(actions, new RegExp(`'${type}'`));
  assert.match(actions, /sms:\$\{phone\}/);
  assert.match(actions, /mailto:\$\{value\}/);
  assert.match(actions, /navigator\.clipboard\?\.writeText/);
  assert.match(actions, /document\.execCommand\('copy'\)/);
  assert.match(actions, /target=\{action\.external \? '_blank' : undefined\}/);
  assert.match(actions, /barangayZoneNumber/);
  assert.match(actions, /barangayName/);
  assert.match(actions, /href="tel:911"/);
});

test('contact actions and public status strings are translated in English and Filipino', () => {
  const i18n = read('src/i18n.jsx');
  const required = ['contactInformation', 'contactType_phone', 'contactType_email', 'contactType_facebook', 'contactType_messenger', 'zone', 'district',
    'call', 'sendText', 'sendEmail', 'openFacebook', 'sendMessage', 'copy', 'copyUnavailable'];
  for (const key of required) {
    assert.match(i18n, new RegExp(`en:\\s*\\{[\\s\\S]*?${key}:`), `English string exists for ${key}`);
    assert.match(i18n, new RegExp(`fil:\\s*\\{[\\s\\S]*?${key}:`), `Filipino string exists for ${key}`);
  }
});
