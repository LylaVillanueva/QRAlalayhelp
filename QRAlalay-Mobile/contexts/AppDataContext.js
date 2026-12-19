import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { api } from "../services/api";
import { loadAppData, loadCachedBarangayContacts, createAccount, submitIncidentReport, API_ROLES, normalizePhone } from "../services/appData";

const AppDataContext = createContext(null);
const EMPTY = { residents: [], users: [], alerts: [], auditLogs: [], barangayContacts: [], myPhotoUrl: null };

export function AppDataProvider({ children, session }) {
  const account = session?.user;

  const [data, setData] = useState(EMPTY);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(Boolean(account));
  const [error, setError] = useState(null);
  const [hasLoaded, setHasLoaded] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(null);
  const notificationRows = useRef([]);
  const notificationGeneration = useRef(0);
  const activeNotificationAccountId = useRef(account?.id ?? null);
  activeNotificationAccountId.current = account?.id ?? null;

  const refreshNotifications = useCallback(async () => {
    const accountId = account?.id ?? null;
    const current = notificationGeneration.current;
    if (!accountId || typeof api.listMyNotifications !== 'function') {
      notificationRows.current = [];
      setNotifications([]);
      return [];
    }
    try {
      const rows = await api.listMyNotifications(100);
      if (current !== notificationGeneration.current || activeNotificationAccountId.current !== accountId) return [];
      const next = Array.isArray(rows) ? rows : [];
      notificationRows.current = next;
      setNotifications(next);
      return next;
    } catch {
      // The database inbox remains authoritative; a failed refresh should not
      // prevent a signed-in user from opening the rest of the application.
      return notificationRows.current;
    }
  }, [account?.id]);

  const refresh = useCallback(() => {
    if (!account) return Promise.resolve();

    if (inFlight.current) return inFlight.current;
    const current = generation.current;
    const task = (async () => {
      try {
        const next = await loadAppData(api, account);
        if (current !== generation.current) return;
        setData(next);
        await refreshNotifications();
        setError(null);
        setHasLoaded(true);
      } catch (err) {
        if (current === generation.current) {
          const cachedContacts = await loadCachedBarangayContacts(account).catch(() => []);
          setData((previous) => ({ ...previous, barangayContacts: cachedContacts }));
          setError(err.message);
        }
      } finally {
        if (current === generation.current) setLoading(false);
      }
    })();
    inFlight.current = task;
    task.finally(() => { if (inFlight.current === task) inFlight.current = null; });
    return task;
  }, [account, refreshNotifications]);

  useEffect(() => {
    generation.current += 1;
    notificationGeneration.current += 1;
    inFlight.current = null;
    setData(EMPTY);
    notificationRows.current = [];
    setNotifications([]);
    setHasLoaded(false);
    setLoading(Boolean(account));
    setError(null);

    refresh();

    // Realtime broadcasts and returning to the app trigger refreshes; this is only a fallback.
    const timer = setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 60000);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') refresh(); });
    return () => { generation.current += 1; clearInterval(timer); listener.remove(); };
  }, [refresh, account]);

  useEffect(() => {
    if (!account?.id || typeof api.subscribeToUpdates !== 'function') return undefined;
    // In Supabase mode `api` is an async proxy, so the cleanup arrives as a Promise.
    let active = true;
    let unsubscribe = null;
    Promise.resolve(api.subscribeToUpdates(account.id, () => refresh()))
      .then((cleanup) => {
        if (typeof cleanup !== 'function') return;
        if (active) unsubscribe = cleanup; else cleanup();
      })
      .catch(() => { /* Periodic and foreground refresh remain the fallback. */ });
    return () => { active = false; unsubscribe?.(); };
  }, [account?.id, refresh]);

  const mutate = async (request) => {
    const result = await request();
    if (inFlight.current) await inFlight.current;
    await refresh();
    return result;
  };

  const addUser = (user) => mutate(() => createAccount(api, user));
  const getCaseReports = useCallback((caseId) => api.getCaseReports(caseId), []);
  const markNotificationRead = useCallback(async (notificationId) => {
    const result = await api.markMyNotificationRead(notificationId);
    await refreshNotifications();
    return result;
  }, [refreshNotifications]);

  return (
    <AppDataContext.Provider value={{ ...data, notifications, account, loading, error, hasLoaded, refresh, refreshNotifications, markNotificationRead, addUser, getCaseReports,
      // Sign-in email is not editable here: another user's email can only be
      // changed through that user's own verified Auth flow.
      updateUser: (user) => mutate(() => api.updateAccount(user.id, {
        fullName: user.name.trim(), phone: normalizePhone(user.phone),
        position: user.role === 'Barangay Official' ? user.position || null : null,
        homeAddress: user.address?.trim() || null,
      })),
      changeUserRole: (id, role, position, reason) => mutate(() => api.changeAccountRole(id, { role: API_ROLES[role], position: position || null, reason })),
      deactivateUser: (id) => mutate(() => api.setAccountActive(id, false)),
      activateUser: (id) => mutate(() => api.setAccountActive(id, true)),
      deleteUser: (id, reason) => mutate(() => api.deleteAccount(id, reason)),
      assignResponder: (id, responderId, reason) => mutate(() => api.assignResponder(id, responderId, reason)),
      updateAlertConfirmation: (id, role, status) => mutate(() => api.submitIncidentConfirmation(id, {
        decision: status === 'Safe' ? 'safe' : 'not_safe',
      })),
      closeIncident: (id, reason) => mutate(() => api.closeIncident(id, reason)),
      respondToAssignment: typeof api.respondToAssignment === 'function'
        ? (id, decision, reason) => mutate(() => api.respondToAssignment(id, decision, reason)) : null,
      addIncidentReport: (id, report) => mutate(() => submitIncidentReport(api, id, report)),
      markGuardianUnreachable: (id, reason) => mutate(() => api.markGuardianUnreachable(id, reason)),
      markResponderUnreachable: (id, reason) => mutate(() => api.markResponderUnreachable(id, reason)),
      // image: base64 JPEG from lib/photos.js, or null to remove the photo.
      setResidentPhoto: (id, image, consent) => mutate(() => api.setResidentPhoto(id, image, consent)),
      setAccountPhoto: (id, image) => mutate(() => (id === account?.id ? api.setMyPhoto(image) : api.setAccountPhoto(id, image))),
      saveBarangayContact: (contact) => mutate(() => api.saveBarangayContact(contact)),
      saveBarangayContactMethod: (contact) => mutate(() => api.saveBarangayContactMethod(contact)),
      verifyBarangayContact: (id, confirmed) => mutate(() => api.verifyBarangayContact(id, confirmed)),
    }}>
      {children}
    </AppDataContext.Provider>
  );
}

export function useAppData() {
  const context = useContext(AppDataContext);
  if (!context) throw new Error('useAppData must be used inside AppDataProvider');
  return context;
}
