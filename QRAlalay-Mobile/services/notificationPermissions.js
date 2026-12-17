// The notifications module itself throws when evaluated in Android Expo Go.
// Keep its loader lazy, check capability before invoking it, and — since
// Expo Go detection is one more thing that can be wrong on a given device —
// wrap the actual call too, so a misdetection degrades to "unavailable"
// instead of crashing the app.
export function createNotificationPermissions({ platform, isExpoGo, loadNotifications }) {
  const supported = platform !== 'web' && !isExpoGo;
  async function ensureAndroidChannel(notifications) {
    if (platform !== 'android') return;
    await notifications.setNotificationChannelAsync('emergency-alerts', {
      name: 'Emergency alerts',
      importance: notifications.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 150, 250],
      sound: 'default',
      enableVibrate: true,
      showBadge: true,
    });
  }
  return {
    supported,
    async initialize() {
      if (!supported) return { supported: false, status: 'unsupported' };
      try {
        const notifications = await loadNotifications();
        await ensureAndroidChannel(notifications);
        return { supported: true, status: 'ready' };
      } catch {
        return { supported: true, status: 'channel_unavailable' };
      }
    },
    async getStatus() {
      if (!supported) return { supported: false, status: 'unsupported' };
      try {
        const notifications = await loadNotifications();
        await ensureAndroidChannel(notifications);
        const result = await notifications.getPermissionsAsync();
        return { supported: true, status: result.granted ? 'granted' : 'denied' };
      } catch {
        return { supported: true, status: 'unavailable' };
      }
    },
    async request() {
      if (!supported) return { supported: false, granted: false, status: 'unsupported' };
      try {
        const notifications = await loadNotifications();
        await ensureAndroidChannel(notifications);
        const current = await notifications.getPermissionsAsync();
        if (current.granted) return { supported: true, granted: true, status: 'granted' };
        const result = await notifications.requestPermissionsAsync();
        return { supported: true, granted: result.granted, status: result.granted ? 'granted' : 'permission_denied' };
      } catch {
        return { supported: true, granted: false, status: 'permission_unavailable' };
      }
    },
  };
}
