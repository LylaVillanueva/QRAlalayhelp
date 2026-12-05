const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../services/liveLocation.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

// A controllable clock, timers, GPS watcher and server.
function harness(responses = {}) {
  let clock = Date.parse('2026-12-05T02:45:00Z');
  const timeouts = [];
  const intervals = [];
  const calls = [];
  const watch = { onPosition: null, onError: null, created: 0, cleared: 0 };
  let ids = 0;
  const queue = { update: [...(responses.update || [])], start: [...(responses.start || [])], status: [...(responses.status || [])] };
  const api = {
    async startLocationShare(token, options) { calls.push(['start', token, options]); return queue.start.shift() ?? { ok: true, sharing: true }; },
    async updateLocationShare(token, point) {
      calls.push(['update', token, point.updateId]);
      const next = queue.update.shift() ?? { ok: true, sharing: true, accepted: true, serverReceivedAt: new Date(clock).toISOString() };
      if (next instanceof Error) throw next;
      return next;
    },
    async checkLocationShare(token) { calls.push(['status', token]); return queue.status.shift() ?? { ok: true, sharing: true }; },
    async stopLocationShare(token) { calls.push(['stop', token]); return responses.stop ?? { ok: true, sharing: false }; },
  };
  const states = [];
  const deps = {
    api,
    watchPosition(onPosition, onError) {
      watch.created += 1; watch.onPosition = onPosition; watch.onError = onError;
      return () => { watch.cleared += 1; watch.onPosition = null; };
    },
    renew: async () => { calls.push(['renew']); return responses.renewTo === undefined ? 'renewed-token' : responses.renewTo; },
    onChange: (state) => states.push(state.status),
    now: () => clock,
    timers: {
      setTimeout(fn, ms) { const t = { fn, at: clock + ms, done: false }; timeouts.push(t); return t; },
      clearTimeout(t) { if (t) t.done = true; },
      setInterval(fn, ms) { const t = { fn, ms, done: false }; intervals.push(t); return t; },
      clearInterval(t) { if (t) t.done = true; },
    },
    newUpdateId: () => `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  };
  return {
    deps, calls, states, watch,
    advance(ms) { clock += ms; },
    async runTimers() {
      for (const t of timeouts) if (!t.done && t.at <= clock) { t.done = true; t.fn(); }
      await settle();
    },
    async tickIntervals() { for (const t of intervals) if (!t.done) await t.fn(); await settle(); },
  };
}
const settle = () => new Promise((resolve) => setImmediate(resolve));
const fix = (n = 1) => ({ latitude: 14.6 + n / 1000, longitude: 120.97, accuracy: 9, capturedAt: '2026-12-05T02:45:00.000Z' });

test('starting needs a confirmed start AND an accepted update before it shows active', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  const live = createLiveLocation(h.deps);
  live.setToken('location-token');
  await live.start({ retainLastKnown: false });
  assert.equal(live.state.status, 'starting');
  assert.deepEqual(h.calls[0], ['start', 'location-token', { retainLastKnown: false }]);
  h.watch.onPosition(fix());
  await settle();
  assert.equal(live.state.status, 'active');
  assert.equal(live.state.accuracy, 9);
  assert.ok(live.state.lastAcceptedAt instanceof Date);
});

test('a refused start never shows active and a stopped capability is renewed under the same confirmation', async () => {
  const { createLiveLocation } = await load();
  const h = harness({ start: [{ ok: true, sharing: false }, { ok: true, sharing: true }] });
  const live = createLiveLocation(h.deps);
  live.setToken('old-token');
  await live.start();
  assert.deepEqual(h.calls.map((c) => c[0]), ['start', 'renew', 'start']);
  assert.equal(h.calls[2][1], 'renewed-token');
  assert.equal(live.state.status, 'starting');
  assert.ok(!h.states.includes('active'));
});

test('a network retry resends the same update ID; a new fix gets a new ID', async () => {
  const { createLiveLocation } = await load();
  const h = harness({ update: [new Error('offline'), { ok: true, sharing: true, accepted: true, serverReceivedAt: '2026-12-05T02:45:06Z' }] });
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onPosition(fix(1));
  await settle();
  assert.equal(live.state.status, 'starting');
  h.advance(5000);
  await h.runTimers();
  const updates = h.calls.filter((c) => c[0] === 'update');
  assert.equal(updates.length, 2);
  assert.equal(updates[0][2], updates[1][2], 'same point, same update ID');
  assert.equal(live.state.status, 'active');
  h.advance(16000);
  h.watch.onPosition(fix(2));
  await settle();
  const later = h.calls.filter((c) => c[0] === 'update');
  assert.notEqual(later[2][2], later[0][2]);
});

test('a throttled response keeps sharing and retries after the server hint', async () => {
  const { createLiveLocation } = await load();
  const h = harness({ update: [
    { ok: true, sharing: true, accepted: true, serverReceivedAt: '2026-12-05T02:45:00Z' },
    { ok: true, sharing: true, accepted: false, retryAfterSeconds: 9 },
    { ok: true, sharing: true, accepted: true, serverReceivedAt: '2026-12-05T02:45:24Z' },
  ] });
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onPosition(fix(1));
  await settle();
  h.advance(15000);
  h.watch.onPosition(fix(2));
  await settle();
  assert.equal(live.state.status, 'active', 'throttling is not an error');
  assert.equal(h.calls.filter((c) => c[0] === 'update').length, 2);
  h.advance(9000);
  await h.runTimers();
  const updates = h.calls.filter((c) => c[0] === 'update');
  assert.equal(updates.length, 3);
  assert.equal(updates[1][2], updates[2][2], 'the throttled point is retried with its own ID');
});

test('out-of-order fixes are discarded and authoritative termination metadata survives status polling', async () => {
  const { createLiveLocation } = await load();
  const expiresAt = '2026-12-05T03:15:00.000Z';
  const h = harness({
    start: [{ ok: true, sharing: true, expiresAt }],
    update: [
      { ok: true, sharing: true, accepted: true, reason: 'accepted', serverReceivedAt: '2026-12-05T02:45:00Z' },
      { ok: true, sharing: true, accepted: false, reason: 'out_of_order' },
    ],
    status: [{
      ok: true, sharing: false, expiresAt,
      terminatedAt: '2026-12-05T02:46:00.000Z', terminationReason: 'manual_stop',
    }],
  });
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  assert.equal(live.state.expiresAt, expiresAt);
  h.watch.onPosition(fix(1));
  await settle();
  h.advance(15000);
  h.watch.onPosition(fix(2));
  await settle();
  assert.equal(live.state.status, 'stale');
  assert.equal(live.state.problem, 'out_of_order');
  assert.equal(h.calls.filter((call) => call[0] === 'update').length, 2, 'the stale fix is not retried');
  await h.tickIntervals();
  assert.equal(live.state.status, 'ended');
  assert.equal(live.state.terminationReason, 'manual_stop');
  assert.equal(live.state.terminatedAt, '2026-12-05T02:46:00.000Z');
});

test('the session limit and a server-side end are shown without guessing a reason', async () => {
  const { createLiveLocation } = await load();
  const h = harness({ update: [{ ok: true, sharing: true, accepted: false, retryAfterSeconds: null }] });
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onPosition(fix());
  await settle();
  assert.equal(live.state.status, 'limit');
  assert.equal(h.watch.cleared, 1);

  const h2 = harness({ status: [{ ok: true, sharing: false }] });
  const live2 = createLiveLocation(h2.deps);
  live2.setToken('t');
  await live2.start();
  await h2.tickIntervals();
  assert.equal(live2.state.status, 'ended');
});

test('no accepted update for two minutes marks the session stale', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onPosition(fix());
  await settle();
  h.advance(121000);
  await h.tickIntervals();
  assert.equal(live.state.status, 'stale');
});

test('hiding the page pauses and clears the watcher; it is never recreated without Resume', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onPosition(fix());
  await settle();
  live.pause();
  assert.equal(live.state.status, 'paused');
  assert.equal(h.watch.cleared, 1);
  assert.equal(h.watch.created, 1);
  await h.tickIntervals();
  assert.equal(h.watch.created, 1, 'no automatic resume');
  await live.resume();
  assert.equal(h.watch.created, 2);
  assert.equal(live.state.status, 'starting', 'active again only after the next accepted update');
});

test('a reload restores a sharing session as paused, never as active', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  const live = createLiveLocation(h.deps);
  live.restore({ locationToken: 't', sharing: true, liveStarted: true });
  assert.equal(live.state.status, 'paused');
  live.restore({ locationToken: 't', sharing: false, liveStarted: true });
  assert.equal(live.state.status, 'ended');
  live.restore({ locationToken: 't', sharing: false, liveStarted: false });
  assert.equal(live.state.status, 'off');
  assert.equal(h.watch.created, 0);
});

test('permission refusal stops the server session; an unconfirmed stop is reported honestly', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  const live = createLiveLocation(h.deps);
  live.setToken('t');
  await live.start();
  h.watch.onError({ code: 1 });
  await settle();
  assert.equal(live.state.status, 'unavailable');
  assert.equal(live.state.problem, 'denied');
  assert.ok(h.calls.some((c) => c[0] === 'stop'));

  const h2 = harness({ stop: { ok: false } });
  const live2 = createLiveLocation(h2.deps);
  live2.setToken('t');
  await live2.start();
  await live2.stop();
  assert.equal(live2.state.status, 'stopFailed');
  assert.equal(h2.watch.cleared, 1, 'the page stops sending either way');
});

test('default timers work when the host rejects method-style timer calls (browser "Illegal invocation")', async () => {
  const { createLiveLocation } = await load();
  const realSetInterval = globalThis.setInterval;
  const realClearInterval = globalThis.clearInterval;
  const ids = [];
  // Emulate the browser: setInterval/clearInterval throw unless called with a global `this`.
  globalThis.setInterval = function (fn, ms) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    const id = realSetInterval(fn, ms); ids.push(id); return id;
  };
  globalThis.clearInterval = function (id) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return realClearInterval(id);
  };
  try {
    const controller = createLiveLocation({
      api: { startLocationShare: async () => ({ sharing: true }), checkLocationShare: async () => ({ sharing: true }), stopLocationShare: async () => ({ ok: true, sharing: false }) },
      watchPosition: () => () => {},
      renew: async () => null,
      newUpdateId: () => 'id',
    });
    controller.restore({ locationToken: 'tok', sharing: false, liveStarted: false });
    const state = await controller.start({});
    assert.equal(state.status, 'starting');
    controller.dispose();
  } finally {
    ids.forEach((id) => realClearInterval(id));
    globalThis.setInterval = realSetInterval;
    globalThis.clearInterval = realClearInterval;
  }
});

test('a silent watcher gets one fresh GPS reading after 45 s; old points are never re-sent as new', async () => {
  const { createLiveLocation } = await load();
  const h = harness();
  let fixRequests = 0;
  const live = createLiveLocation({ ...h.deps, requestFix: async () => { fixRequests += 1; return fix(2); } });
  live.setToken('location-token');
  await live.start({});
  h.watch.onPosition(fix(1));
  await settle();
  assert.equal(live.state.status, 'active');
  h.advance(20000);
  await h.tickIntervals();
  assert.equal(fixRequests, 0, 'no extra reading while the last point is recent');
  h.advance(30000);
  await h.tickIntervals();
  assert.equal(fixRequests, 1);
  const updates = h.calls.filter((call) => call[0] === 'update');
  assert.equal(updates.length, 2);
  assert.notEqual(updates[0][2], updates[1][2], 'the fresh reading has its own update ID');
  live.pause();
  h.advance(60000);
  await h.tickIntervals();
  assert.equal(fixRequests, 1, 'paused sessions never take readings');
});

test('the mobile controller is the same code as the website controller', () => {
  const web = path.join(__dirname, '../../QRAlalay-Web/src/services/liveLocation.js');
  if (!fs.existsSync(web)) return; // the mobile project can be checked out on its own
  const strip = (text) => text.replace(/^\/\/ Shared with .*\n/, '');
  assert.equal(strip(source), fs.readFileSync(web, 'utf8'));
});
