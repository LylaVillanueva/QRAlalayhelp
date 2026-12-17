import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_NOTIFICATION_PREFS, loadNotificationPrefs, saveNotificationPrefs } from "../services/notificationPrefs";
import { registerDeviceForPush, unregisterDeviceForPush } from "../services/pushRegistration";
import { notificationPermissions } from "../services/notifications";

// Backs every Settings screen's notification toggles with real, persisted
// state (they used to be a bare useState that reset the moment you left the
// screen). The master "push enabled" toggle also actually (de)registers
// this device with the backend, so turning it off really stops delivery.
export default function useNotificationPrefs() {
  const [prefs, setPrefs] = useState(DEFAULT_NOTIFICATION_PREFS);
  const prefsRef = useRef(DEFAULT_NOTIFICATION_PREFS);
  // Keep the setting available on supported native builds so a user who has
  // not granted OS permission yet can enable it and see the permission prompt.
  const pushAvailable = notificationPermissions.supported;
  const [pushRegistrationStatus, setPushRegistrationStatus] = useState('idle');

  useEffect(() => {
    let active = true;
    loadNotificationPrefs().then((loaded) => {
      if (!active) return;
      prefsRef.current = loaded;
      setPrefs(loaded);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  const set = useCallback((key, value) => {
    const next = { ...prefsRef.current, [key]: value };
    prefsRef.current = next;
    setPrefs(next);
    saveNotificationPrefs(next).catch(() => {});
  }, []);

  const setPushEnabled = useCallback(async (value) => {
    if (!value) {
      set('pushEnabled', false);
      const result = await unregisterDeviceForPush();
      setPushRegistrationStatus(result?.status || 'rpc_failed');
      return result;
    }
    const permission = await notificationPermissions.request();
    if (!permission.granted) {
      set('pushEnabled', false);
      const result = { status: permission.status || 'permission_denied' };
      setPushRegistrationStatus(result.status);
      return result;
    }
    set('pushEnabled', true);
    const result = await registerDeviceForPush(true);
    setPushRegistrationStatus(result?.status || 'no_token');
    return result;
  }, [set]);

  // Hidden in Expo Go, on web, and when push credentials or permission are missing.
  return { prefs, set, setPushEnabled, pushSupported: pushAvailable, pushRegistrationStatus };
}
