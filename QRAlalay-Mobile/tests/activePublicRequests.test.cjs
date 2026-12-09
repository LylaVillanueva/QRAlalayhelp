const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../services/activePublicRequests.js'), 'utf8')
  .replace("import { sessionStorage } from './sessionStorage';", 'const sessionStorage = globalThis.__activeRequestTestStorage;');
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;

function storageFixture() {
  const values = new Map();
  return { values, async getItem(key) { return values.get(key) ?? null; }, async setItem(key, value) { values.set(key, value); }, async removeItem(key) { values.delete(key); } };
}

test('active request credentials persist separately for each signed-in requester', async () => {
  const storage = storageFixture();
  globalThis.__activeRequestTestStorage = storage;
  const { createActivePublicRequestStore } = await import(moduleUrl);
  const store = createActivePublicRequestStore(storage);
  const first = { id: 'r'.repeat(48), ownerId: 'official-a', qrToken: 'q'.repeat(40), requestToken: 'r'.repeat(48), locationShareToken: 'l'.repeat(48), locationState: 'active' };
  const second = { ...first, id: 's'.repeat(48), ownerId: 'guardian-b', requestToken: 's'.repeat(48) };
  await store.save(first);
  await store.save(second);
  assert.deepEqual((await store.list('official-a')).map((item) => item.id), [first.id]);
  assert.deepEqual((await store.list('guardian-b')).map((item) => item.id), [second.id]);
  assert.equal((await store.get(first.id, 'guardian-b')), null);
});

test('active request updates preserve owner and credential identity, and individual requests can be removed', async () => {
  const storage = storageFixture();
  globalThis.__activeRequestTestStorage = storage;
  const { createActivePublicRequestStore } = await import(moduleUrl);
  const store = createActivePublicRequestStore(storage);
  const item = { id: 'r'.repeat(48), ownerId: 'official-a', qrToken: 'q'.repeat(40), requestToken: 'r'.repeat(48), locationShareToken: 'l'.repeat(48), locationState: 'active' };
  await store.save(item);
  const updated = await store.update(item.id, item.ownerId, { locationState: 'paused', ownerId: 'guardian-b', requestToken: 'x'.repeat(48) });
  assert.equal(updated.ownerId, 'official-a');
  assert.equal(updated.requestToken, item.requestToken);
  assert.equal(updated.locationState, 'paused');
  await store.remove(item.id, 'guardian-b');
  assert.equal((await store.list('official-a')).length, 1);
  await store.remove(item.id, 'official-a');
  assert.equal((await store.list('official-a')).length, 0);
});

test('active request store retains multiple sessions and ignores malformed entries', async () => {
  const storage = storageFixture();
  globalThis.__activeRequestTestStorage = storage;
  const { createActivePublicRequestStore } = await import(moduleUrl);
  const store = createActivePublicRequestStore(storage);
  for (let index = 0; index < 12; index++) {
    const token = String(index).repeat(48);
    await store.save({ id: token, ownerId: 'user', qrToken: 'q'.repeat(40), requestToken: token, locationState: 'off' });
  }
  assert.equal((await store.list('user')).length, 12);
  await storage.setItem('qralalay.activePublicRequests.index.v1', JSON.stringify([{ id: 'bad', ownerId: 'user' }]));
  await storage.setItem('qralalay.activePublicRequest.v1.bad', JSON.stringify({ id: 'bad' }));
  assert.deepEqual(await store.list('user'), []);
});

test('rescanning finds the active request for the same owner and QR, but not a terminal receipt', async () => {
  const storage = storageFixture();
  globalThis.__activeRequestTestStorage = storage;
  const { createActivePublicRequestStore } = await import(moduleUrl);
  const store = createActivePublicRequestStore(storage);
  const item = { id: 'r'.repeat(48), ownerId: 'guest', qrToken: 'q'.repeat(40), requestToken: 'r'.repeat(48), locationShareToken: 'l'.repeat(48) };
  await store.save(item);
  assert.equal((await store.findActiveForQr(item.qrToken, 'guest')).id, item.id);
  await store.update(item.id, 'guest', { terminal: true, terminalAt: new Date().toISOString(), cancelled: true });
  assert.equal(await store.findActiveForQr(item.qrToken, 'guest'), null);
  assert.equal((await store.get(item.id, 'guest')).cancelled, true);
});
