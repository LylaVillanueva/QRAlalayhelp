const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('confirmation page accepts only supported email link types and token hashes', async () => {
  const { parseAuthConfirmationSearch } = await import('../src/services/authConfirmation.js');
  assert.deepEqual(parseAuthConfirmationSearch('?token_hash=0123456789abcdef0123456789abcdef&type=invite'), {
    valid: true, tokenHash: '0123456789abcdef0123456789abcdef', type: 'invite',
  });
  assert.equal(parseAuthConfirmationSearch('?token_hash=0123456789abcdef0123456789abcdef&type=recovery').valid, false);
  assert.equal(parseAuthConfirmationSearch('?type=invite').valid, false);
  assert.equal(parseAuthConfirmationSearch('?token_hash=short&type=invite').valid, false);
});

test('email confirmation is consumed only by an explicit POST and does not persist a session', async () => {
  const { verifyAuthConfirmation } = await import('../src/services/authConfirmation.js');
  const calls = [];
  const result = await verifyAuthConfirmation({
    supabaseUrl: 'https://jmzpqfgbjigbxkuofaae.supabase.co/', anonKey: 'publishable-test-key',
    tokenHash: '0123456789abcdef0123456789abcdef', type: 'invite',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (calls.length === 1) return new Response(JSON.stringify({ user: { email_confirmed_at: '2026-12-08T00:00:00Z' }, access_token: 'ephemeral-test-token' }), { status: 200 });
      return new Response('true', { status: 200 });
    },
  });
  assert.deepEqual(result, { ok: true, activation: 'activated' });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://jmzpqfgbjigbxkuofaae.supabase.co/auth/v1/verify');
  assert.equal(calls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body), { token_hash: '0123456789abcdef0123456789abcdef', type: 'invite' });
  assert.equal(calls[0].init.credentials, undefined);
  assert.equal(calls[1].url, 'https://jmzpqfgbjigbxkuofaae.supabase.co/rest/v1/rpc/activate_current_pre_authorized_profile');
  assert.equal(calls[1].init.headers.authorization, 'Bearer ephemeral-test-token');
  assert.equal(JSON.stringify(result).includes('ephemeral-test-token'), false);
});

test('confirmed historical or suspended invitations are not reported as automatically activated', async () => {
  const { verifyAuthConfirmation } = await import('../src/services/authConfirmation.js');
  const calls = [];
  const result = await verifyAuthConfirmation({
    supabaseUrl: 'https://supabase.test', anonKey: 'public-key',
    tokenHash: '0123456789abcdef0123456789abcdef', type: 'invite',
    fetchImpl: async (url) => {
      calls.push(url);
      return calls.length === 1
        ? new Response(JSON.stringify({ user: { email_confirmed_at: '2026-12-08T00:00:00Z' }, access_token: 'ephemeral' }), { status: 200 })
        : new Response('false', { status: 200 });
    },
  });
  assert.deepEqual(result, { ok: true, activation: 'not_eligible' });
  assert.equal(calls.length, 2);
});

test('confirmation failures stay generic and unsupported types are not sent', async () => {
  const { verifyAuthConfirmation } = await import('../src/services/authConfirmation.js');
  let calls = 0;
  const failed = await verifyAuthConfirmation({
    supabaseUrl: 'https://supabase.test', anonKey: 'public-key', tokenHash: '0123456789abcdef0123456789abcdef', type: 'signup',
    fetchImpl: async () => { calls += 1; return new Response(JSON.stringify({ error: 'provider detail' }), { status: 400 }); },
  });
  assert.deepEqual(failed, { ok: false, reason: 'invalid' });
  const rejected = await verifyAuthConfirmation({
    supabaseUrl: 'https://supabase.test', anonKey: 'public-key', tokenHash: '0123456789abcdef0123456789abcdef', type: 'recovery',
    fetchImpl: async () => { calls += 1; return new Response('{}'); },
  });
  assert.deepEqual(rejected, { ok: false, reason: 'invalid' });
  assert.equal(calls, 1);
});

test('confirmation page download link matches the invitation and resend APK metadata', async () => {
  const { ANDROID_APK_DOWNLOAD_URL } = await import('../src/services/appDownload.js');
  const backend = fs.readFileSync(path.resolve(__dirname, '../../QRAlalay-Backend/supabase/functions/_shared/invitation-email.ts'), 'utf8');
  const page = fs.readFileSync(path.resolve(__dirname, '../src/pages/AuthConfirmPage.jsx'), 'utf8');
  const match = backend.match(/QRALALAY_ANDROID_APK_DOWNLOAD_URL\s*=\s*"([^"]+)"/);
  assert.ok(match, 'backend invitation metadata exports a public APK URL');
  assert.equal(ANDROID_APK_DOWNLOAD_URL, match[1]);
  assert.ok(page.includes("t('authConfirmDownloadApp')"), 'confirmed users are offered the current APK download');
});
