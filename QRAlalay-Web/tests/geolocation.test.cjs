const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../src/services/geolocation.js'), 'utf8');
let instance = 0;

async function withGeolocation(geolocation, run) {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: geolocation ? { geolocation } : {} });
  try {
    const url = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}#${instance++}`;
    return await run(await import(url));
  } finally {
    if (old) Object.defineProperty(globalThis, 'navigator', old);
    else delete globalThis.navigator;
  }
}

test('the initial fix uses the one-shot API and never creates a watcher', async () => {
  let watched = false;
  let options;
  await withGeolocation({
    getCurrentPosition(success, _fail, opts) {
      options = opts;
      setImmediate(() => success({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 12 }, timestamp: Date.parse('2026-12-05T02:41:00Z') }));
    },
    watchPosition() { watched = true; return 1; },
    clearWatch() {},
  }, async ({ getCurrentPosition }) => {
    const result = await getCurrentPosition({ timeoutMs: 100 });
    assert.deepEqual(result, {
      status: 'acquired',
      position: { latitude: 14.6, longitude: 120.97, accuracy: 12, capturedAt: '2026-12-05T02:41:00.000Z' },
      accuracyLimited: false,
    });
    assert.equal(watched, false);
    assert.deepEqual(options, { enableHighAccuracy: true, maximumAge: 0, timeout: 100 });
  });
});

test('permission denial is distinct from unavailable GPS and timeout', async () => {
  for (const [error, expected] of [[{ code: 1 }, 'denied'], [{ code: 2 }, 'unavailable'], [{ code: 3 }, 'timeout']]) {
    await withGeolocation({
      getCurrentPosition(_success, fail) { setImmediate(() => fail(error)); },
    }, async ({ getCurrentPosition }) => {
      assert.equal((await getCurrentPosition({ timeoutMs: 100 })).status, expected);
    });
  }
});

test('an unsupported browser reports location unavailable without throwing', async () => {
  await withGeolocation(null, async ({ getCurrentPosition }) => {
    assert.deepEqual(await getCurrentPosition(), { status: 'unsupported', position: null });
  });
});

test('a browser that never answers the permission prompt times out', async () => {
  await withGeolocation({ getCurrentPosition() {} }, async ({ getCurrentPosition }) => {
    const started = Date.now();
    const result = await getCurrentPosition({ timeoutMs: 1 });
    assert.equal(result.status, 'timeout');
    assert.ok(Date.now() - started < 8000);
  });
});

test('a low-accuracy fix is still returned, marked as limited', async () => {
  await withGeolocation({
    getCurrentPosition(success) { setImmediate(() => success({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 90 } })); },
  }, async ({ getCurrentPosition }) => {
    const result = await getCurrentPosition({ timeoutMs: 5 });
    assert.equal(result.status, 'acquired');
    assert.equal(result.accuracyLimited, true);
    assert.equal(result.position.accuracy, 90);
  });
});

test('live location watcher exposes cleanup and preserves accuracy and capture time', async () => {
  let onPosition;
  let cleared;
  await withGeolocation({
    watchPosition(success) { onPosition = success; return 10; },
    clearWatch(id) { cleared = id; },
  }, async ({ watchCurrentPosition }) => {
    let position;
    const stop = watchCurrentPosition((value) => { position = value; });
    onPosition({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 8 }, timestamp: Date.parse('2026-12-05T02:45:00Z') });
    assert.deepEqual(position, { latitude: 14.6, longitude: 120.97, accuracy: 8, capturedAt: '2026-12-05T02:45:00.000Z' });
    stop();
    assert.equal(cleared, 10);
  });
});
