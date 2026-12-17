const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations } = require('./english.cjs');

const source = fs.readFileSync(path.join(__dirname, '../utils/pushRegistrationStatus.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('push registration failures map to bilingual, safe status copy in all role settings', async () => {
  const { pushRegistrationStatusKey } = await load();
  for (const status of ['registered', 'permission_denied', 'permission_unavailable', 'no_token', 'rpc_failed', 'channel_unavailable', 'disabled']) {
    const key = pushRegistrationStatusKey(status);
    assert.ok(translations.en[key] && translations.fil[key], `${status} has English and Filipino copy`);
  }
  assert.equal(pushRegistrationStatusKey('unexpected_provider_error'), 'pushStatusUnavailable');
  for (const role of ['official', 'responder', 'guardian']) {
    const screen = fs.readFileSync(path.join(__dirname, `../screens/${role}/SettingsScreen.js`), 'utf8');
    assert.match(screen, /pushRegistrationStatusKey\(pushRegistrationStatus\)/);
  }
});
