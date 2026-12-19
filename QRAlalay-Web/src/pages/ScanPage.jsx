import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import { getCurrentPosition, watchCurrentPosition } from '../services/geolocation';
import { createLiveLocation } from '../services/liveLocation';
import { friendlyRequestError } from '../services/requestErrors';
import { canResolveInitialLocationAddress } from '../services/locationAddressEligibility.js';
import { formatLocationCoordinates, mergeInitialLocationStatus } from '../services/locationPresentation.js';
import { useI18n } from '../i18n.jsx';
import PageLayout from '../components/PageLayout.jsx';
import CallActions from '../components/CallActions.jsx';
import Notice from '../components/Notice.jsx';
import Icon from '../components/Icon.jsx';
import Dialog from '../components/Dialog.jsx';
import LocationPanel, { formatTime } from '../components/LocationPanel.jsx';

const NOTE_LIMIT = 1000;      // submit-assistance-request: publicNote max length
const LANDMARK_LIMIT = 500;   // submit-assistance-request: locationDescription max length
const STATUS_REFRESH_MS = 20000;
const addressLookupEnabled = import.meta.env.VITE_PHOTON_EXTERNAL_LOOKUP_ENABLED === 'true';

// Turns an Edge Function failure into a page state. 404 means the card is not
// active (revoked, replaced or unknown); anything without an HTTP status is a
// connection problem the visitor can retry.
function classifyLoadError(error) {
  if (error?.status === 404 || error?.code === 'QR_NOT_ACTIVE') return 'invalid';
  if (error?.status === 400) return 'invalidLink';
  if (error?.status === 429) return 'busy';
  return 'network';
}

