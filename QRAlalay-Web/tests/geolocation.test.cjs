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

test('GPS acquisition returns coordinates and cancels the active watch', async () => {
  const cleared = [];
  await withGeolocation({
    watchPosition(success) {
      setImmediate(() => success({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 12 } }));
      return 7;
    },
    clearWatch(id) { cleared.push(id); },
  }, async ({ getCurrentPosition }) => {
    const result = await getCurrentPosition({ timeoutMs: 100 });
    assert.deepEqual(result, { status: 'acquired', position: { latitude: 14.6, longitude: 120.97, accuracy: 12 }, accuracyLimited: false });
    assert.deepEqual(cleared, [7]);
  });
});

test('permission denial is distinct from unavailable GPS and timeout', async () => {
  for (const [error, expected] of [[{ code: 1 }, 'denied'], [{ code: 2 }, 'unavailable'], [{ code: 3 }, 'timeout']]) {
    await withGeolocation({
      watchPosition(_success, fail) { setImmediate(() => fail(error)); return 8; },
      clearWatch() {},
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

test('a lower-accuracy GPS fix is returned after the acquisition timeout', async () => {
  await withGeolocation({
    watchPosition(success) { setImmediate(() => success({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 90 } })); return 9; },
    clearWatch() {},
  }, async ({ getCurrentPosition }) => {
    const result = await getCurrentPosition({ timeoutMs: 5 });
    assert.equal(result.status, 'acquired');
    assert.equal(result.accuracyLimited, true);
    assert.equal(result.position.accuracy, 90);
  });
});

test('live location watcher exposes cleanup and preserves accuracy values', async () => {
  let onPosition;
  let cleared;
  await withGeolocation({
    watchPosition(success) { onPosition = success; return 10; },
    clearWatch(id) { cleared = id; },
  }, async ({ watchCurrentPosition }) => {
    let position;
    const stop = watchCurrentPosition((value) => { position = value; });
    onPosition({ coords: { latitude: 14.6, longitude: 120.97, accuracy: 8 } });
    assert.deepEqual(position, { latitude: 14.6, longitude: 120.97, accuracy: 8 });
    stop();
    assert.equal(cleared, 10);
  });
});
