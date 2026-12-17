const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, "../services/notificationPermissions.js"), 'utf8');
const factory = import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('notification Settings remains available on supported native builds before OS permission is granted', () => {
  const hook = fs.readFileSync(path.join(__dirname, '../hooks/useNotificationPrefs.js'), 'utf8');
  assert.match(hook, /const pushAvailable = notificationPermissions\.supported/);
  assert.match(hook, /const permission = await notificationPermissions\.request\(\)/);
});

test('Expo Go and web never evaluate the unsupported notifications module', async () => {
  const { createNotificationPermissions } = await factory;
  for (const config of [{ platform: 'android', isExpoGo: true }, { platform: 'ios', isExpoGo: true }, { platform: 'web', isExpoGo: false }]) {
    const permissions = createNotificationPermissions({ ...config, loadNotifications: () => { throw new Error('Must not import'); } });
    assert.equal(permissions.supported, false);
    assert.deepEqual(await permissions.request(), { supported: false, granted: false, status: 'unsupported' });
  }
});

test('Android development build creates its channel before requesting permission', async () => {
  const { createNotificationPermissions } = await factory;
  const calls = [];
  const permissions = createNotificationPermissions({ platform: 'android', isExpoGo: false, loadNotifications: async () => ({
    AndroidImportance: { HIGH: 4 },
    setNotificationChannelAsync: async () => calls.push('channel'),
    getPermissionsAsync: async () => { calls.push('permission-check'); return { granted: false }; },
    requestPermissionsAsync: async () => { calls.push('permission'); return { granted: true }; },
  }) });
  assert.deepEqual(await permissions.request(), { supported: true, granted: true, status: 'granted' });
  assert.deepEqual(calls, ['channel', 'permission-check', 'permission']);
});

test('a denied permission stays denied in supported builds', async () => {
  const { createNotificationPermissions } = await factory;
  const permissions = createNotificationPermissions({ platform: 'ios', isExpoGo: false, loadNotifications: async () => ({
    getPermissionsAsync: async () => ({ granted: false }),
    requestPermissionsAsync: async () => ({ granted: false }),
  }) });
  assert.deepEqual(await permissions.request(), { supported: true, granted: false, status: 'permission_denied' });
});

test('channel initialization is a separate startup action and never requests permission', async () => {
  const { createNotificationPermissions } = await factory;
  const calls = [];
  const permissions = createNotificationPermissions({ platform: 'android', isExpoGo: false, loadNotifications: async () => ({
    AndroidImportance: { HIGH: 4 },
    setNotificationChannelAsync: async (_id, config) => calls.push(config),
    requestPermissionsAsync: async () => { throw new Error('must not prompt at startup'); },
  }) });
  assert.deepEqual(await permissions.initialize(), { supported: true, status: 'ready' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].sound, 'default');
  assert.equal(calls[0].enableVibrate, true);
});
