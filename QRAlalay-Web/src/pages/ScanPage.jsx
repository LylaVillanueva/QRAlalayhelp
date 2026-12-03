import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../services/api';
import { getCurrentPosition, watchCurrentPosition } from '../services/geolocation';
import { friendlyRequestError } from '../services/requestErrors';
import { useI18n } from '../i18n.jsx';
import PageLayout from '../components/PageLayout.jsx';
import CallActions from '../components/CallActions.jsx';
import Notice from '../components/Notice.jsx';
import Icon from '../components/Icon.jsx';

const NOTE_LIMIT = 1000;      // submit-assistance-request: publicNote max length
const LANDMARK_LIMIT = 500;   // submit-assistance-request: locationDescription max length

// Turns an Edge Function failure into a page state. 404 means the card is not
// active (revoked, replaced or unknown); anything without an HTTP status is a
// connection problem the visitor can retry.
function classifyLoadError(error) {
  if (error?.status === 404 || error?.code === 'QR_NOT_ACTIVE') return 'invalid';
  if (error?.status === 400) return 'invalidLink';
  if (error?.status === 429) return 'busy';
  return 'network';
}

export default function ScanPage({ token }) {
  const { t } = useI18n();
  const [phase, setPhase] = useState('loading'); // loading | ready | invalid | invalidLink | busy | network | sent | cancelled
  const [card, setCard] = useState(null);
  const [landmark, setLandmark] = useState('');
  const [note, setNote] = useState('');
  const [shareLocation, setShareLocation] = useState(false);
  const [historyRetentionConsent, setHistoryRetentionConsent] = useState(false);
  const [locationPolicy, setLocationPolicy] = useState(null);
  const [submitStep, setSubmitStep] = useState(null); // null | locating | sending
  const [submitError, setSubmitError] = useState(null);
  const [locationAttempt, setLocationAttempt] = useState(null);
  const [result, setResult] = useState(null);
  const [terminalNotice, setTerminalNotice] = useState(null);
  const [location, setLocation] = useState(null); // { shared, accuracy } | { shared: false, denied }
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [checking, setChecking] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [cancelling, setCancelling] = useState(false);
  const [cancelMessage, setCancelMessage] = useState(null);
  const [locationActionMessage, setLocationActionMessage] = useState(null);
  const submissionLock = useRef(false);
  const checkingRef = useRef(false);
  const requestForm = useRef(null);
  const [locationShareState, setLocationShareState] = useState('off'); // off | active | paused | stale | stopped | unavailable
  const locationWatcher = useRef(null);
  const lastLocationUpdate = useRef(0);
  const locationHeartbeat = useRef(null);
  const locationShareStateRef = useRef('off');
  const locationTokenRef = useRef(null);

  locationShareStateRef.current = locationShareState;
  locationTokenRef.current = result?.locationShareToken || null;

  function clearLocationWatcher() {
    locationWatcher.current?.();
    locationWatcher.current = null;
    if (locationHeartbeat.current) clearInterval(locationHeartbeat.current);
    locationHeartbeat.current = null;
    lastLocationUpdate.current = 0;
  }

  function startHeartbeat(locationToken) {
    if (!locationToken) return;
    if (locationHeartbeat.current) clearInterval(locationHeartbeat.current);
    locationHeartbeat.current = setInterval(async () => {
      if (lastLocationUpdate.current && Date.now() - lastLocationUpdate.current > 120000) setLocationShareState('stale');
      try {
        const latest = await api.checkLocationShare(locationToken);
        if (!latest?.sharing) {
          clearLocationWatcher(); setLocationShareState('stopped');
          setCancelMessage('Location sharing has ended. QRAlalay is no longer receiving your location updates.');
        }
      } catch { setLocationShareState('stale'); }
    }, 20000);
  }

  function watchLocation(locationToken) {
    if (!locationToken || locationWatcher.current) return;
    locationWatcher.current = watchCurrentPosition(async (position) => {
      const now = Date.now();
      if (now - lastLocationUpdate.current < 15000) return;
      lastLocationUpdate.current = now;
      try {
        const updated = await api.updateLocationShare(locationToken, position);
        if (!updated?.sharing) {
          clearLocationWatcher();
          setLocationShareState('stopped');
          setCancelMessage('Location sharing has ended. QRAlalay is no longer receiving your location updates.');
          return;
        }
        setLocation({ shared: true, accuracy: Number.isFinite(position.accuracy) ? Math.round(position.accuracy) : null, updatedAt: new Date() });
        setLocationShareState('active');
      } catch { setLocationShareState('stale'); }
    }, (error) => {
      clearLocationWatcher();
      if (error?.code === 1) {
        void api.stopLocationShare(locationToken).catch(() => {});
        setLocationShareState('unavailable');
      } else {
        setLocationShareState(document.hidden ? 'paused' : 'stale');
      }
    });
  }

  async function startLocationSharing({ request = result, initialPosition = null, renewed = false } = {}) {
    if (!request?.locationShareToken || !request?.cancelToken) return;
    if (locationWatcher.current && locationShareStateRef.current !== 'stale' && locationShareStateRef.current !== 'unavailable') return;
    if (locationWatcher.current) clearLocationWatcher();
    setCancelMessage(null);
    try {
      let locationToken = request.locationShareToken;
      let didRenew = false;
      if (renewed || locationShareStateRef.current === 'stopped') {
        const rotated = await api.renewLocationShare(token, request.cancelToken);
        if (!rotated?.sharing || !rotated.locationToken) { setLocationShareState('stopped'); return; }
        locationToken = rotated.locationToken;
        didRenew = true;
        setResult((current) => (current ? { ...current, locationShareToken: locationToken } : current));
      }
      let started = await api.startLocationShare(locationToken, { retainLastKnown: true });
      if (!started?.sharing && !didRenew) {
        const rotated = await api.renewLocationShare(token, request.cancelToken);
        if (!rotated?.sharing || !rotated.locationToken) { setLocationShareState('stopped'); return; }
        locationToken = rotated.locationToken;
        setResult((current) => (current ? { ...current, locationShareToken: locationToken } : current));
        started = await api.startLocationShare(locationToken, { retainLastKnown: true });
      }
      if (!started?.sharing) { setLocationShareState('stopped'); return; }
      setResult((current) => (current ? { ...current, retentionConsented: true } : current));
      setLocationShareState('active');
      startHeartbeat(locationToken);
      if (initialPosition?.shared && initialPosition.latitude != null && initialPosition.longitude != null) {
        const update = await api.updateLocationShare(locationToken, initialPosition);
        if (!update?.sharing) { clearLocationWatcher(); setLocationShareState('stopped'); return; }
        lastLocationUpdate.current = Date.now();
        setLocation({ shared: true, accuracy: Number.isFinite(initialPosition.accuracy) ? Math.round(initialPosition.accuracy) : null, updatedAt: new Date() });
      }
      watchLocation(locationToken);
    } catch {
      clearLocationWatcher();
      setLocationShareState('unavailable');
    }
  }

  async function stopLocationSharing() {
    const locationToken = locationTokenRef.current || result?.locationShareToken;
    if (!locationToken) return;
    clearLocationWatcher();
    setLocationActionMessage(null);
    setCancelMessage(null);
    try {
      const response = await api.stopLocationShare(locationToken);
      if (!response?.ok) throw new Error('The server did not confirm that sharing stopped.');
      setLocationShareState('stopped');
      setLocationActionMessage(result?.historyPolicyVersion
        ? `Live location sharing has stopped. Your last shared location may be retained as part of the assistance record for authorized assistance, documentation and auditing under the consented policy, for up to ${result.historyRetentionDays} days. No new coordinates will be sent.`
        : result?.retentionConsented
          ? 'Live location sharing has stopped. Your last shared location may be retained as part of the assistance record for authorized assistance, documentation and auditing. Under the current configuration, it is visible only until the original 30-minute session expires; longer historical retention is not enabled.'
          : 'Location sharing stopped. This page will send no more coordinates.');
    } catch {
      setLocationShareState('stale');
      setLocationActionMessage(null);
      setCancelMessage('Stop was not confirmed. Updates may continue until the 30-minute session expires; check your connection and try again.');
    }
  }

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && ['active', 'stale'].includes(locationShareStateRef.current)) {
        clearLocationWatcher();
        setLocationShareState('paused');
      } else if (!document.hidden && locationShareStateRef.current === 'paused') {
        const activeToken = locationTokenRef.current;
        if (!activeToken) { setLocationShareState('stopped'); return; }
        setLocationShareState('active');
        startHeartbeat(activeToken);
        watchLocation(activeToken);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => { document.removeEventListener('visibilitychange', onVisibility); clearLocationWatcher(); };
  }, []);

  const load = useCallback(() => {
    let active = true;
    setPhase('loading');
    setStatus(null);
    setStatusError(null);
    setResult(null);
    setTerminalNotice(null);
    setLocationPolicy(null);
    setHistoryRetentionConsent(false);
    api.getPublicQrView(token)
      .then(async (data) => {
        if (!active) return;
        if (data && data.active === false) { setPhase('invalid'); return; }
        setCard(data || {});
        const policy = await api.getLocationRetentionPolicy().catch(() => null);
        if (!active) return;
        setLocationPolicy(policy);
        const savedRequest = await api.getSavedPublicRequest(token);
        if (savedRequest?.requestToken) {
          let latest;
          try {
            latest = await api.getRequestStatus(savedRequest.requestToken);
          } catch (error) {
            if (!active) return;
            setResult({
              joined: false,
              recovered: true,
              cancelToken: savedRequest.requestToken,
              cancellableUntil: null,
              locationShareToken: savedRequest.locationToken,
              retentionConsented: savedRequest.retentionConsented,
              historyPolicyVersion: savedRequest.historyPolicyVersion,
              historyRetentionDays: savedRequest.historyRetentionDays,
            });
            setStatusError(friendlyRequestError(error, t));
            setPhase('sent');
            return;
          }
          if (latest?.cancelled || latest?.status === 'closed') {
            await api.clearPublicRequest(token, savedRequest.requestToken).catch(() => {});
            if (!active) return;
            clearLocationWatcher();
            setResult(null);
            setStatus(null);
            setLocation(null);
            setLocationShareState('off');
            setNote('');
            setLandmark('');
            setShareLocation(false);
            setHistoryRetentionConsent(false);
            setTerminalNotice(latest.cancelled
              ? 'Your previous assistance request was cancelled. You can submit a new request if there is another legitimate assistance need.'
              : 'The previous assistance case is closed. You can submit a new request if another situation needs assistance.');
            setPhase('ready');
            return;
          }
          setResult({
            joined: false,
            recovered: true,
            cancelToken: savedRequest.requestToken,
            cancellableUntil: latest.cancellableUntil,
            locationShareToken: savedRequest.locationToken,
            retentionConsented: savedRequest.retentionConsented,
            historyPolicyVersion: savedRequest.historyPolicyVersion,
            historyRetentionDays: savedRequest.historyRetentionDays,
          });
          setStatus({ ...latest, checkedAt: new Date() });
          if (savedRequest.locationToken) {
            const locationStatus = await api.checkLocationShare(savedRequest.locationToken).catch(() => null);
            if (active) setLocationShareState(locationStatus?.sharing ? 'paused'
              : savedRequest.retentionConsented ? 'stopped' : 'off');
          }
          if (!active) return;
          setPhase('sent');
          return;
        }
        setPhase('ready');
      })
      .catch((error) => { if (active) setPhase(classifyLoadError(error)); });
    return () => { active = false; };
  }, [token]);

  useEffect(() => load(), [load]);

  // Countdown for cancelling a mistaken request.
  useEffect(() => {
    if (phase !== 'sent' || !result?.cancellableUntil || !result?.cancelToken) { setSecondsLeft(0); return undefined; }
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((new Date(result.cancellableUntil).getTime() - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [phase, result]);

  const checkStatus = useCallback(async (requestToken) => {
    if (!requestToken || checkingRef.current) return;
    checkingRef.current = true;
    setChecking(true);
    setStatusError(null);
    try {
      const latest = await api.getRequestStatus(requestToken);
      setStatus({ ...latest, checkedAt: new Date() });
      setResult((current) => current ? { ...current, cancellableUntil: latest.cancellableUntil } : current);
      if (latest?.cancelled || latest?.status === 'closed') {
        clearLocationWatcher();
        await api.clearPublicRequest(token, requestToken).catch(() => {});
        setResult(null);
        setStatus(null);
        setLocation(null);
        setLocationShareState('off');
        setLocationActionMessage(null);
        setNote('');
        setLandmark('');
        setShareLocation(false);
        setTerminalNotice(latest.cancelled
          ? 'Your previous assistance request was cancelled. You can submit a new request if there is another legitimate assistance need.'
          : 'The previous assistance case is closed. You can submit a new request if another situation needs assistance.');
        setPhase('ready');
      }
    } catch (error) {
      setStatusError(friendlyRequestError(error, t));
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  }, [t, token]);

  useEffect(() => {
    if (phase !== 'sent' || !result?.cancelToken || status?.cancelled || status?.status === 'closed') return undefined;
    const refreshStatus = () => { if (!document.hidden) void checkStatus(result.cancelToken); };
    refreshStatus();
    const timer = setInterval(refreshStatus, 20000);
    document.addEventListener('visibilitychange', refreshStatus);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refreshStatus); };
  }, [phase, result?.cancelToken, status?.cancelled, status?.status, checkStatus]);

  async function sendRequest(position, sharingConsent) {
    setSubmitError(null);
    setSubmitStep('sending');
    try {
      const safeAccuracy = position && Number.isFinite(position.accuracy) && position.accuracy >= 0 ? Math.round(position.accuracy) : undefined;
      const sent = await api.recordScanEvent(token, {
        bystanderNotes: note.trim() || undefined,
        locationDescription: landmark.trim() || undefined,
        latitude: position?.latitude,
        longitude: position?.longitude,
        accuracyMeters: safeAccuracy,
      });
      let historyConsentRecorded = false;
      if (sharingConsent && historyRetentionConsent && locationPolicy?.enabled && sent.locationShareToken) {
        try {
          const consent = await api.consentLocationHistory(
            sent.locationShareToken, locationPolicy.policyVersion, locationPolicy.retentionDays,
          );
          historyConsentRecorded = consent?.consented === true;
          if (!historyConsentRecorded) setLocationActionMessage('The backend did not confirm historical location consent. Live sharing can continue under the temporary session only.');
        } catch {
          setLocationActionMessage('Historical location consent could not be recorded. Live sharing can continue under the temporary session only.');
        }
      }
      const sentWithHistory = {
        ...sent,
        historyPolicyVersion: historyConsentRecorded ? locationPolicy.policyVersion : null,
        historyRetentionDays: historyConsentRecorded ? locationPolicy.retentionDays : null,
      };
      setResult(sentWithHistory);
      setLocation(position
        ? { shared: true, latitude: position.latitude, longitude: position.longitude, accuracy: safeAccuracy ?? null }
        : { shared: false, denied: locationAttempt === 'denied', reason: locationAttempt });
      setPhase('sent');
      if (sharingConsent && position && sent.locationShareToken) {
        setLocationShareState('active');
        void startLocationSharing({ request: sentWithHistory, initialPosition: { ...position, shared: true } });
      } else {
        setLocationShareState('off');
      }
      setLocationAttempt(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setSubmitError(friendlyRequestError(error, t));
    } finally {
      setSubmitStep(null);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (submissionLock.current || submitStep) return;
    submissionLock.current = true;
    setSubmitError(null);
    try {
      if (!shareLocation) { await sendRequest(null, false); return; }
      if (!locationPolicy) {
        setSubmitError('The location retention policy could not be verified. You can continue without sharing your location.');
        return;
      }
      setSubmitStep('locating');
      setLocationAttempt('requesting');
      const attempt = await getCurrentPosition();
      if (attempt.status !== 'acquired' || !attempt.position) {
        setLocationAttempt(attempt.status);
        setSubmitStep(null);
        return;
      }
      setLocationAttempt('acquired');
      await sendRequest(attempt.position, true);
    } finally {
      submissionLock.current = false;
    }
  }

  function continueWithoutLocation() {
    if (submissionLock.current) return;
    submissionLock.current = true;
    void sendRequest(null, false).finally(() => { submissionLock.current = false; });
  }

  async function cancel() {
    if (cancelling || !result?.cancelToken) return;
    if (!window.confirm('Cancel this assistance request? The barangay may already have been notified.')) return;
    setCancelling(true);
    setCancelMessage(null);
    try {
      const response = await api.cancelScan(result.cancelToken);
      if (response?.cancelled) {
        clearLocationWatcher();
        setResult(null);
        setStatus(null);
        setStatusError(null);
        setLocation(null);
        setLocationShareState('off');
        setLocationActionMessage(null);
        setNote('');
        setLandmark('');
        setShareLocation(false);
        setTerminalNotice('Your assistance request was cancelled. The case may remain active if another requester is still involved. You can submit a new request if another situation needs assistance.');
        setPhase('ready');
      }
      else {
        setResult((current) => ({ ...current, cancellableUntil: null }));
        setCancelMessage(t('cannotCancel'));
      }
    } catch (error) {
      setCancelMessage(friendlyRequestError(error, t));
    } finally {
      setCancelling(false);
    }
  }

  if (phase === 'loading') {
    return (
      <PageLayout protectFlow>
        <section className="state-panel" aria-live="polite">
          <span className="spinner" aria-hidden="true" />
          <h1>{t('loadingTitle')}</h1>
          <p>{t('loadingBody')}</p>
        </section>
        <CallActions showBarangay={false} />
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
        <CallActions showBarangay={false} />
      </PageLayout>
    );
  }

  if (phase === 'cancelled') {
    return (
      <PageLayout protectFlow>
        <h1 className="page-title">{t('cancelledTitle')}</h1>
        <Notice tone="info" live><p>{t('cancelledBody')}</p></Notice>
        <CallActions contacts={card?.contacts || []} />
      </PageLayout>
    );
  }

  const barangay = card?.barangayName ? formatBarangay(card.barangayName) : null;
  const cardSummary = (
    <section className="card resident-card" aria-label={t('validCard')}>
      <p className="badge badge--success"><Icon name="check" size={18} /> {t('validCard')}</p>
      {barangay && <p className="resident-card__barangay"><span className="field-name">{t('barangay')}:</span> {barangay}</p>}
      {card?.displayName && <p className="resident-card__detail"><span className="field-name">{t('approvedName')}:</span> {card.displayName}</p>}
      {card?.assistanceInstructions && <p className="resident-card__detail"><span className="field-name">{t('approvedInstructions')}:</span> {card.assistanceInstructions}</p>}
    </section>
  );

  if (phase === 'sent') {
    const stage = status?.cancelled ? 'cancelled' : status?.status;
    return (
      <PageLayout protectFlow>
        <h1 className="page-title">{t('sentTitle')}</h1>
        <Notice tone="success" live>
          <p>{result?.recovered ? 'This browser already has an active request for this QR. The existing request is restored here; no new request was created.' : result?.joined ? t('joinedBody') : t('sentBody')}</p>
        </Notice>

        <section className="card" aria-labelledby="location-result">
          <h2 id="location-result" className="card-title"><Icon name="location" /> {locationShareState === 'active' ? 'Live location sharing is on' : locationShareState === 'paused' ? 'Location updates paused while this tab is hidden' : locationShareState === 'stale' ? 'Location is stale or temporarily unavailable' : locationShareState === 'stopped' ? 'Location sharing has ended' : location?.shared ? t('locationShared') : t('locationNotShared')}</h2>
          <p className="helper-text">
          {locationShareState === 'active' ? 'Your device location is sent only while this page is visible and the session is active. You can stop sharing at any time.' : locationShareState === 'stopped' ? (result?.retentionConsented ? 'Live location sharing has stopped. Your last shared location may be retained as part of the assistance record for authorized assistance, documentation and auditing. Under the current configuration, it is visible only until the original 30-minute session expires; longer historical retention is not enabled.' : 'Location sharing has ended and no further updates are being sent.') : location?.shared
              ? `${t('locationAccuracy', { m: location.accuracy })} This is your device location, not necessarily the care recipient’s exact location.`
              : location?.reason && location.reason !== 'opted_out' ? t(`location_${location.reason}`) : location?.denied ? t('locationDenied') : t('locationOptedOut')}
          </p>
          {locationActionMessage && <Notice tone="success" role="status"><p>{locationActionMessage}</p></Notice>}
          {['active', 'stale', 'paused'].includes(locationShareState) ? <button type="button" className="button button--neutral" onClick={stopLocationSharing}>Stop Sharing Live Location</button>
            : <button type="button" className="button button--secondary" onClick={() => {
              const retentionDisclosure = result?.historyPolicyVersion
                ? `The request’s separate consent permits only the latest point to be retained for up to ${result.historyRetentionDays} days under policy ${result.historyPolicyVersion}. No movement history is kept.`
                : 'Under the current configuration, the latest point may remain visible only until the original 30-minute session expires. A longer historical retention period is not active.';
              if (!window.confirm(`Start live location sharing with authorized assistance personnel? It stops when you stop sharing, the session expires, or the case closes. ${retentionDisclosure}`)) return;
              startLocationSharing({ renewed: locationShareState === 'stopped' });
            }}>Start Sharing Live Location</button>}
          <a className="helper-link" href="mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request">Privacy questions or requests</a>
          {location?.updatedAt && <p className="helper-text">Last sent: {location.updatedAt.toLocaleString()}</p>}
        </section>

        <section className="card" aria-labelledby="status-heading" aria-live="polite">
          <h2 id="status-heading" className="card-title"><Icon name="clock" /> {t('statusTitle')}</h2>
          {stage ? <>
            <p className={`stage stage--${stage}`}>{t(`stage_${stage}`)}</p>
            {status?.cancelled && status?.status && <p className="helper-text">Case status: {t(`stage_${status.status}`)}</p>}
            <p className="helper-text">{t(`stageHint_${stage}`)}</p>
            <p className="helper-text">{t('statusCheckedAt', { time: status.checkedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) })}</p>
          </> : <p className="helper-text">{t('statusUnknown')}</p>}
          {statusError && <p className="error-text" role="alert">{statusError}</p>}
          <button type="button" className="button button--secondary" onClick={() => checkStatus(result?.cancelToken)} disabled={checking}>
            <Icon name="refresh" /> {checking ? t('checking') : t('checkStatus')}
          </button>
        </section>

        {!status?.cancelled && stage !== 'closed' && (!result?.cancellableUntil || Date.parse(result.cancellableUntil) > Date.now()) ? (
          <section className="card">
            <button type="button" className="button button--neutral" onClick={cancel} disabled={cancelling}>
              <Icon name="close" /> {cancelling ? t('cancelling') : result?.cancellableUntil ? t('cancelRequest', { s: secondsLeft }) : 'Cancel Request'}
            </button>
            <p className="helper-text">{t('cancelHint')}</p>
          </section>
        ) : !status?.cancelled && stage !== 'closed' && result?.cancellableUntil && Date.parse(result.cancellableUntil) <= Date.now() && <Notice tone="warning" title={t('cancelExpired')} />}
        {cancelMessage && <Notice tone="warning" title={cancelMessage} role="alert" />}

        <CallActions contacts={card?.contacts || []} />
      </PageLayout>
    );
  }

  const busy = Boolean(submitStep);
  return (
    <PageLayout protectFlow>
      <h1 className="page-title">{t('helpTitle')}</h1>
      <p className="lead">{t('helpIntro')}</p>
      {cardSummary}
      {terminalNotice && <Notice tone="info" live><p>{terminalNotice}</p></Notice>}

      <form ref={requestForm} className="card request-form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="landmark" className="field-label">{t('landmarkLabel')}</label>
          <input id="landmark" className="input" value={landmark} maxLength={LANDMARK_LIMIT} autoComplete="off"
            aria-describedby="landmark-hint" onChange={(event) => setLandmark(event.target.value)} />
          <p id="landmark-hint" className="helper-text">{t('landmarkHint')}</p>
        </div>

        <div className="field">
          <label htmlFor="note" className="field-label">{t('noteLabel')}</label>
          <textarea id="note" className="input input--textarea" rows={4} value={note} maxLength={NOTE_LIMIT}
            aria-describedby="note-hint" onChange={(event) => setNote(event.target.value)} />
          <p id="note-hint" className="helper-text">{t('noteHint')} <span className="char-count">{note.length}/{NOTE_LIMIT}</span></p>
        </div>

        <div className="checkbox-field">
          <input id="share-location" type="checkbox" checked={shareLocation} disabled={!locationPolicy} onChange={(event) => { setShareLocation(event.target.checked); if (!event.target.checked) setHistoryRetentionConsent(false); setLocationAttempt(null); }} aria-describedby="share-location-hint" />
          <label htmlFor="share-location">
            <span className="checkbox-field__label"><Icon name="location" size={20} /> I consent to share my device location during the temporary session. Live updates stop when I stop sharing, the session expires, or the case closes. {locationPolicy?.enabled ? `A latest point can be retained for up to ${locationPolicy.retentionDays} days only if I give separate consent below.` : locationPolicy ? 'Under the current configuration, the latest shared point is visible only until the original 30-minute session expires. Longer historical retention is not active.' : 'The location retention policy could not be verified, so location sharing is unavailable right now.'}</span>
            <span id="share-location-hint" className="helper-text">{t('shareLocationHint')}</span>
          </label>
        </div>
        {shareLocation && locationPolicy?.enabled && <div className="checkbox-field">
          <input id="history-location-consent" type="checkbox" checked={historyRetentionConsent} onChange={(event) => setHistoryRetentionConsent(event.target.checked)} />
          <label htmlFor="history-location-consent">
            <span className="checkbox-field__label">I separately consent to retain only my latest reported location for up to {locationPolicy.retentionDays} days under policy {locationPolicy.policyVersion}, for authorized assistance, documentation and auditing.</span>
            <span className="helper-text">This does not create movement history. Privacy requests may be sent to <a href="mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request">qralalayhelp@gmail.com</a>.</span>
          </label>
        </div>}
        <p className="helper-text">Your device location is optional and is not a confirmed location of the care recipient. Authorized officials, assigned responders, and verified linked guardians can view location only within the access limits described by the active policy. Historical locations are not shown publicly. For privacy questions or requests, contact <a href="mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request">qralalayhelp@gmail.com</a>. Continue without location to send the request without sharing your device position.</p>

        {locationAttempt === 'requesting' && <p className="helper-text" role="status">{t('location_requesting')}</p>}
        {locationAttempt && !['acquired', 'requesting'].includes(locationAttempt) && (
          <Notice tone="warning" role="alert">
            <p>{t(`location_${locationAttempt}`)}</p>
            <button type="button" className="button button--secondary" onClick={() => requestForm.current?.requestSubmit()}>{t('retryLocation')}</button>
            <button type="button" className="button button--neutral" onClick={continueWithoutLocation}>{t('continueWithoutLocation')}</button>
          </Notice>
        )}

        {submitError && (
          <Notice tone="danger" title={t('submitFailed')} role="alert">
            <p>{submitError}</p>
            <p>{t('submitRetry')}</p>
          </Notice>
        )}

        <button type="submit" className="button button--primary button--large" disabled={busy} aria-busy={busy}>
          <Icon name="heart" /> {submitStep === 'locating' ? t('findingLocation') : submitStep === 'sending' ? t('sending') : shareLocation ? 'Request Assistance and Start Sharing Location' : 'Continue Without Location'}
        </button>
        <p className="helper-text">{t('privacyNoteScan')}</p>
      </form>

      <CallActions contacts={card?.contacts || []} />
    </PageLayout>
  );
}

// Names may be stored as "Uno Tondo" or already as "Barangay Uno Tondo".
function formatBarangay(name) {
  return /^(brgy\.?|barangay)\b/i.test(name) ? name : `Barangay ${name}`;
}