function countdown(seconds) {
  const s = Math.max(0, seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function ScanPage({ token }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState('loading'); // loading | ready | invalid | invalidLink | busy | network | sent
  const [card, setCard] = useState(null);
  const [landmark, setLandmark] = useState('');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [capture, setCapture] = useState({ status: 'idle' }); // idle | locating | captured | failed
  const [locationPolicy, setLocationPolicy] = useState(null);
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [result, setResult] = useState(null);
  const [initial, setInitial] = useState(null); // { shared, accuracy, capturedAt } | { shared: false } | null
  const [terminalNotice, setTerminalNotice] = useState(null);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [checking, setChecking] = useState(false);
  const [clock, setClock] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const [withdrawingHistory, setWithdrawingHistory] = useState(false);
  const [cancelMessage, setCancelMessage] = useState(null);
  const [live, setLive] = useState({ status: 'off' });
  const [retainedLastPoint, setRetainedLastPoint] = useState(false);
  const [liveMessage, setLiveMessage] = useState(null);
  const [dialog, setDialog] = useState(null); // gps-consent | start | resume | stop | cancel | blocked | nofix
  const [retainChoice, setRetainChoice] = useState(false);
  const [historyChoice, setHistoryChoice] = useState(false);
  const [addressLookupChoice, setAddressLookupChoice] = useState(false);
  const captureSequence = useRef(0);
  const submissionLock = useRef(false);
  const checkingRef = useRef(false);
  const resultRef = useRef(null);
  const noteField = useRef(null);
  resultRef.current = result;

  const liveRef = useRef(null);
  if (!liveRef.current) {
    liveRef.current = createLiveLocation({
      api,
      watchPosition: watchCurrentPosition,
      // Only while sharing: one fresh reading when the watcher has been silent.
      requestFix: async () => {
        const attempt = await getCurrentPosition({ timeoutMs: 15000 });
        return attempt.status === 'acquired' ? attempt.position : null;
      },
      onChange: (next) => setLive(next),
      // Renewal rotates the location capability. It runs only inside an
      // explicit Start / Start again confirmation.
      renew: async () => {
        const current = resultRef.current;
        if (!current?.cancelToken) return null;
        const rotated = await api.renewLocationShare(token, current.cancelToken);
        if (!rotated?.sharing || !rotated.locationToken) return null;
        setResult((value) => (value ? { ...value, locationShareToken: rotated.locationToken } : value));
        return rotated.locationToken;
      },
    });
  }
  const liveSession = liveRef.current;

  // Hiding the page pauses live sharing. Coming back does NOT resume it: the
  // requester has to tap Resume.
  useEffect(() => {
    const onVisibility = () => { if (document.hidden) liveSession.pause(); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); liveSession.dispose(); };
  }, [liveSession]);

  function resetToForm(notice) {
    captureSequence.current += 1;
    liveSession.dispose();
    liveSession.restore({ locationToken: null, sharing: false, liveStarted: false });
    setResult(null);
    setStatus(null);
    setStatusError(null);
    setInitial(null);
    setLiveMessage(null);
    setCancelMessage(null);
    setNote('');
    setNoteOpen(false);
    setLandmark('');
    setCapture({ status: 'idle' });
    setAddressLookupChoice(false);
    setTerminalNotice(notice);
    setPhase('ready');
  }

  async function handleTerminalStatus(finalStatus, savedOverride = null) {
    const saved = savedOverride || await api.getSavedPublicRequest(token).catch(() => null);
    const current = resultRef.current;
    const historyPolicyVersion = current?.historyPolicyVersion || saved?.historyPolicyVersion || null;
    if (historyPolicyVersion && saved?.requestToken) {
      const preserved = current || {
        recovered: true,
        joined: false,
        cancelToken: saved.requestToken,
        locationShareToken: saved.locationToken,
        historyPolicyVersion,
        historyRetentionDays: saved.historyRetentionDays || null,
      };
      liveSession.dispose();
      liveSession.restore({ locationToken: saved.locationToken, sharing: false, liveStarted: saved.liveStarted });
      setResult(preserved);
      setStatus({ ...finalStatus, checkedAt: new Date() });
      setPhase('sent');
      return;
    }
    await api.clearPublicRequest(token, saved?.requestToken || current?.cancelToken).catch(() => {});
    resetToForm(finalStatus?.cancelled ? t('previousCancelled') : t('previousClosed'));
  }

  const load = useCallback(() => {
    let active = true;
    setPhase('loading');
    setStatus(null);
    setStatusError(null);
    setResult(null);
    setTerminalNotice(null);
    setLocationPolicy(null);
    api.getPublicQrView(token)
      .then(async (data) => {
        if (!active) return;
        if (data && data.active === false) { setPhase('invalid'); return; }
        setCard(data || {});
        const policy = await api.getLocationRetentionPolicy().catch(() => null);
        if (!active) return;
        setLocationPolicy(policy);
        const saved = await api.getSavedPublicRequest(token);
        if (!saved?.requestToken) { setPhase('ready'); return; }
        const recovered = {
          recovered: true,
          joined: false,
          cancelToken: saved.requestToken,
          locationShareToken: saved.locationToken,
          cancellableUntil: null,
          historyPolicyVersion: saved.historyPolicyVersion || null,
          historyRetentionDays: saved.historyRetentionDays || null,
        };
        let latest;
        try {
          latest = await api.getRequestStatus(saved.requestToken);
        } catch (error) {
          if (!active) return;
          setResult(recovered);
          setStatusError(friendlyRequestError(error, t));
          liveSession.restore({
            locationToken: saved.locationToken, sharing: false, liveStarted: saved.liveStarted,
          });
          setRetainedLastPoint(saved.retentionConsented);
          setPhase('sent');
          return;
        }
        if (latest?.cancelled || latest?.status === 'closed') {
          if (!active) return;
          await handleTerminalStatus(latest, saved);
          return;
        }
        if (!active) return;
        setResult({ ...recovered, cancellableUntil: latest.cancellableUntil });
        setStatus({ ...latest, checkedAt: new Date() });
        if (typeof latest.initialLocationSubmitted === 'boolean') {
          setInitial((current) => mergeInitialLocationStatus(current, latest));
        }
        // A session that is still sharing is shown as paused, never resumed.
        const locationStatus = saved.locationToken
          ? await api.checkLocationShare(saved.locationToken).catch(() => null)
          : null;
        if (!active) return;
        liveSession.restore({
          locationToken: saved.locationToken,
          sharing: locationStatus?.sharing === true,
          liveStarted: saved.liveStarted,
          expiresAt: locationStatus?.expiresAt,
          terminatedAt: locationStatus?.terminatedAt,
          terminationReason: locationStatus?.terminationReason,
        });
        setRetainedLastPoint(saved.retentionConsented);
        setPhase('sent');
      })
      .catch((error) => { if (active) setPhase(classifyLoadError(error)); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => load(), [load]);

  // The cancellation countdown follows the server's own deadline.
  useEffect(() => {
    if (phase !== 'sent' || !result?.cancellableUntil) return undefined;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [phase, result?.cancellableUntil]);

  const checkStatus = useCallback(async (requestToken) => {
    if (!requestToken || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setStatusError(null);
    try {
      const latest = await api.getRequestStatus(requestToken);
      setStatus({ ...latest, checkedAt: new Date() });
      if (typeof latest.initialLocationSubmitted === 'boolean') {
        setInitial((current) => mergeInitialLocationStatus(current, latest));
      }
      setResult((current) => (current ? { ...current, cancellableUntil: latest.cancellableUntil } : current));
      if (latest?.cancelled || latest?.status === 'closed') {
        await handleTerminalStatus(latest);
      }
    } catch (error) {
      setStatusError(friendlyRequestError(error, t));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, [t, token]);

  useEffect(() => {
    if (phase !== 'sent' || !result?.cancelToken || status?.cancelled === true || status?.status === 'closed') return undefined;
    const refresh = () => { if (!document.hidden) void checkStatus(result.cancelToken); };
    const timer = setInterval(refresh, STATUS_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [phase, result?.cancelToken, status?.cancelled, status?.status, checkStatus]);

  // One GPS reading, only when the requester taps "Use my current location".
  async function captureCurrentLocation() {
    if (capture.status === 'locating') return;
    setDialog('gps-consent');
  }

  async function collectLocationAfterConsent() {
    const wantsAddressLookup = addressLookupChoice;
    setAddressLookupChoice(false);
    try {
      const decision = await api.recordLocationConsentDecision(token, 'one_time_gps', true);
      if (decision?.recorded !== true || decision?.granted !== true) throw new Error(t('locationConsentNotRecorded'));
    } catch {
      setDialog('consent-error');
      return;
    }
    const captureId = ++captureSequence.current;
    let addressLookupConsented = false;
    const lookupDecision = addressLookupEnabled
      ? await api.recordLocationConsentDecision(token, 'external_address_lookup', wantsAddressLookup).catch(() => null)
      : null;
    addressLookupConsented = addressLookupEnabled && lookupDecision?.recorded === true
      && lookupDecision?.granted === wantsAddressLookup;
    if (wantsAddressLookup && !addressLookupConsented) setLiveMessage(t('addressLookupConsentNotRecorded'));
    setCapture({ status: 'locating', captureId });
    const attempt = await getCurrentPosition();
    if (attempt.status === 'acquired' && attempt.position) {
      setCapture({ status: 'captured', captureId, position: attempt.position, addressLookupConsented,
        addressStatus: addressLookupConsented ? 'waiting' : 'not-consented' });
      return;
    }
    setCapture({ status: 'failed', reason: attempt.status });
    setDialog(attempt.status === 'denied' ? 'blocked' : 'nofix');
  }

  async function submit(event) {
    event.preventDefault();
    if (submissionLock.current || sending) return;
    submissionLock.current = true;
    setSubmitError(null);
    setSending(true);
    const position = capture.status === 'captured' ? capture.position : null;
    try {
      if (locationPolicy?.enabled) {
        const historyDecision = await api.recordLocationConsentDecision(
          token, 'historical_retention', historyChoice, locationPolicy.policyVersion,
        ).catch(() => null);
        if (historyChoice && (historyDecision?.recorded !== true || historyDecision?.granted !== true)) {
          setLiveMessage(t('historyConsentNotRecorded'));
        }
      }
      const accuracy = position && Number.isFinite(position.accuracy) && position.accuracy >= 0 ? Math.round(position.accuracy) : undefined;
      let sent = await api.recordScanEvent(token, {
        bystanderNotes: note.trim() || undefined,
        locationDescription: landmark.trim() || undefined,
        latitude: position?.latitude,
        longitude: position?.longitude,
        accuracyMeters: accuracy,
        deviceCapturedAt: position?.capturedAt,
        initialEstimatedAddress: null,
        ...(locationPolicy?.enabled ? {
          historyPolicyVersion: locationPolicy.policyVersion,
          historyRetentionDays: locationPolicy.retentionDays,
        } : {}),
      });
      if (historyChoice && locationPolicy?.enabled && !sent.historyRetentionConsented && sent.recovered
        && sent.locationShareToken) {
        const applied = await api.consentLocationHistory(
          sent.locationShareToken, locationPolicy.policyVersion, locationPolicy.retentionDays,
        ).catch(() => null);
        if (applied?.consented === true) sent = {
          ...sent, historyRetentionConsented: true, historyPolicyVersion: locationPolicy.policyVersion,
          historyRetentionDays: locationPolicy.retentionDays,
        };
      }
      if (historyChoice && !sent.historyRetentionConsented) setLiveMessage(t('historyConsentNotRecorded'));
      // Submission never starts live sharing; that is a separate choice.
      setResult(sent);
      const locationConfirmed = typeof sent.initialLocationSubmitted === 'boolean';
      setInitial(sent.recovered ? null : position
        ? locationConfirmed
          ? mergeInitialLocationStatus({ shared: sent.initialLocationSubmitted, retained: sent.initialLocationRetained === true,
            latitude: position.latitude, longitude: position.longitude,
            accuracy: accuracy ?? null, capturedAt: position.capturedAt,
            addressStatus: capture.addressLookupConsented ? 'waiting' : 'not-consented' }, sent)
          : { pending: true, accuracy: accuracy ?? null, capturedAt: position.capturedAt }
        : locationConfirmed ? mergeInitialLocationStatus(null, sent) : { shared: false, retained: false });
      if (position && capture.addressLookupConsented && sent.initialLocationSubmitted === false) {
        setCapture((current) => current.captureId === capture.captureId
          ? { ...current, addressStatus: 'not-saved' } : current);
      }
      setStatus(sent.status ? { status: sent.status, cancelled: false, checkedAt: new Date() } : null);
      liveSession.restore({ locationToken: sent.locationShareToken, sharing: false, liveStarted: false });
      setRetainedLastPoint(false);
      setPhase('sent');
      if (canResolveInitialLocationAddress({
        hasCapturedPoint: Boolean(position),
        addressLookupConsented: capture.addressLookupConsented,
        initialLocationSubmitted: sent.initialLocationSubmitted,
        locationShareToken: sent.locationShareToken,
      })) {
        const captureId = capture.captureId;
        setCapture((current) => current.captureId === captureId
          ? { ...current, addressStatus: 'resolving' } : current);
        void api.resolveInitialLocationAddress(sent.locationShareToken).then((addressResult) => {
          if (captureSequence.current !== captureId) return;
          setCapture((current) => current.captureId === captureId ? {
            ...current,
            addressStatus: addressResult?.saved && addressResult?.estimatedAddress ? 'resolved' : 'unavailable',
            resolvedAddress: addressResult?.saved ? addressResult.estimatedAddress : '',
          } : current);
          if (addressResult?.saved && addressResult?.estimatedAddress) {
            setInitial((current) => current?.shared ? { ...current, estimatedAddress: addressResult.estimatedAddress } : current);
          }
        }).catch(() => {
          if (captureSequence.current === captureId) setCapture((current) => current.captureId === captureId
            ? { ...current, addressStatus: 'unavailable', resolvedAddress: '' } : current);
        });
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (sent.recovered) void checkStatus(sent.cancelToken);
    } catch (error) {
      setSubmitError(friendlyRequestError(error, t));
    } finally {
      setSending(false);
      submissionLock.current = false;
    }
  }

  function openStartDialog() {
    setRetainChoice(false);
    setHistoryChoice(false);
    setLiveMessage(null);
    setDialog('start');
  }

  async function confirmStart() {
    setDialog(null);
    const renewFirst = ['stopped', 'ended', 'limit', 'unavailable', 'stopFailed'].includes(live.status);
    const historyConsent = locationPolicy?.enabled && !result?.historyPolicyVersion
      ? { granted: historyChoice, policyVersion: locationPolicy.policyVersion, retentionDays: locationPolicy.retentionDays }
      : null;
    const outcome = await liveSession.start({ retainLastKnown: retainChoice, historyConsent, renewFirst });
    if (['starting', 'active'].includes(outcome.status)) {
      setRetainedLastPoint(retainChoice);
      if (outcome.historyConsented && historyConsent?.granted) {
        setResult((current) => current ? { ...current, historyPolicyVersion: locationPolicy.policyVersion,
          historyRetentionDays: locationPolicy.retentionDays } : current);
      } else if (historyConsent?.granted && !outcome.historyConsented) {
        setLiveMessage(t('historyConsentFailed'));
      }
    }
  }

  async function confirmResume() {
    setDialog(null);
    await liveSession.resume();
  }

  async function confirmStop() {
    setDialog(null);
    await liveSession.stop();
  }

  async function confirmWithdrawLocation() {
    if (!result?.locationShareToken) return;
    try {
      const response = await api.withdrawLocationRetention(result.locationShareToken);
      if (response?.sharing !== false) throw new Error(t('locationConsentNotRecorded'));
      liveSession.dispose();
      liveSession.restore({ locationToken: result.locationShareToken, sharing: false, liveStarted: true });
      setInitial((value) => value ? { ...value, shared: true, retained: false } : value);
      setDialog(null);
      setLiveMessage(t('locationConsentWithdrawn'));
    } catch {
      setDialog(null);
      setLiveMessage(t('locationConsentNotRecorded'));
    }
  }

  async function confirmWithdrawHistory() {
    if (withdrawingHistory || !result?.locationShareToken) return;
    setWithdrawingHistory(true);
    try {
      const response = await api.withdrawLocationHistoryConsent(result.locationShareToken, result.cancelToken);
      if (response?.withdrawn !== true) throw new Error('The server did not confirm withdrawal.');
      setDialog(null);
      setResult((current) => current ? { ...current, historyPolicyVersion: null, historyRetentionDays: null } : current);
      setLiveMessage(t('historyConsentWithdrawn'));
      if (status?.cancelled || status?.status === 'closed') {
        await api.clearPublicRequest(token, result.cancelToken).catch(() => {});
        resetToForm(status?.cancelled ? t('previousCancelled') : t('previousClosed'));
      }
    } catch {
      setDialog(null);
      setLiveMessage(t('historyConsentFailed'));
    } finally {
      setWithdrawingHistory(false);
    }
  }

  async function confirmCancel() {
    if (cancelling || !result?.cancelToken) return;
    setCancelling(true);
    setCancelMessage(null);
    try {
      const response = await api.cancelScan(result.cancelToken, {
        historyPolicyVersion: result.historyPolicyVersion || null,
      });
      setDialog(null);
      if (response?.cancelled) {
        await handleTerminalStatus({ ...(status || {}), status: status?.status || 'new', cancelled: true });
      } else {
        setResult((current) => ({ ...current, cancellableUntil: null }));
        setCancelMessage(t('cannotCancel'));
      }
    } catch (error) {
      setDialog(null);
      setCancelMessage(friendlyRequestError(error, t));
    } finally {
      setCancelling(false);
    }
  }

  function declineOneTimeLocation() {
    setDialog(null);
    setAddressLookupChoice(false);
    void api.recordLocationConsentDecision(token, 'one_time_gps', false).catch(() => {});
    if (addressLookupEnabled) void api.recordLocationConsentDecision(token, 'external_address_lookup', false).catch(() => {});
  }

  function declineLiveLocation() {
    setDialog(null);
    void api.recordLocationConsentDecision(token, 'live_location', false).catch(() => {});
  }

  const cancelRetentionCopy = result?.historyPolicyVersion
    ? t('cancelWithHistoryNotice', { days: result.historyRetentionDays })
    : t('cancelWithoutHistoryNotice');
  const stopRetentionCopy = result?.historyPolicyVersion
    ? t('liveStoppedHistoryNotice', { days: result.historyRetentionDays })
    : retainedLastPoint ? t('liveStoppedKept') : t('liveStoppedNotKept');

  const dialogs = (
    <>
      <Dialog open={dialog === 'start'} tone="blue" art="live" title={t('dlgStartTitle')}
        confirmLabel={t('dlgStartConfirm')} onConfirm={confirmStart} cancelLabel={t('notNow')} onCancel={declineLiveLocation}>
        <p>{t('dlgStartBody')}</p>
        <details className="disclosure">
          <summary>{t('showLocationPrivacy')}</summary>
          <ul className="dialog__points">
            <li><Icon name="check" size={18} /> {t('dlgStartPoint1')}</li>
            <li><Icon name="check" size={18} /> {t('dlgStartPoint2')}</li>
          </ul>
        </details>
        <label className="dialog__choice">
          <input type="checkbox" checked={retainChoice} onChange={(event) => setRetainChoice(event.target.checked)} />
          <span>{t('dlgRetainLabel')}</span>
        </label>
        {locationPolicy?.enabled && !result?.historyPolicyVersion && (
          <>
            <label className="dialog__choice">
              <input type="checkbox" checked={historyChoice} onChange={(event) => setHistoryChoice(event.target.checked)} />
              <span>{t('dlgHistoryLabel', { days: locationPolicy.retentionDays, version: locationPolicy.policyVersion })}</span>
            </label>
            <details className="disclosure">
              <summary>{t('showHistoryPrivacy')}</summary>
              <p>{t('historyRetentionDetails', { days: locationPolicy.retentionDays })}</p>
            </details>
          </>
        )}
        <a className="dialog__link" href="/privacy" target="_blank" rel="noopener noreferrer">{t('privacyPolicy')}</a>
      </Dialog>
      <Dialog open={dialog === 'resume'} tone="blue" art="live" title={t('dlgResumeTitle')}
        confirmLabel={t('dlgResumeConfirm')} onConfirm={confirmResume} cancelLabel={t('notNow')} onCancel={() => setDialog(null)}>
        <p>{t('dlgResumeBody')}</p>
      </Dialog>
      <Dialog open={dialog === 'stop'} tone="grey" art="stop" title={t('dlgStopTitle')}
        confirmLabel={t('stopSharing')} onConfirm={confirmStop} cancelLabel={t('keepSharing')} onCancel={() => setDialog(null)}>
        <p>{t('dlgStopBody')} {stopRetentionCopy}</p>
      </Dialog>
      <Dialog open={dialog === 'gps-consent'} tone="blue" art="live" title={t('oneTimeLocationConsentTitle')}
        confirmLabel={t('useMyLocation')} onConfirm={() => { setDialog(null); void collectLocationAfterConsent(); }}
        cancelLabel={t('continueWithout')} onCancel={declineOneTimeLocation}>
        <p>{t('oneTimeLocationConsentShort')}</p>
        {addressLookupEnabled ? <label className="dialog__choice">
          <input type="checkbox" checked={addressLookupChoice} onChange={(event) => setAddressLookupChoice(event.target.checked)} />
          <span>{t('externalAddressLookupChoice')}</span>
        </label> : <p className="dialog__choice-note">{t('externalAddressLookupUnavailable')}</p>}
        <details className="disclosure">
          <summary>{t('showLocationPrivacy')}</summary>
          <p>{locationPolicy?.enabled
            ? t('locationPrivacyDetailsEnabled', { days: locationPolicy.retentionDays })
            : t('locationPrivacyDetails')}</p>
          {addressLookupEnabled && <p>{t('addressLookupPrivacyDetails')}</p>}
        </details>
      </Dialog>
      <Dialog open={dialog === 'consent-error'} tone="yellow" art="blocked" title={t('oneTimeLocationConsentTitle')}
        confirmLabel={t('tryAgain')} onConfirm={() => { setDialog(null); setTimeout(() => setDialog('gps-consent'), 0); }}
        cancelLabel={t('continueWithout')} onCancel={() => setDialog(null)}>
        <p>{t('locationConsentNotRecorded')}</p>
      </Dialog>
      <Dialog open={dialog === 'withdraw-location'} tone="yellow" art="stop" destructive
        title={t('locationConsentWithdrawalTitle')} confirmLabel={t('removeTemporaryLocation')}
        onConfirm={confirmWithdrawLocation} cancelLabel={t('notNow')} onCancel={() => setDialog(null)}>
        <p>{t('locationConsentWithdrawalBody')}</p>
      </Dialog>
      <Dialog open={dialog === 'history-withdraw'} tone="yellow" art="stop" destructive busy={withdrawingHistory}
        title={t('historyWithdrawalTitle')} confirmLabel={withdrawingHistory ? t('working') : t('withdrawHistoryConsent')}
        onConfirm={confirmWithdrawHistory} cancelLabel={t('notNow')} onCancel={() => setDialog(null)}>
        <p>{t('historyWithdrawalBody')}</p>
      </Dialog>
      <Dialog open={dialog === 'cancel'} tone="yellow" art="cancel" destructive busy={cancelling} title={t('dlgCancelTitle')}
        confirmLabel={cancelling ? t('cancelling') : t('dlgCancelConfirm')} onConfirm={confirmCancel} cancelLabel={t('keepRequest')} onCancel={() => setDialog(null)}>
        <p>{t('dlgCancelBody')} {cancelRetentionCopy}</p>
      </Dialog>
      <Dialog open={dialog === 'blocked'} tone="red" art="blocked" title={t('dlgBlockedTitle')}
        confirmLabel={t('tryAgain')} onConfirm={() => { setDialog(null); void captureCurrentLocation(); }}
        cancelLabel={t('continueWithout')} onCancel={() => { setDialog(null); setCapture({ status: 'idle' }); }}>
        <p>{t('dlgBlockedBody')}</p>
      </Dialog>
      <Dialog open={dialog === 'nofix'} tone="red" art="blocked" title={t('dlgNoFixTitle')}
        confirmLabel={t('tryAgain')} onConfirm={() => { setDialog(null); void captureCurrentLocation(); }}
        cancelLabel={t('continueWithout')} onCancel={() => { setDialog(null); setCapture({ status: 'idle' }); }}>
        <p>{capture.reason ? t(`location_${capture.reason}`) : t('location_unavailable')} {t('locationOptional')}</p>
      </Dialog>
    </>
  );

  if (phase === 'loading') {
    return (
      <PageLayout protectFlow>
        <section className="state-panel" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <h1>{t('loadingTitle')}</h1>
          <p>{t('loadingBody')}</p>
        </section>
        <CallActions showBarangay={false} compact />
      </PageLayout>
    );
  }

  if (['invalid', 'invalidLink', 'busy', 'network'].includes(phase)) {
    const copy = {
      invalid: [t('invalidTitle'), t('invalidBody'), 'danger'],
      invalidLink: [t('invalidLinkTitle'), t('invalidLinkBody'), 'danger'],
      busy: [t('busyTitle'), t('busyBody'), 'warning'],
      network: [t('networkTitle'), t('networkBody'), 'warning'],
    }[phase];
    return (
      <PageLayout protectFlow>
        <h1 className="page-title">{copy[0]}</h1>
        <Notice tone={copy[2]} role="alert">
          <p>{copy[1]}</p>
          <p>{t('invalidRecovery')}</p>
        </Notice>
        {(phase === 'network' || phase === 'busy') && (
          <button type="button" className="button button--primary" onClick={load}>
            <Icon name="refresh" /> {t('tryAgain')}
          </button>
        )}
        <CallActions showBarangay={false} compact />
      </PageLayout>
    );
  }

  const barangay = card?.barangayName ? formatBarangay(card.barangayName) : null;
  const contacts = card?.contacts || [];

  if (phase === 'sent') {
    const stage = status?.cancelled ? 'cancelled' : status?.status;
    const deadline = result?.cancellableUntil ? Date.parse(result.cancellableUntil) : NaN;
    const secondsLeft = Number.isFinite(deadline) ? Math.ceil((deadline - clock) / 1000) : 0;
    const open = !status?.cancelled && stage !== 'closed';
    const canCancel = open && Boolean(result?.cancelToken) && secondsLeft > 0;
    const cancelEnded = open && Number.isFinite(deadline) && secondsLeft <= 0;
    const terminalRequest = status?.cancelled === true || status?.status === 'closed';
    return (
      <PageLayout protectFlow>
        <section className="received" role="status">
          <span className="received__art" aria-hidden="true">
            <svg width="48" height="48" viewBox="0 0 64 64"><path d="M32 54S12 42 12 26a11 11 0 0120-6.3A11 11 0 0152 26c0 16-20 28-20 28z" fill="#FFFFFF" stroke="#5BA83A" strokeWidth="3" strokeLinejoin="round" /><path d="M23 31l6 6 12-13" fill="none" stroke="#286C35" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
          <h1 className="received__title">{t('receivedTitle')}</h1>
          <p className="received__body">{result?.recovered ? t('recoveredBody') : result?.joined ? t('joinedBody') : t('receivedBody')}</p>
        </section>

        <section className="card card--tight" aria-labelledby="status-heading" aria-live="polite">
          <div className="card-head">
            <h2 id="status-heading" className="card-eyebrow">{t('statusLabel')}</h2>
            <button type="button" className="chip-button" onClick={() => checkStatus(result?.cancelToken)} disabled={checking}>
              <Icon name="refresh" size={18} /> {checking ? t('refreshing') : t('refresh')}
            </button>
          </div>
          {stage ? (
            <>
              <div className="status-line">
                <span className={`stage stage--${stage}`}>{t(`stage_${stage}`)}</span>
                {status?.checkedAt && <span className="helper-text">{t('checkedAt', { time: formatTime(status.checkedAt) })}</span>}
              </div>
              <p className="helper-text">{t(`stageHint_${stage}`)}</p>
            </>
          ) : <p className="helper-text">{statusError ? t('statusUnavailable') : t('checkingStatus')}</p>}
          {statusError && <p className="error-text" role="alert">{statusError}</p>}
        </section>

        {!terminalRequest && <LocationPanel
          initial={initial}
          landmark={landmark}
          live={live}
          retainedLastPoint={retainedLastPoint}
          onStart={openStartDialog}
          onResume={() => setDialog('resume')}
          onStop={() => setDialog('stop')}
          onRetryStop={() => void liveSession.stop()}
        />}
        {result?.historyPolicyVersion && <section className="card card--tight">
          <p className="helper-text">{t('historyConsentActive', { days: result.historyRetentionDays, version: result.historyPolicyVersion })}</p>
          <button type="button" className="button button--danger-outline" onClick={() => setDialog('history-withdraw')}>
            {t('withdrawHistoryConsent')}
          </button>
        </section>}
        {!terminalRequest && (initial?.shared || ['active', 'stale', 'paused', 'starting', 'stopFailed'].includes(live.status)) && (
          <section className="card card--tight">
            <button type="button" className="button button--danger-outline" onClick={() => setDialog('withdraw-location')}>
              {t('removeTemporaryLocation')}
            </button>
          </section>
        )}
        {liveMessage && <Notice tone="warning" role="status"><p>{liveMessage}</p></Notice>}

        {canCancel && (
          <section className="card card--tight cancel-row">
            <p className="helper-text">{t('sentByMistake')}</p>
            <button type="button" className="button button--danger-outline" onClick={() => setDialog('cancel')} disabled={cancelling}>
              {t('cancelRequest', { time: countdown(secondsLeft) })}
            </button>
          </section>
        )}
        {!canCancel && cancelEnded && !cancelMessage && <Notice tone="warning" title={t('cancelExpired')} />}
        {cancelMessage && <Notice tone="warning" title={cancelMessage} role="alert" />}

        <CallActions contacts={contacts} barangayInfo={card} compact />
        {dialogs}
      </PageLayout>
    );
  }

  return (
    <PageLayout protectFlow>
      <section className="card card--tight id-card" aria-label={t('cardDetails')}>
        <span className="id-card__check" aria-hidden="true"><Icon name="check" size={26} /></span>
        <div>
          <p className="id-card__meta">{t('validCard')}{barangay ? ` · ${barangay}` : ''}</p>
          {card?.displayName && <p className="id-card__name"><span className="visually-hidden">{t('recipient')}: </span>{card.displayName}</p>}
        </div>
      </section>
      {card?.assistanceInstructions && (
        <details className="how-to-help" open>
          <summary>{t('howToHelp')}</summary>
          <p>{card.assistanceInstructions}</p>
        </details>
      )}
      {terminalNotice && <Notice tone="info" live><p>{terminalNotice}</p></Notice>}

      <h1 className="page-title page-title--form">{t('requestTitle')}</h1>

      <form className="request-form" onSubmit={submit} noValidate>
        <section className="card card--tight" aria-labelledby="where-heading">
          <h2 id="where-heading" className="card-title">{t('whereTitle')}</h2>
          <div aria-live="polite">
            {capture.status === 'captured' ? (
              <div className="captured" role="status">
                <span className="captured__icon" aria-hidden="true"><Icon name="location" size={22} /></span>
                <span className="captured__text">
                  <span className="captured__title">{t('locationCaptured')}</span>
                  <span className="captured__meta">{Number.isFinite(capture.position.accuracy)
                    ? t('capturedMeta', { m: Math.round(capture.position.accuracy), time: formatTime(capture.position.capturedAt) })
                    : t('capturedTime', { time: formatTime(capture.position.capturedAt) })}</span>
                  {capture.resolvedAddress && <>
                    <span className="captured__meta">{t('estimatedAddressSaved', { address: capture.resolvedAddress })}</span>
                    <a className="captured__meta" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
                      {t('locAddressAttribution')}
                    </a>
                  </>}
                  {!capture.resolvedAddress && capture.addressLookupConsented && (
                    <span className="captured__meta">{t(capture.addressStatus === 'unavailable'
                      ? 'addressLookupUnavailable'
                      : capture.addressStatus === 'not-saved' ? 'addressLookupLocationNotSaved'
                        : 'addressLookupAfterSubmission')}</span>
                  )}
                  {!capture.addressLookupConsented && <span className="captured__meta">{t('addressLookupNotChosen')}</span>}
                  {!capture.resolvedAddress && <span className="captured__meta">{t('coordinatesFallback', {
                    coords: formatLocationCoordinates(capture.position.latitude, capture.position.longitude),
                  })}</span>}
                </span>
                <button type="button" className="captured__remove" onClick={() => { captureSequence.current += 1; setCapture({ status: 'idle' }); }} aria-label={t('removeLocationLabel')}>
                  {t('removeLocation')}
                </button>
              </div>
            ) : (
              <button type="button" className="button button--secondary" onClick={captureCurrentLocation}
                disabled={capture.status === 'locating'} aria-busy={capture.status === 'locating' || undefined}>
                <Icon name="crosshair" size={22} /> {capture.status === 'locating' ? t('gettingLocation') : t('useMyLocation')}
              </button>
            )}
          </div>
          <p className="helper-text helper-text--small">{t('oneTimeNote')} {t('oneTimeRetention')}</p>
          <div className="field">
            <label htmlFor="landmark" className="field-label field-label--small">{t('landmarkLabel')} <span className="field-optional">{t('optional')}</span></label>
            <input id="landmark" className="input" value={landmark} maxLength={LANDMARK_LIMIT} autoComplete="off"
              placeholder={t('landmarkPlaceholder')} onChange={(event) => setLandmark(event.target.value)} />
          </div>
          {locationPolicy?.enabled && (
            <>
              <label className="dialog__choice location-history-choice">
                <input type="checkbox" checked={historyChoice} onChange={(event) => setHistoryChoice(event.target.checked)} />
                <span>{t('dlgHistoryLabel', { days: locationPolicy.retentionDays, version: locationPolicy.policyVersion })}</span>
              </label>
              <details className="disclosure">
                <summary>{t('showHistoryPrivacy')}</summary>
                <p>{t('historyRetentionDetails', { days: locationPolicy.retentionDays })}</p>
              </details>
            </>
          )}
          <details className="disclosure">
            <summary>{t('howLocationUsed')}</summary>
            <ul>
              <li>{t('locDetailWho')}</li>
              <li>{t('locDetailWhat')}</li>
              <li>{t('locDetailLive')}</li>
              <li>{locationPolicy?.enabled
                ? t('locDetailHistoryEnabled', { days: locationPolicy.retentionDays })
                : t('locDetailHistory')}</li>
            </ul>
            <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('privacyPolicy')}</a>
          </details>
        </section>

        {noteOpen ? (
          <section className="card card--tight">
            <div className="field">
              <label htmlFor="note" className="field-label field-label--small">{t('noteLabel')} <span className="field-optional">{t('optional')}</span></label>
              <textarea id="note" ref={noteField} className="input input--textarea" rows={3} value={note} maxLength={NOTE_LIMIT}
                placeholder={t('notePlaceholder')} aria-describedby="note-hint" onChange={(event) => setNote(event.target.value)} />
              <p id="note-hint" className="helper-text helper-text--small">{t('noteHint')} <span className="char-count">{t('charCount', { n: note.length, max: NOTE_LIMIT })}</span></p>
            </div>
          </section>
        ) : (
          <button type="button" className="add-note" aria-expanded="false"
            onClick={() => { setNoteOpen(true); setTimeout(() => noteField.current?.focus(), 0); }}>
            <span className="add-note__plus" aria-hidden="true"><Icon name="plus" size={18} /></span>
            {t('addNote')} <span className="field-optional">{t('optional')}</span>
          </button>
        )}

        {submitError && (
          <Notice tone="danger" title={t('submitFailed')} role="alert">
            <p>{submitError}</p>
            <p>{t('submitRetry')}</p>
          </Notice>
        )}

        <button type="submit" className="button button--primary button--large" disabled={sending} aria-busy={sending || undefined}>
          <Icon name="heart" /> {sending ? t('sending') : t('sendRequest')}
        </button>
        <p className="helper-text helper-text--small helper-text--center">{t('locationOptional')}</p>
      </form>

      <CallActions contacts={contacts} barangayInfo={card} compact />
      {dialogs}
    </PageLayout>
  );
}

// Names may be stored as "206, Tondo" or already as "Barangay 206, Tondo".
function formatBarangay(name) {
  return /^(brgy\.?|barangay)\b/i.test(name) ? name : `Barangay ${name}`;
}
