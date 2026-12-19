import { Platform } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { createNotificationPermissions } from './notificationPermissions';

const loadNotifications = () => import('expo-notifications');

export const notificationPermissions = createNotificationPermissions({
  platform: Platform.OS,
  isExpoGo: isRunningInExpoGo(),
  loadNotifications,
});

// An Expo push token is what the backend needs to actually deliver an
// alert. Returns null (never throws) whenever one can't be obtained right
// now — unsupported platform/Expo Go, no EAS project id configured, or a
// device/network failure — so callers can always treat "no token" as a
// normal, retry-later outcome.
export async function getExpoPushToken() {
  if (!notificationPermissions.supported) return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;
  try {
    const notifications = await loadNotifications();
    const { data } = await notifications.getExpoPushTokenAsync({ projectId });
    return data ?? null;
  } catch {
    return null;
  }
}

// Keep diagnostics status-only. The Expo token stays internal to registration.
export async function getExpoPushTokenStatus() {
  if (!notificationPermissions.supported) return { status: 'unsupported', token: null };
  const permission = await notificationPermissions.getStatus();
  if (permission.status !== 'granted') {
    return { status: permission.status === 'denied' ? 'permission_denied' : 'permission_unavailable', token: null };
  }
  const token = await getExpoPushToken();
  return token ? { status: 'token_ready', token } : { status: 'no_token', token: null };
}
