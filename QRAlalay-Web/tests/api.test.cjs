const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const source = fs.readFileSync(path.join(__dirname, '../src/services/api.js'), 'utf8');
let instance = 0;

async function requestStorageKey(token) {
  const digest = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return `qralalay.public-request.${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

async function withApi(responses, run, { initialStorage = new Map(), configured = true, storageWritable = true } = {}) {
  const envName = `__qralalayWebEnv${instance++}`;
  const previous = {
    env: globalThis[envName],
    fetch: globalThis.fetch,
    sessionStorage: globalThis.sessionStorage,
    localStorage: globalThis.localStorage,
    crypto: globalThis.crypto,
  };
  const calls = [];
  const storage = new Map(initialStorage);
  globalThis[envName] = configured
    ? { VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'placeholder-public-key' }
    : {};
  globalThis.crypto = webcrypto;
  const storageAdapter = {
    get length() { return storage.size; },
    getItem(key) { return storage.get(key) ?? null; },
    setItem(key, value) { if (!storageWritable) throw new Error('storage blocked'); storage.set(key, value); },
    removeItem(key) { storage.delete(key); },
    key(index) { return [...storage.keys()][index] ?? null; },
  };
  globalThis.sessionStorage = storageAdapter;
  globalThis.localStorage = storageAdapter;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    const next = responses.shift();
    if (!next) throw new Error('Unexpected website API request');
    return {
      ok: next.ok ?? true,
      status: next.status ?? 200,
      async json() { return next.body ?? { data: next.data }; },
    };
  };

  try {
    const transformed = source.replaceAll('import.meta.env', `globalThis.${envName}`);
    const moduleUrl = `data:text/javascript;base64,${Buffer.from(transformed).toString('base64')}`;
    const { api } = await import(moduleUrl);
    return await run(api, calls, storage);
  } finally {
    globalThis[envName] = previous.env;
    globalThis.fetch = previous.fetch;
    globalThis.sessionStorage = previous.sessionStorage;
    globalThis.localStorage = previous.localStorage;
    globalThis.crypto = previous.crypto;
  }
}

function response(data) { return { data }; }
function responseBody(body) { return { body }; }
function requestNotFound() { return { ok: false, status: 404, body: { error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } } }; }

test('public QR lookup calls the public Edge Function with the publishable key', async () => {
  await withApi([response({ active: true, barangayName: 'Synthetic Barangay' })], async (api, calls) => {
    assert.deepEqual(await api.getPublicQrView('opaque-qr-token'), { active: true, barangayName: 'Synthetic Barangay' });
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/public-qr-view');
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].options.body), { token: 'opaque-qr-token' });
    assert.equal(calls[0].options.headers.apikey, 'placeholder-public-key');
    assert.equal(calls[0].options.headers.Authorization, 'Bearer placeholder-public-key');
  });
});

test('public home retrieves only active verified typed contact methods without a QR token', async () => {
  await withApi([responseBody([{ contact_id: 'contact-1', barangay_name: 'Barangay 206', label: 'Barangay 206',
    contact_type: 'phone', contact_value: '+639284166000', phone: '+639284166000', availability: null, is_primary: false,
    verified_at: '2026-12-07T00:00:00Z', zone_number: 19, district_number: 2, locality: 'Tondo, Manila, Philippines' }, { contact_id: 'contact-2', barangay_name: 'Barangay 206', label: 'Barangay 206',
    contact_type: 'email', contact_value: 'oskee75@gmail.com', phone: null, availability: null, is_primary: false,
    verified_at: '2026-12-07T00:00:00Z', zone_number: 19, district_number: 2, locality: 'Tondo, Manila, Philippines' }])], async (api, calls) => {
    assert.deepEqual(await api.getPublicBarangayContacts(), [{ id: 'contact-1', barangayName: 'Barangay 206', label: 'Barangay 206',
      contactType: 'phone', value: '+639284166000', phone: '+639284166000', availability: '', verifiedAt: '2026-12-07T00:00:00Z',
      zoneNumber: 19, districtNumber: 2, locality: 'Tondo, Manila, Philippines' },
    { id: 'contact-2', barangayName: 'Barangay 206', label: 'Barangay 206', contactType: 'email', value: 'oskee75@gmail.com',
      phone: null, availability: '', verifiedAt: '2026-12-07T00:00:00Z',
      zoneNumber: 19, districtNumber: 2, locality: 'Tondo, Manila, Philippines' }]);
    assert.equal(calls[0].url, 'https://example.supabase.co/rest/v1/rpc/list_public_study_area_contact_methods');
    assert.equal(calls[0].options.method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].options.body), {});
    assert.equal(calls[0].options.headers.apikey, 'placeholder-public-key');
  });
});

test('browser storage failure stops before sending so an uncertain retry cannot duplicate a request', async () => {
  await withApi([], async (api, calls) => {
    await assert.rejects(api.recordScanEvent('qr-token'), /no request was sent/i);
    assert.equal(calls.length, 0);
  }, { storageWritable: false });
});

test('public request retry reuses all capability keys and maps the Edge response', async () => {
  const key = await requestStorageKey('qr-token');
  await withApi([
    requestNotFound(),
    response({ status: 'new', joinedExisting: false, requestToken: 'request-proof', cancellableUntil: '2030-01-01T00:00:00Z', locationToken: 'location-proof', initialLocationSubmitted: true, initialLocationRetained: true }),
    response({ status: 'new', createdAt: '2026-12-02T02:00:00Z', cancellableUntil: '2030-01-01T00:00:00Z', cancelled: false }),
  ], async (api, calls, storage) => {
    const input = { bystanderNotes: 'Synthetic request', latitude: 14.5, longitude: 121.0, accuracyMeters: 6, locationDescription: 'Gate' };
    const first = await api.recordScanEvent('qr-token', input);
    const second = await api.recordScanEvent('qr-token', input);
    assert.deepEqual(first, {
      status: 'new', joined: false, cancelToken: 'request-proof',
      cancellableUntil: '2030-01-01T00:00:00Z', locationShareToken: 'location-proof',
      initialLocationSubmitted: true, initialLocationRetained: true,
    });
    assert.equal(second.recovered, true);
    assert.equal(second.cancelToken, first.cancelToken);
    const firstBody = JSON.parse(calls[1].options.body);
    assert.equal(firstBody.token, 'qr-token');
    assert.equal(firstBody.publicNote, input.bystanderNotes);
    assert.equal(firstBody.locationDescription, 'Gate');
    assert.ok(firstBody.idempotencyKey && firstBody.requestToken && firstBody.locationToken);
    assert.equal(storage.size, 1);
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/public-assistance-status');
    assert.equal(calls[1].url, 'https://example.supabase.co/functions/v1/submit-assistance-request');
    assert.equal(calls[2].url, 'https://example.supabase.co/functions/v1/public-assistance-status');
    assert.equal(calls.filter((call) => call.url.endsWith('/submit-assistance-request')).length, 1);
  }, { initialStorage: new Map([[key, JSON.stringify({
    idempotencyKey: 'stable-idempotency', requestToken: 'request-proof', locationToken: 'location-proof',
  })]]) });
});

test('a valid saved request status is recovered without creating another submission', async () => {
  const key = await requestStorageKey('qr-token');
  const initialStorage = new Map([[key, JSON.stringify({
    idempotencyKey: 'stable-idempotency', requestToken: 'request-proof', locationToken: 'location-proof',
  })]]);
  await withApi([response({ status: 'in_progress', cancellableUntil: null, cancelled: false })], async (api, calls) => {
    const result = await api.recordScanEvent('qr-token', { bystanderNotes: 'retry should not be sent' });
    assert.equal(result.recovered, true);
    assert.equal(result.cancelToken, 'request-proof');
    assert.equal(result.status, 'in_progress');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/public-assistance-status');
  }, { initialStorage });
});

test('request preflight failure fails closed instead of risking a duplicate request', async () => {
  await withApi([{ ok: false, status: 503, body: { error: { code: 'INTERNAL_ERROR', message: 'Unavailable.' } } }], async (api, calls) => {
    await assert.rejects(api.recordScanEvent('qr-token'), /Unavailable/);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /public-assistance-status$/);
  });
});

test('a separate browser session gets independent request capabilities for the same QR', async () => {
  const bodies = [];
  for (let index = 0; index < 2; index += 1) {
    await withApi([
      requestNotFound(),
      response({ status: 'new', joinedExisting: false, requestToken: `request-${index}`, locationToken: `location-${index}` }),
    ], async (api, calls) => {
      await api.recordScanEvent('shared-qr-token');
      bodies.push(JSON.parse(calls.find((call) => call.url.endsWith('/submit-assistance-request')).options.body));
    });
  }
  assert.notEqual(bodies[0].idempotencyKey, bodies[1].idempotencyKey);
  assert.notEqual(bodies[0].requestToken, bodies[1].requestToken);
  assert.equal(bodies[0].token, bodies[1].token);
});

test('successful cancellation clears only that request capability when no history consent applies', async () => {
  const qrOneKey = await requestStorageKey('qr-one');
  const qrTwoKey = await requestStorageKey('qr-two');
  const initialStorage = new Map([
    [qrOneKey, JSON.stringify({ requestToken: 'request-one', idempotencyKey: 'i1', locationToken: 'l1' })],
    [qrTwoKey, JSON.stringify({ requestToken: 'request-two', idempotencyKey: 'i2', locationToken: 'l2' })],
  ]);
  await withApi([response({ cancelled: true })], async (api, calls, storage) => {
    assert.deepEqual(await api.cancelScan('request-one'), { cancelled: true });
    assert.equal(storage.has(qrOneKey), false);
    assert.deepEqual(JSON.parse(storage.get(qrTwoKey)),
      { requestToken: 'request-two', idempotencyKey: 'i2', locationToken: 'l2' });
    assert.deepEqual(JSON.parse(calls[0].options.body), { requestToken: 'request-one' });
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/cancel-assistance-request');
  }, { initialStorage });
});

test('successful cancellation preserves a request capability needed to withdraw retained history', async () => {
  const key = await requestStorageKey('qr-history');
  const initialStorage = new Map([[key, JSON.stringify({
    requestToken: 'history-request', idempotencyKey: 'history-session', locationToken: 'history-location',
    historyPolicyVersion: 'synthetic-policy-v1', historyRetentionDays: 7,
  })]]);
  await withApi([response({ cancelled: true })], async (api, calls, storage) => {
    assert.deepEqual(await api.cancelScan('history-request', { historyPolicyVersion: 'synthetic-policy-v1' }), { cancelled: true });
    assert.equal(storage.has(key), true);
    assert.equal(JSON.parse(storage.get(key)).locationToken, 'history-location');
    assert.equal(calls.length, 1);
  }, { initialStorage });
});

test('legacy terminal receipts remain until the backend confirms terminal status, then are cleared', async () => {
  const key = await requestStorageKey('qr-token');
  const initialStorage = new Map([[key, JSON.stringify({ requestToken: 'old-terminal-request', terminalAt: Date.now() - 8 * 24 * 60 * 60 * 1000 })]]);
  await withApi([response({ status: 'closed', cancelled: false })], async (api, calls, storage) => {
    assert.deepEqual(await api.getSavedPublicRequest('qr-token'), {
      requestToken: 'old-terminal-request', locationToken: null, retentionConsented: false, liveStarted: false,
    });
    const status = await api.getRequestStatus('old-terminal-request');
    assert.equal(status.status, 'closed');
    await api.clearPublicRequest('qr-token', 'old-terminal-request');
    assert.equal(storage.has(key), false);
    assert.equal(calls.length, 1);
  }, { initialStorage });
});

test('an invalid status response never unlocks a second request submission', async () => {
  const key = await requestStorageKey('qr-token');
  const initialStorage = new Map([[key, JSON.stringify({
    idempotencyKey: 'stable-idempotency', requestToken: 'request-proof', locationToken: 'location-proof',
  })]]);
  await withApi([response({ status: 'unknown', cancelled: false })], async (api, calls) => {
    await assert.rejects(api.recordScanEvent('qr-token'), /invalid request status/i);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /public-assistance-status$/);
  }, { initialStorage });
});

test('a rejected cancellation preserves the browser capability and server error code', async () => {
  const qrOneKey = await requestStorageKey('qr-one');
  const initialStorage = new Map([
    [qrOneKey, JSON.stringify({ requestToken: 'request-one', idempotencyKey: 'i1', locationToken: 'l1' })],
  ]);
  await withApi([{ ok: false, status: 409, body: { error: { message: 'Assistance has progressed.', code: 'CANCELLATION_NOT_ALLOWED_PROGRESS' } } }], async (api, calls, storage) => {
    await assert.rejects(api.cancelScan('request-one'), (error) => {
      assert.equal(error.status, 409);
      assert.equal(error.code, 'CANCELLATION_NOT_ALLOWED_PROGRESS');
      return true;
    });
    assert.equal(storage.has(qrOneKey), true);
    assert.equal(JSON.parse(calls[0].options.body).requestToken, 'request-one');
  }, { initialStorage });
});

test('location sharing records explicit last-known consent and supports capability-based withdrawal', async () => {
  const qrTokenKey = await requestStorageKey('qr-token');
  const initialStorage = new Map([
    [qrTokenKey, JSON.stringify({
      idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
    })],
  ]);
  await withApi([
    response({ ok: true, sharing: true }),
    response({ ok: true, sharing: false }),
    response({ ok: true, sharing: false }),
  ], async (api, calls, storage) => {
    assert.deepEqual(await api.startLocationShare('location-proof', { retainLastKnown: true }), { ok: true, sharing: true });
    assert.equal(JSON.parse(storage.get(qrTokenKey)).retainLastKnown, true);
    assert.equal(JSON.parse(storage.get(qrTokenKey)).liveStarted, true);
    assert.deepEqual(await api.stopLocationShare('location-proof'), { ok: true, sharing: false });
    assert.deepEqual(await api.withdrawLocationRetention('location-proof'), { ok: true, sharing: false });
    assert.deepEqual(calls.map(({ url, options }) => [url, JSON.parse(options.body)]), [
      ['https://example.supabase.co/functions/v1/location-share', { action: 'start', locationToken: 'location-proof', explicitConsent: true, retainLastKnown: true, consentPolicyVersion: 'location-consent-2026-12-v3' }],
      ['https://example.supabase.co/functions/v1/location-share', { action: 'stop', locationToken: 'location-proof' }],
      ['https://example.supabase.co/functions/v1/location-share', { action: 'withdraw', locationToken: 'location-proof' }],
    ]);
  }, { initialStorage });
});

test('historical retention requires a verified policy and stores only the consent version locally', async () => {
  const key = await requestStorageKey('qr-token');
  const initialStorage = new Map([[key, JSON.stringify({
    idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
  })]]);
  await withApi([
    response({ policy: { enabled: true, policyVersion: 'fictional-v1', retentionDays: 30 } }),
    response({ ok: true, consented: true }),
  ], async (api, calls, storage) => {
    const policy = await api.getLocationRetentionPolicy();
    assert.deepEqual(policy, { enabled: true, policyVersion: 'fictional-v1', retentionDays: 30 });
    assert.deepEqual(await api.consentLocationHistory('location-proof', policy.policyVersion, policy.retentionDays), {
      ok: true, consented: true,
    });
    assert.deepEqual(JSON.parse(storage.get(key)), {
      idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
      historyPolicyVersion: 'fictional-v1', historyRetentionDays: 30,
    });
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map(({ options }) => JSON.parse(options.body)), [
      { action: 'policy' },
      { action: 'history_consent', locationToken: 'location-proof', policyVersion: 'fictional-v1' },
    ]);
  }, { initialStorage });
});

test('history-consent withdrawal uses the location capability and clears only its local consent marker', async () => {
  const key = await requestStorageKey('qr-token');
  const initialStorage = new Map([[key, JSON.stringify({
    idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
    historyPolicyVersion: 'fictional-v1', historyRetentionDays: 30,
  })]]);
  await withApi([response({ withdrawn: true })], async (api, calls, storage) => {
    assert.deepEqual(await api.withdrawLocationHistoryConsent('location-proof'), { withdrawn: true });
    assert.deepEqual(JSON.parse(storage.get(key)), {
      idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
      historyPolicyVersion: null, historyRetentionDays: null,
    });
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/location-share');
    assert.deepEqual(JSON.parse(calls[0].options.body), { action: 'history_withdraw', locationToken: 'location-proof' });
  }, { initialStorage });
});

test('request status uses only the browser-held request token', async () => {
  await withApi([response({ status: 'in_progress', createdAt: '2026-11-26T01:00:00Z', cancellableUntil: '2026-11-26T01:02:00Z', cancelled: false, initialLocationSubmitted: true, initialLocationRetained: false })], async (api, calls) => {
    const status = await api.getRequestStatus('request-proof');
    assert.equal(status.status, 'in_progress');
    assert.equal(status.initialLocationSubmitted, true);
    assert.equal(status.initialLocationRetained, false);
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/public-assistance-status');
    assert.deepEqual(JSON.parse(calls[0].options.body), { requestToken: 'request-proof' });
  });
});

test('request status accepts older servers without location booleans and rejects malformed new values', async () => {
  await withApi([response({ status: 'new', cancelled: false }), response({ status: 'new', cancelled: false, initialLocationSubmitted: 'yes' })], async (api) => {
    assert.equal((await api.getRequestStatus('request-proof')).status, 'new');
    await assert.rejects(api.getRequestStatus('request-proof'), /invalid request status/i);
  });
});

test('a page reload restores the saved request capability and checks status without resubmitting', async () => {
  const qrTokenKey = await requestStorageKey('qr-token');
  const savedStorage = new Map([
    [qrTokenKey, JSON.stringify({
      idempotencyKey: 'idempotency-proof', requestToken: 'request-proof', locationToken: 'location-proof',
    })],
  ]);
  await withApi([
    response({ status: 'in_progress', createdAt: '2026-11-26T01:00:00Z', cancellableUntil: '2026-11-26T01:02:00Z', cancelled: false }),
  ], async (api, calls, storage) => {
    const saved = await api.getSavedPublicRequest('qr-token');
    assert.deepEqual(saved, {
      requestToken: 'request-proof', locationToken: 'location-proof', retentionConsented: false, liveStarted: false,
    });
    const status = await api.getRequestStatus(saved.requestToken);
    assert.equal(status.status, 'in_progress');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://example.supabase.co/functions/v1/public-assistance-status');
    assert.deepEqual(JSON.parse(calls[0].options.body), { requestToken: 'request-proof' });
    assert.equal(storage.size, 1);
  }, { initialStorage: savedStorage });
});

test('location updates use the private session token and renewal rotates it after fresh consent', async () => {
  const qrTokenKey = await requestStorageKey('qr-token');
  await withApi([
    requestNotFound(),
    response({ status: 'new', joinedExisting: false, requestToken: 'request-proof', cancellableUntil: null, locationToken: 'location-proof' }),
    response({ ok: true, sharing: true }),
    response({ ok: true, sharing: true, accepted: true, duplicate: false, updateId: '8f0c1e1a-2b3c-4d5e-8f60-123456789abc', sequence: 1, serverReceivedAt: '2026-12-05T02:45:01Z', retryAfterSeconds: null }),
    response({ ok: true, sharing: true }),
    response({ ok: true, sharing: true }),
    response({ ok: true, sharing: true, locationToken: 'rotated-location-proof' }),
  ], async (api, calls, storage) => {
    const request = await api.recordScanEvent('qr-token', {});
    await api.startLocationShare(request.locationShareToken);
    const update = await api.updateLocationShare(request.locationShareToken, {
      updateId: '8f0c1e1a-2b3c-4d5e-8f60-123456789abc', latitude: 14.6, longitude: 120.97, accuracy: 15, capturedAt: '2026-12-05T02:45:00.000Z',
    });
    assert.equal(update.accepted, true);
    assert.equal(update.sequence, 1);
    await api.checkLocationShare(request.locationShareToken);
    await api.stopLocationShare(request.locationShareToken);
    const requestToken = JSON.parse(calls[0].options.body).requestToken;
    const renewed = await api.renewLocationShare('qr-token', requestToken);
    assert.equal(renewed.sharing, true);
    assert.ok(renewed.locationToken);
    assert.notEqual(renewed.locationToken, 'location-proof');
    const updateCall = calls.find(({ options }) => JSON.parse(options.body).action === 'update');
    assert.deepEqual(JSON.parse(updateCall.options.body), {
      action: 'update', locationToken: 'location-proof', updateId: '8f0c1e1a-2b3c-4d5e-8f60-123456789abc',
      latitude: 14.6, longitude: 120.97, accuracyMeters: 15, deviceCapturedAt: '2026-12-05T02:45:00.000Z',
    });
    const startCall = calls.find(({ options }) => JSON.parse(options.body).action === 'start');
    assert.deepEqual(JSON.parse(startCall.options.body), { action: 'start', locationToken: 'location-proof', explicitConsent: true, retainLastKnown: false, consentPolicyVersion: 'location-consent-2026-12-v3' });
    assert.equal(calls.filter(({ options }) => JSON.parse(options.body).action === 'start').length, 1, 'submission itself never starts sharing');
    const renewalCall = calls.find(({ options }) => JSON.parse(options.body).action === 'renew');
    assert.deepEqual(JSON.parse(renewalCall.options.body), { action: 'renew', requestToken, locationToken: renewed.locationToken, explicitConsent: true });
    assert.equal(JSON.parse(storage.get(qrTokenKey)).locationToken, renewed.locationToken);
  }, { initialStorage: new Map([[qrTokenKey, JSON.stringify({ requestToken: 'request-proof', idempotencyKey: 'idempotency-proof', locationToken: 'location-proof' })]]) });
});

test('public API preserves Edge Function error code and HTTP status', async () => {
  await withApi([{ ok: false, status: 429, body: { error: { message: 'rate limited', code: 'PUBLIC_RATE_LIMIT' } } }], async (api) => {
    await assert.rejects(api.getPublicQrView('qr-token'), (error) => {
      assert.equal(error.message, 'rate limited');
      assert.equal(error.code, 'PUBLIC_RATE_LIMIT');
      assert.equal(error.status, 429);
      return true;
    });
  });
});

test('the request sends the one-time fix with its device capture time and never calls location-share', async () => {
  await withApi([
    requestNotFound(),
    response({ status: 'new', joinedExisting: false, requestToken: 'request-proof', cancellableUntil: '2026-12-05T02:43:00Z', locationToken: 'location-proof' }),
  ], async (api, calls) => {
    await api.recordScanEvent('qr-token-2', { latitude: 14.6, longitude: 120.97, accuracyMeters: 12, deviceCapturedAt: '2026-12-05T02:41:00.000Z', locationDescription: 'Rizal St.' });
    const submit = JSON.parse(calls[1].options.body);
    assert.equal(calls[1].url, 'https://example.supabase.co/functions/v1/submit-assistance-request');
    assert.equal(submit.deviceCapturedAt, '2026-12-05T02:41:00.000Z');
    assert.equal(submit.accuracyMeters, 12);
    assert.ok(!calls.some(({ url }) => url.endsWith('/location-share')));
  });
});

test('a throttled update is passed through unchanged so the client can keep sharing and retry later', async () => {
  await withApi([
    response({ ok: true, sharing: true, accepted: false, duplicate: false, updateId: '8f0c1e1a-2b3c-4d5e-8f60-123456789abc', sequence: null, serverReceivedAt: null, retryAfterSeconds: 9 }),
  ], async (api) => {
    const result = await api.updateLocationShare('location-proof', { updateId: '8f0c1e1a-2b3c-4d5e-8f60-123456789abc', latitude: 14.6, longitude: 120.97, accuracy: null });
    assert.deepEqual([result.accepted, result.sharing, result.retryAfterSeconds], [false, true, 9]);
  });
});
