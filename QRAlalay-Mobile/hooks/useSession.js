import { useEffect, useState } from 'react';
import { api, clearSession, getDeviceId } from "../services/api";
import { registerDeviceForPush, unregisterDeviceForPush } from "../services/pushRegistration";
import { activePublicRequests } from '../services/activePublicRequests';

export default function useSession() {
  const [session, setSession] = useState(null);
  const [restoring, setRestoring] = useState(true);
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (await api.restoreSession()) {
          const user = await api.getMyProfile();
          if (active) setSession({ user });
        }
      } catch {
        await clearSession().catch(() => {});
      } finally {
        if (active) setRestoring(false);
      }
    })();
    return () => { active = false; };
  }, []);

  // Push tokens can rotate — re-registering on every session (not just the
  // first permission grant) keeps the backend's copy current.
  useEffect(() => {
    if (session) registerDeviceForPush();
  }, [session]);

  async function updateSession(next) {
    if (next) { setSession(next); return; }
    const ownerId = session?.user?.id;
    if (ownerId) {
      const activeRequests = await activePublicRequests.list(ownerId).catch(() => []);
      for (const request of activeRequests) {
        if (!request.locationShareToken || ['off', 'stopped'].includes(request.locationState)) continue;
        try {
          await api.stopLocationShare(request.locationShareToken);
          await activePublicRequests.update(request.id, ownerId, { locationState: 'stopped' });
        } catch {
          // Keep the scoped capability so the same account can retry on its
          // next sign-in; the server still expires the temporary session.
          await activePublicRequests.update(request.id, ownerId, { locationState: 'stale' }).catch(() => {});
        }
      }
    }
    try { await unregisterDeviceForPush(); await api.logout({ deviceId: await getDeviceId() }); }
    catch { /* Local logout must still work offline. */ }
    finally { await clearSession().catch(() => {}); setSession(null); }
  }
  return { session, setSession: updateSession, restoring };
}
