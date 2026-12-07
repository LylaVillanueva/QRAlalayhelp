const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../utils/barangayContact.js'), 'utf8');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;

test('contact actions build native phone, SMS, and email destinations', async () => {
  const { buildBarangayContactUrl } = await import(moduleUrl);
  assert.equal(buildBarangayContactUrl('phone', '+639284166000', 'call'), 'tel:+639284166000');
  assert.equal(buildBarangayContactUrl('phone', '+639284166000', 'sms'), 'sms:+639284166000');
  assert.equal(buildBarangayContactUrl('email', 'oskee75@gmail.com', 'email'), 'mailto:oskee75@gmail.com');
});

test('social actions use only secure recognized Facebook and Messenger hosts', async () => {
  const { buildBarangayContactUrl } = await import(moduleUrl);
  assert.equal(buildBarangayContactUrl('facebook', 'https://www.facebook.com/profile.php?id=100063981734646', 'open'), 'https://www.facebook.com/profile.php?id=100063981734646');
  assert.equal(buildBarangayContactUrl('facebook', 'https://www.facebook.com/barangay.page', 'open'), 'https://www.facebook.com/barangay.page');
  assert.equal(buildBarangayContactUrl('messenger', 'https://m.me/barangay.page', 'message'), 'https://m.me/barangay.page');
  assert.equal(buildBarangayContactUrl('facebook', 'javascript:alert(1)', 'open'), null);
  assert.equal(buildBarangayContactUrl('messenger', 'https://example.com/message', 'message'), null);
});

test('legacy phone rows remain compatible, 911 cannot be configured as a barangay contact, and Copy preserves the value', async () => {
  const { normalizeBarangayContact, buildBarangayContactUrl } = await import(moduleUrl);
  assert.deepEqual(normalizeBarangayContact({ phone: '+639284166000', label: 'Barangay 206' }), {
    phone: '+639284166000', label: 'Barangay 206', contactType: 'phone', value: '+639284166000',
  });
  assert.equal(normalizeBarangayContact({ contactType: 'phone', value: '911' }), null);
  assert.equal(buildBarangayContactUrl('email', 'oskee75@gmail.com', 'copy'), 'oskee75@gmail.com');
  assert.equal(buildBarangayContactUrl('phone', '+639284166000', 'email'), null);
});
