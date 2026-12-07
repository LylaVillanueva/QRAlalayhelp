import { useEffect, useState } from 'react';
import { api } from '../services/api';
import { useAppData } from '../contexts/AppDataContext';
import { mapIncident } from '../utils/models';

// Resolves a case from AppDataContext immediately when present, and falls back
// to an authorized single-case fetch when opened from Recipient Assistance
// History or a notification before the context list refreshes.
export default function useAlertDetails(alertId) {
  const { alerts = [], residents = [], users = [], loading: contextLoading } = useAppData();
  const contextAlert = alerts.find((item) => item.id === alertId) || null;
  const [fetchedAlert, setFetchedAlert] = useState(null);
  const [fetching, setFetching] = useState(false);

  useEffect(() => {
    setFetchedAlert(null);
    if (!alertId || contextAlert || typeof api.getIncident !== 'function') {
      setFetching(false);
      return undefined;
    }
    let active = true;
    setFetching(true);
    api.getIncident(alertId)
      .then((row) => {
        if (!active) return;
        setFetchedAlert(row ? mapIncident(row, residents, users) : null);
      })
      .catch(() => {
        if (active) setFetchedAlert(null);
      })
      .finally(() => {
        if (active) setFetching(false);
      });
    return () => { active = false; };
  }, [alertId, Boolean(contextAlert)]);

  const alert = contextAlert || fetchedAlert;
  const loading = !alert && (fetching || Boolean(alertId && contextLoading));
  return { alert, loading };
}
