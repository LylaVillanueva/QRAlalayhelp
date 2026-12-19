const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translate } = require('./english.cjs');
const source = fs.readFileSync(path.join(__dirname, '../utils/networkErrors.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const t = (key, params) => translate('en', key, params);

test('Java transport, fetch, endpoint, IP, and timeout errors become friendly localized copy', async () => {
  const { safeAuthErrorMessage } = await load();
  for (const message of [
    'java.net.ConnectException: Failed to connect to host:443',
    'fetch failed',
    'Failed to fetch https://jmzpqfgbjigbxkuofaae.supabase.co:443',
    'SocketTimeoutException 104.18.38.10:443',
    'TimeoutError',
  ]) {
    const visible = safeAuthErrorMessage(new Error(message), t);
    assert.equal(visible, 'Could not reach QRAlalay. Check your internet connection and try again.');
    assert.doesNotMatch(visible, /supabase|ConnectException|TimeoutError|\d{1,3}(?:\.\d{1,3}){3}/i);
  }
});

test('OTP rate limits show a safe retry delay instead of provider text', async () => {
  const { safeAuthErrorMessage } = await load();
  assert.equal(safeAuthErrorMessage({ status: 429, message: 'For security purposes, request after 45 seconds' }, t),
    'Too many codes were requested. Please wait 45 seconds, then try again.');
});
