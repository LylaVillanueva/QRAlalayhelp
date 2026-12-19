import { Platform } from 'react-native';
import { getExpoPushTokenStatus, notificationPermissions } from './notifications';
import { api, getDeviceId } from './api';
import { loadNotificationPrefs } from './notificationPrefs';

// Best-effort: never throws. Called right after permission is granted, and
// again on every app start once signed in, since a token can rotate.
export async function registerDeviceForPush(enabledOverride) {
  try {
    const enabled = enabledOverride ?? (await loadNotificationPrefs()).pushEnabled;
    if (!enabled) { await unregisterDeviceForPush(); return { status: 'disabled' }; }
    const channel = await notificationPermissions.initialize();
    if (channel.status === 'channel_unavailable') return { status: 'channel_unavailable' };
    const tokenResult = await getExpoPushTokenStatus();
    if (tokenResult.status !== 'token_ready') return { status: tokenResult.status };
    const deviceId = await getDeviceId();
    await api.registerPushToken({ deviceId, pushToken: tokenResult.token, platform: Platform.OS });
    return { status: 'registered' };
  } catch {
    // Non-fatal; never include the token or raw provider error in diagnostics.
    return { status: 'rpc_failed' };
  }
}

// Called when the user turns the "Push Notifications" setting off — removes
// this device's registration so the backend stops sending to it.
export async function unregisterDeviceForPush() {
  try {
    const deviceId = await getDeviceId();
    await api.unregisterPushToken({ deviceId });
    return { status: 'unregistered' };
  } catch {
    return { status: 'rpc_failed' };
  }
}
