const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../utils/authTimeoutFetch.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('OTP and verification transport is aborted at its configured timeout', async () => {
  const { createAuthTimeoutFetch } = await load();
  const fetchWithTimeout = createAuthTimeoutFetch((_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => {
      const error = new Error('aborted'); error.name = 'AbortError'; reject(error);
    }, { once: true });
  }), 20);
  await assert.rejects(fetchWithTimeout('https://example.supabase.co/auth/v1/otp', {}), { name: 'TimeoutError' });
});

test('unrelated Supabase routes are left under their existing timeout behavior', async () => {
  const { createAuthTimeoutFetch } = await load();
  let called = false;
  const expected = { ok: true };
  const fetchWithTimeout = createAuthTimeoutFetch(async () => { called = true; return expected; }, 10);
  assert.equal(await fetchWithTimeout('https://example.supabase.co/rest/v1/rpc/list_my_notifications', {}), expected);
  assert.equal(called, true);
});
