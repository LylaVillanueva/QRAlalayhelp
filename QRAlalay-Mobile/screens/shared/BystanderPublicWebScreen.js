import { typography, spacing, colors } from '../../constants/theme';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, View, StyleSheet, TouchableOpacity, ScrollView, Linking } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { api } from '../../services/api';
import ScreenState from "../../components/ScreenState";
import { activePublicRequests } from '../../services/activePublicRequests';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';
import { createLiveLocation } from '../../services/liveLocation';

const PUBLIC_STATUS = { new: 'publicStatusNew', in_progress: 'publicStatusInProgress', escalated: 'publicStatusEscalated', closed: 'publicStatusClosed' };
// Live states after which "Start" must rotate the location capability first.
const RENEW_FIRST = ['stopped', 'ended', 'limit', 'unavailable', 'stopFailed'];
const SENDING = ['starting', 'active', 'stale'];

function toPoint(location) {
  const accuracy = location?.coords?.accuracy;
  const captured = Number.isFinite(location?.timestamp) ? new Date(location.timestamp) : new Date();
  return {
    latitude: location.coords.latitude,
    longitude: location.coords.longitude,
    accuracy: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
    capturedAt: captured.toISOString(),
  };
}

function timeText(value) {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
}

// Expo's watcher wrapped in the synchronous shape liveLocation.js expects.
// Created only from an explicit Start or Resume; removed when the app leaves
// the foreground and never recreated automatically.
function watchExpoPosition(onPosition, onError) {
  let subscription = null;
  let closed = false;
  (async () => {
    try {
      const permission = await Location.getForegroundPermissionsAsync();
      if (!permission?.granted) { onError({ code: 1 }); return; }
      const created = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 15000, distanceInterval: 0 },
        (location) => onPosition(toPoint(location)),
        () => onError({ code: 0 }),
      );
      if (closed) created.remove(); else subscription = created;
    } catch { onError({ code: 0 }); }
  })();
  return () => { closed = true; subscription?.remove?.(); subscription = null; };
}

export default function BystanderPublicWeb({ route, navigation, session }) {
  const { t } = useAccessibilitySettings();
  const routeToken = route.params?.token;
  const requestId = route.params?.requestId;
  const ownerId = session?.user?.id || 'guest';
  const [qrToken, setQrToken] = useState(routeToken || null);
  const token = qrToken;
  const [resident, setResident] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const [landmark, setLandmark] = useState('');
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState(null);
  const [terminalNotice, setTerminalNotice] = useState(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState(null);
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  // One-time location for the request: { status: idle | locating | captured, point }
  const [capture, setCapture] = useState({ status: 'idle', point: null });
  const [initial, setInitial] = useState(null);
  const [locationPolicy, setLocationPolicy] = useState(null);
  const [retainChoice, setRetainChoice] = useState(false);
  const [historyChoice, setHistoryChoice] = useState(false);
  const [retainedLastPoint, setRetainedLastPoint] = useState(false);
  const [live, setLive] = useState({ status: 'off', lastAcceptedAt: null, accuracy: null, problem: null });
  const [liveNotice, setLiveNotice] = useState(null);
  const submissionLock = useRef(false);
  const resultRef = useRef(null);
  resultRef.current = result;
  const persistRef = useRef(null);

  const liveRef = useRef(null);
  if (!liveRef.current) {
    liveRef.current = createLiveLocation({
      api,
      watchPosition: watchExpoPosition,
      requestFix: async () => toPoint(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })),
      onChange: (next) => { setLive(next); persistRef.current?.(next); },
      renew: async () => {
        const current = resultRef.current;
        if (!current?.cancelToken || typeof api.renewLocationShare !== 'function') return null;
        const renewed = await api.renewLocationShare(qrTokenRef.current, current.cancelToken);
        if (!renewed?.sharing || !renewed.locationToken) return null;
        setResult((value) => (value ? { ...value, locationShareToken: renewed.locationToken } : value));
        await activePublicRequests.update(current.cancelToken, ownerIdRef.current, { locationShareToken: renewed.locationToken }).catch(() => {});
        return renewed.locationToken;
      },
    });
  }
  const liveSession = liveRef.current;
  const qrTokenRef = useRef(token);
  qrTokenRef.current = token;
  const ownerIdRef = useRef(ownerId);
  ownerIdRef.current = ownerId;
  // Saves only the live state and time on this device (no coordinates), so a
  // reopened request shows "paused" or "ended" rather than "off".
  persistRef.current = (next) => {
    const requestToken = resultRef.current?.cancelToken;
    if (!requestToken || next.status === 'starting') return;
    void activePublicRequests.update(requestToken, ownerId, {
      locationState: next.status,
      lastLocationAt: next.lastAcceptedAt ? new Date(next.lastAcceptedAt).toISOString() : null,
    }).catch(() => {});
  };

  useEffect(() => {
    let active = true;
    liveSession.dispose();
    liveSession.restore({ locationToken: null, sharing: false, liveStarted: false });
    setLoading(true); setResident(null); setError(null); setSubmitted(false); setNote(''); setLandmark(''); setStatus(null);
    setStatusError(null); setTerminalNotice(null);
    setResult(null); setCancelled(false); setSecondsLeft(0);
    setCapture({ status: 'idle', point: null }); setInitial(null); setLiveNotice(null);
    setRetainChoice(false); setHistoryChoice(false); setRetainedLastPoint(false); setLocationPolicy(null);
    (async () => {
      try {
        let request = null;
        const effectiveToken = routeToken || null;
        if (requestId) request = await activePublicRequests.get(requestId, ownerId);
        else if (effectiveToken) request = await activePublicRequests.findActiveForQr(effectiveToken, ownerId);
        const resolvedToken = effectiveToken || request?.qrToken;
        if (!resolvedToken) throw new Error(t('scanCurrentCard'));
        if (active) setQrToken(resolvedToken);
        const publicView = await api.getPublicQrView(resolvedToken);
        if (active) setResident(publicView);
        const policy = await api.getLocationRetentionPolicy().catch(() => null);
        if (active) setLocationPolicy(policy);
        if (request) {
          if (active) {
            setResult({ cancelToken: request.requestToken, locationShareToken: request.locationShareToken,
              cancellableUntil: request.cancellableUntil, status: request.status?.status || request.status,
              historyPolicyVersion: request.historyPolicyVersion || null,
              historyRetentionDays: request.historyRetentionDays || null });
            setSubmitted(true);
            setCancelled(request.cancelled === true);
            setRetainedLastPoint(request.locationRetentionConsented === true);
          }
          const [requestStatusResult, locationStatus] = await Promise.all([
            api.getPublicAssistanceStatus(request.requestToken).then((data) => ({ data })).catch((statusError) => ({ statusError })),
            request.locationShareToken ? api.checkLocationShare(request.locationShareToken).catch(() => null) : null,
          ]);
          if (!active) return;
          if (requestStatusResult.data?.cancelled || requestStatusResult.data?.status === 'closed') {
            await markPublicRequestTerminal(request.id, request.requestToken, requestStatusResult.data);
          } else if (active) {
            setStatus(requestStatusResult.data || request.status || null);
            if (typeof requestStatusResult.data?.initialLocationSubmitted === 'boolean') {
              setInitial({
                shared: requestStatusResult.data.initialLocationSubmitted,
                retained: requestStatusResult.data.initialLocationRetained === true,
              });
            }
            setStatusError(requestStatusResult.statusError
              ? t('savedRequestStatusUnavailable')
              : null);
            // A session still sharing on the server is shown as paused. Nothing
            // resumes until the requester taps Resume.
            const liveStarted = Boolean(request.locationState) && !['off', 'unavailable'].includes(request.locationState);
            liveSession.restore({
              locationToken: request.locationShareToken,
              sharing: locationStatus?.sharing === true,
              liveStarted,
              expiresAt: locationStatus?.expiresAt,
              terminatedAt: locationStatus?.terminatedAt,
              terminationReason: locationStatus?.terminationReason,
            });
          }
        }
      } catch (err) { if (active) setError(err.message); }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, [routeToken, requestId, ownerId]);

  useEffect(() => {
    if (!result?.cancelToken || !result?.cancellableUntil || cancelled) { setSecondsLeft(0); return; }
    const deadline = Date.parse(result.cancellableUntil);
    if (!Number.isFinite(deadline)) { setSecondsLeft(0); return; }
    const tick = () => setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [result, cancelled]);

  useEffect(() => {
    if (!result?.cancelToken || cancelled || status?.cancelled || status?.status === 'closed') return undefined;
    const timer = setInterval(async () => {
      try {
        const current = await api.getPublicAssistanceStatus(result.cancelToken);
        setStatus(current);
        if (typeof current?.initialLocationSubmitted === 'boolean') {
          setInitial({ shared: current.initialLocationSubmitted, retained: current.initialLocationRetained === true });
        }
        setStatusError(null);
        if (current?.cancelled || current?.status === 'closed') {
          await markPublicRequestTerminal(result.cancelToken, result.cancelToken, current);
        }
      } catch {
        setStatusError(t('latestStatusUnavailable'));
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [result?.cancelToken, cancelled, status?.cancelled, status?.status, ownerId]);

  // Leaving the foreground pauses live sharing. Returning never resumes it.
  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next !== 'active') liveSession.pause();
    });
    return () => { listener.remove(); liveSession.dispose(); };
  }, [liveSession]);

  async function markPublicRequestTerminal(requestIdToRemove, requestToken, finalStatus) {
    liveSession.dispose();
    liveSession.restore({ locationToken: null, sharing: false, liveStarted: false });
    await activePublicRequests.remove(requestIdToRemove, ownerId).catch(() => {});
    if (typeof api.forgetPublicRequest === 'function') await api.forgetPublicRequest(requestToken).catch(() => {});
    setSubmitted(false);
    setCancelled(false);
    setStatus(null);
    setStatusError(null);
    setResult(null);
    setInitial(null);
    setCapture({ status: 'idle', point: null });
    setRetainChoice(false);
    setHistoryChoice(false);
    setRetainedLastPoint(false);
    setLiveNotice(null);
    setNote('');
    setLandmark('');
    setTerminalNotice(finalStatus?.cancelled
      ? t('previousRequestCancelled')
      : t('previousCaseClosed'));
  }

  async function performCancelAlert() {
    if (cancelling || !result?.cancelToken) return;
    setCancelling(true);
    try {
      const response = await api.cancelQrScan(result.cancelToken);
      if (response?.cancelled) {
        await markPublicRequestTerminal(result.cancelToken, result.cancelToken, {
          status: status?.status || result?.status || 'new', cancelled: true,
        });
      }
      else {
        setResult((current) => (current ? { ...current, cancellableUntil: null } : current));
        AppAlert.error(t('cannotCancelRequest'), t('cannotCancelRequestBody'));
      }
    } catch (err) { AppAlert.error(t('couldNotCancelRequest'), err.message); }
    finally { setCancelling(false); }
  }

  function cancelAlert() {
    if (cancelling || !result?.cancelToken) return;
    AppAlert.alert(t('confirmCancelRequest'), t('confirmCancelRequestBody'), [
      { text: t('keepRequest'), style: 'cancel' },
      { text: t('cancelRequest'), style: 'destructive', onPress: () => void performCancelAlert() },
    ]);
  }

  // One GPS reading, only when the requester taps "Use my current location".
  async function captureLocation() {
    if (capture.status === 'locating') return;
    setCapture({ status: 'locating', point: null });
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setCapture({ status: 'idle', point: null });
        AppAlert.error(t('locationCaptureFailed'), t('locationCaptureDenied'), [
          { text: t('continueWithoutLocation'), style: 'cancel' },
          { text: t('tryAgain'), onPress: () => void captureLocation() },
        ]);
        return;
      }
      const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setCapture({ status: 'captured', point: toPoint(location) });
    } catch {
      setCapture({ status: 'idle', point: null });
      AppAlert.error(t('locationCaptureFailed'), t('locationCaptureFailedBody'), [
        { text: t('continueWithoutLocation'), style: 'cancel' },
        { text: t('tryAgain'), onPress: () => void captureLocation() },
      ]);
    }
  }

  // Sends the request with the one-time location if the requester captured
  // one. It never starts live sharing; that is a separate, confirmed choice.
  async function submitRequest() {
    if (submissionLock.current || submitting || submitted) return;
    submissionLock.current = true;
    setSubmitting(true);
    setTerminalNotice(null);
    const point = capture.status === 'captured' ? capture.point : null;
    try {
      const submittedRequest = await api.recordQrScan(token, {
        ...(point ? {
          latitude: point.latitude,
          longitude: point.longitude,
          accuracyMeters: point.accuracy,
          deviceCapturedAt: point.capturedAt,
        } : {}),
        bystanderNotes: note.trim(), locationDescription: landmark.trim() || null,
      });
      setResult(submittedRequest);
      setSubmitted(true);
      const locationConfirmed = typeof submittedRequest?.initialLocationSubmitted === 'boolean';
      setInitial(submittedRequest?.recovered ? null : point
        ? locationConfirmed
          ? { shared: submittedRequest.initialLocationSubmitted,
            retained: submittedRequest.initialLocationRetained === true, ...point }
          : { pending: true, ...point }
        : { shared: false, retained: false });
      liveSession.restore({ locationToken: submittedRequest?.locationShareToken, sharing: false, liveStarted: false });
      if (submittedRequest?.cancelToken) await activePublicRequests.save({
        id: submittedRequest.cancelToken,
        ownerId,
        qrToken: token,
        publicName: resident?.displayName || null,
        requestToken: submittedRequest.cancelToken,
        locationShareToken: submittedRequest.locationShareToken || null,
        cancellableUntil: submittedRequest.cancellableUntil || null,
        locationState: 'off',
        locationRetentionConsented: false,
        historyPolicyVersion: null,
        historyRetentionDays: null,
        lastLocationAt: null,
      });
      if (submittedRequest?.recovered && submittedRequest.cancelToken) {
        void api.getPublicAssistanceStatus(submittedRequest.cancelToken).then((recoveredStatus) => {
          setStatus(recoveredStatus);
          if (typeof recoveredStatus?.initialLocationSubmitted === 'boolean') {
            setInitial({ shared: recoveredStatus.initialLocationSubmitted, retained: recoveredStatus.initialLocationRetained === true });
          }
        }).catch(() => {});
      }
    } catch (err) { AppAlert.error(t('couldNotSendRequest'), err.message); }
    finally { submissionLock.current = false; setSubmitting(false); }
  }

  function confirmStartLive() {
    setLiveNotice(null);
    AppAlert.alert(t('confirmLiveTitle'), retainChoice ? t('confirmLiveBodyKeep') : t('confirmLiveBodyNoKeep'), [
      { text: t('notNow'), style: 'cancel' },
      { text: t('startSharing'), onPress: () => void startLive() },
    ]);
  }

  async function startLive() {
    let permission;
    try { permission = await Location.requestForegroundPermissionsAsync(); } catch { permission = null; }
    if (!permission?.granted) { setLiveNotice(t('liveUnavailableDenied')); return; }
    const retain = retainChoice;
    const outcome = await liveSession.start({ retainLastKnown: retain, renewFirst: RENEW_FIRST.includes(live.status) });
    if (!SENDING.includes(outcome.status) || !result?.cancelToken) return;
    setRetainedLastPoint(retain);
    await activePublicRequests.update(result.cancelToken, ownerId, { locationRetentionConsented: retain }).catch(() => {});
    // Longer-term history is a separate consent, offered only when the
    // backend reports an enabled, approved policy.
    if (historyChoice && locationPolicy?.enabled && liveSession.token) {
      try {
        const consent = await api.consentLocationHistory(liveSession.token, locationPolicy.policyVersion);
        if (consent?.consented === true) {
          setResult((current) => (current ? { ...current, historyPolicyVersion: locationPolicy.policyVersion, historyRetentionDays: locationPolicy.retentionDays } : current));
          await activePublicRequests.update(result.cancelToken, ownerId, {
            historyPolicyVersion: locationPolicy.policyVersion, historyRetentionDays: locationPolicy.retentionDays,
          }).catch(() => {});
        } else setLiveNotice(t('historyConsentNotConfirmed'));
      } catch { setLiveNotice(t('historyConsentNotRecorded')); }
    }
  }

  function confirmResumeLive() {
    AppAlert.alert(t('confirmResumeTitle'), t('confirmResumeBody'), [
      { text: t('notNow'), style: 'cancel' },
      { text: t('resumeSharing'), onPress: () => void liveSession.resume() },
    ]);
  }

  function confirmStopLive() {
    const kept = result?.historyPolicyVersion
      ? t('sharingStoppedHistoryNotice', { days: result.historyRetentionDays })
      : retainedLastPoint ? t('sharingStoppedSessionNotice') : t('noMoreLocationUpdates');
    AppAlert.alert(t('confirmStopTitle'), `${t('confirmStopBody')} ${kept}`, [
      { text: t('keepSharing'), style: 'cancel' },
      { text: t('stopSharing'), style: 'destructive', onPress: () => void liveSession.stop() },
    ]);
  }

  function confirmWithdrawHistoryConsent() {
    AppAlert.alert(t('historyWithdrawalTitle'), t('historyWithdrawalBody'), [
      { text: t('notNow'), style: 'cancel' },
      { text: t('withdrawHistoryConsent'), style: 'destructive', onPress: async () => {
        try {
          const response = await api.withdrawLocationHistoryConsent(resultRef.current?.locationShareToken);
          if (response?.withdrawn !== true) throw new Error('The server did not confirm withdrawal.');
          const requestToken = resultRef.current?.cancelToken;
          setResult((current) => current ? { ...current, historyPolicyVersion: null, historyRetentionDays: null } : current);
          if (requestToken) await activePublicRequests.update(requestToken, ownerIdRef.current, {
            historyPolicyVersion: null, historyRetentionDays: null,
          }).catch(() => {});
          setLiveNotice(t('historyConsentWithdrawn'));
        } catch {
          AppAlert.error(t('historyWithdrawalTitle'), t('historyConsentNotRecorded'));
        }
      } },
    ]);
  }

  async function checkStatus() {
    if (checking || !result?.cancelToken) return;
    if (typeof api.getPublicAssistanceStatus !== 'function') {
      AppAlert.error(t('requestStatusUnavailable'), t('statusCheckUnavailableBody'));
      return;
    }
    setChecking(true);
    try {
      const nextStatus = await api.getPublicAssistanceStatus(result.cancelToken);
      setStatus(nextStatus);
      if (typeof nextStatus?.initialLocationSubmitted === 'boolean') {
        setInitial({ shared: nextStatus.initialLocationSubmitted, retained: nextStatus.initialLocationRetained === true });
      }
      setStatusError(null);
      if (nextStatus?.cancelled || nextStatus?.status === 'closed') {
        await markPublicRequestTerminal(result.cancelToken, result.cancelToken, nextStatus);
      }
    }
    catch (err) { setStatusError(t('couldNotCheckStatusBody')); AppAlert.error(t('couldNotCheckStatus'), err.message); }
    finally { setChecking(false); }
  }

  async function call(number) {
    try { await Linking.openURL(`tel:${number.replace(/[^+\d]/g, '')}`); }
    catch { AppAlert.error(t('unableToCall'), t('dialNumberOnPhone', { number })); }
  }

  function liveText() {
    const last = live.lastAcceptedAt ? timeText(live.lastAcceptedAt) : null;
    switch (live.status) {
      case 'starting': return t('liveStarting');
      case 'active': return `${last ? t('liveActive', { time: last }) : t('liveStarting')}${live.expiresAt ? ` · ${t('locationExpiresAt', { time: timeText(live.expiresAt) })}` : ''}`;
      case 'paused': return live.problem === 'resumeFailed' ? t('liveResumeFailed') : t('livePaused');
      case 'stale': return live.problem === 'out_of_order' || live.problem === 'device_timestamp_unavailable'
        ? t('liveOutOfOrder') : last ? t('liveStale', { time: last }) : t('liveStaleNoUpdate');
      case 'unavailable': return live.problem === 'denied' ? t('liveUnavailableDenied') : t('liveUnavailableFailed');
      case 'stopped': return t('liveStopped');
      case 'stopFailed': return t('liveStopFailed');
      case 'ended': {
        const reasonKey = {
          manual_stop: 'locationEndManual', session_expired: 'locationEndExpired',
          request_cancelled: 'locationEndCancelled', case_closed: 'locationEndClosed',
          safety_stopped: 'locationEndSafety', retention_withdrawal: 'locationEndWithdrawal',
        }[live.terminationReason];
        const reason = reasonKey ? t(reasonKey) : t('liveEnded');
        return `${reason}${live.terminatedAt ? ` · ${t('locationEndAt', { time: timeText(live.terminatedAt) })}` : ''}`;
      }
      case 'limit': return t('liveLimit');
      default: return t('liveOff');
    }
  }

  function button(label, onPress, extra = {}) {
    return <TouchableOpacity style={styles.shareCardButton} onPress={onPress} accessibilityRole="button" {...extra}>
      <Text style={[styles.secondaryText, extra.danger && styles.dangerText]}>{label}</Text>
    </TouchableOpacity>;
  }

  function liveActions() {
    if (SENDING.includes(live.status)) {
      return live.status === 'starting'
        ? null
        : button(t('stopLiveLocation'), confirmStopLive);
    }
    if (live.status === 'paused') return <>{button(t('resumeSharing'), confirmResumeLive)}{button(t('stopLiveLocation'), confirmStopLive)}</>;
    if (live.status === 'stopFailed') return button(t('retryStop'), () => void liveSession.stop());
    const label = live.status === 'off' ? t('startLiveLocation') : live.status === 'unavailable' ? t('tryAgain') : t('startNewLiveSession');
    return <>
      <TouchableOpacity style={styles.consentRow} onPress={() => setRetainChoice((value) => !value)}
        accessibilityRole="checkbox" accessibilityState={{ checked: retainChoice }}>
        <Text style={styles.check}>{retainChoice ? '☑' : '□'}</Text>
        <Text style={styles.smallBody}>{t('retainLastPointChoice')}</Text>
      </TouchableOpacity>
      {locationPolicy?.enabled && <TouchableOpacity style={styles.consentRow} onPress={() => setHistoryChoice((value) => !value)}
        accessibilityRole="checkbox" accessibilityState={{ checked: historyChoice }}>
        <Text style={styles.check}>{historyChoice ? '☑' : '□'}</Text>
        <Text style={styles.smallBody}>{t('historyRetentionChoice', { days: locationPolicy.retentionDays, version: locationPolicy.policyVersion })}</Text>
      </TouchableOpacity>}
      {button(label, confirmStartLive)}
    </>;
  }

  if (loading || error || !resident) return <ScreenState loading={loading} error={error} onBack={navigation?.canGoBack() ? navigation.goBack : undefined} />;
  const cancelOpen = !cancelled && status?.status !== 'closed' && result?.cancellableUntil && Date.parse(result.cancellableUntil) > Date.now();
  return <SafeAreaView style={styles.container}>
    <ScrollView contentContainerStyle={styles.content}>
      {navigation?.canGoBack() && <Text style={[styles.link, { paddingVertical: 4, minHeight: 48 }]} onPress={() => navigation.goBack()}>{t('back')}</Text>}
      <Text style={styles.title}>QRAlalay</Text>
      <Text style={styles.subtitle}>{t('helpResident')}</Text>
      <Text style={styles.body}>{t('validResidentCard')}{resident.barangayName ? ` · ${t('barangay')} ${resident.barangayName}` : ''}</Text>
      {/* Shown only when the barangay approved public disclosure for this resident. */}
      {resident.displayName ? <Text style={styles.body}>{t('nameLabel')}: {resident.displayName}</Text> : null}
      {resident.assistanceInstructions ? <Text style={styles.body}>{t('howToHelpLabel')}: {resident.assistanceInstructions}</Text> : null}
      {submitted ? <View>
        <Text style={styles.subtitle}>{cancelled ? t('requestCancelledMayHaveNotified') : t('assistanceRequestSent')}</Text>
        {status?.status === 'closed' && !cancelled ? <Text style={styles.body}>{t('caseClosedByBarangay')}</Text> : null}
        {!cancelled && <Text style={styles.body}>{t('doesNotContactEmergencyServices')}</Text>}
        {statusError ? <Text style={styles.small} accessibilityRole="alert">{statusError}</Text> : null}
        {status ? <Text style={styles.body}>{t('requestStatus')}: {status.cancelled ? t('cancelled') : t(PUBLIC_STATUS[status.status] || 'publicStatusReceived')}</Text> : null}
        {!cancelled && <TouchableOpacity style={styles.secondaryButton} disabled={checking} onPress={checkStatus}>
          <Text style={styles.secondaryText}>{checking ? t('checking') : t('checkRequestStatus')}</Text>
        </TouchableOpacity>}

        {!cancelled && <View style={styles.shareCard}>
          <Text style={styles.cardLabel}>{t('yourLocation')}</Text>
          {initial?.pending ? <Text style={styles.smallBody}>{t('initialLocationChecking')}</Text>
            : initial?.shared ? <View>
              <Text style={styles.smallBody}>{initial.retained && (initial.accuracy != null || initial.capturedAt)
                ? t('initialLocationSent', { meters: initial.accuracy != null ? Math.round(initial.accuracy) : '—', time: timeText(initial.capturedAt) })
                : t(initial.retained ? 'initialLocationRetained' : 'initialLocationNoLongerRetained')}</Text>
              {initial.retained && (initial.accuracy != null || initial.capturedAt)
                ? <Text style={styles.smallBody}>{t('initialLocationRetained')}</Text> : null}
            </View>
            : initial?.shared === false ? <Text style={styles.smallBody}>{t('initialLocationNotShared')}</Text> : null}
          <Text style={styles.shareStatus} accessibilityLiveRegion="polite">{liveText()}</Text>
          {liveNotice ? <Text style={styles.small} accessibilityRole="alert">{liveNotice}</Text> : null}
          {liveActions()}
          {result?.historyPolicyVersion ? button(t('withdrawHistoryConsent'), confirmWithdrawHistoryConsent, { danger: true }) : null}
          <Text style={styles.small}>{t('liveLocationDeviceNote')}</Text>
          <TouchableOpacity style={styles.shareCardButton} onPress={() => Linking.openURL('mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request').catch(() => AppAlert.alert(t('privacyRequest'), t('privacyQuestionsBody')))}>
            <Text style={styles.secondaryText}>{t('privacyQuestionsRequests')}</Text>
          </TouchableOpacity>
        </View>}

        {cancelOpen && <TouchableOpacity style={[styles.secondaryButton, styles.dangerButton]} disabled={cancelling} onPress={cancelAlert}>
          <Text style={[styles.secondaryText, styles.dangerText]}>{cancelling ? t('cancelling') : t('cancelRequestCountdown', { seconds: secondsLeft })}</Text>
        </TouchableOpacity>}
        {!cancelled && status?.status !== 'closed' && result?.cancellableUntil && !cancelOpen
          && <Text style={styles.small}>{t('requestCancellationExpired')}</Text>}
      </View> : <View>
        {terminalNotice ? <Text style={styles.small} accessibilityRole="alert">{terminalNotice}</Text> : null}
        <Text style={styles.body}>{t('sendAssistanceIntro')}</Text>
        <TextInput style={[styles.input, styles.shortInput]} maxLength={300} value={landmark} onChangeText={setLandmark} placeholder={t('residentLandmarkOptional')} />
        <View style={styles.shareCard}>
          {capture.status === 'captured'
            ? <View style={styles.capturedRow}>
              <Text style={[styles.smallBody, styles.capturedText]} accessibilityLiveRegion="polite">{t('locationCapturedMeta', {
                meters: capture.point.accuracy != null ? Math.round(capture.point.accuracy) : '—', time: timeText(capture.point.capturedAt),
              })}</Text>
              <TouchableOpacity style={styles.removeButton} onPress={() => setCapture({ status: 'idle', point: null })}
                accessibilityRole="button" accessibilityLabel={t('removeLocationLabel')}>
                <Text style={styles.dangerText}>{t('removeLocation')}</Text>
              </TouchableOpacity>
            </View>
            : button(capture.status === 'locating' ? t('gettingLocation') : t('useMyLocation'), captureLocation, { disabled: capture.status === 'locating' })}
          <Text style={styles.small}>{t('oneTimeLocationNote')}</Text>
        </View>
        <TextInput style={styles.input} multiline maxLength={1000} value={note} onChangeText={setNote} placeholder={t('whatHappenedOptional')} />
        <TouchableOpacity style={styles.button} disabled={submitting} onPress={submitRequest} accessibilityRole="button">
          <Text style={styles.buttonText}>{submitting ? t('sending') : t('requestAssistanceButton')}</Text>
        </TouchableOpacity>
        <Text style={styles.small}>{t('locationOptionalNote')} <Text style={styles.link} onPress={() => Linking.openURL('mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request')}>{t('privacyQuestionsRequests')}</Text>.</Text>
      </View>}
      <Text style={styles.subtitle}>{t('needImmediateHelp')}</Text>
      {/* Only a barangay-confirmed number is offered; Call 911 is always available. */}
      {(resident.contacts || []).slice(0, 1).map((contact) => (
        <TouchableOpacity key={contact.phone} style={styles.secondaryButton} onPress={() => call(contact.phone)} accessibilityRole="button">
          <Text style={styles.secondaryText}>{t('callBarangayLabel')} · {contact.label}</Text>
        </TouchableOpacity>
      ))}
      {!(resident.contacts || []).length ? <Text style={styles.small}>{t('noVerifiedBarangayPhone')}</Text> : null}
      <TouchableOpacity style={styles.secondaryButton} onPress={() => call('911')} accessibilityRole="button"><Text style={styles.secondaryText}>{t('call911')}</Text></TouchableOpacity>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background }, content: { padding: spacing.screen, paddingTop: 4, gap: 16, maxWidth: 600, width: '100%', alignSelf: 'center' },
  link: { fontSize: typography.body, fontFamily: 'Poppins_500Medium', color: colors.primary },
  title: { fontSize: typography.title, fontFamily: 'Poppins_700Bold', color: colors.primary , marginBottom: 8 }, subtitle: { fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', marginVertical: 12 },
  button: { padding: 16, backgroundColor: colors.primary, borderRadius: 12, alignItems: 'center', marginVertical: 12 , minHeight: spacing.control, justifyContent: 'center' }, buttonText: { fontSize: typography.body, color: colors.surface, fontFamily: 'Poppins_600SemiBold' },
  body: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', lineHeight: 27 },
  smallBody: { fontSize: typography.caption, fontFamily: 'Poppins_400Regular', color: colors.text, lineHeight: Math.ceil(typography.caption * 1.5), flexShrink: 1 },
  secondaryButton: { padding: 14, borderWidth: 0, borderColor: colors.primary, backgroundColor: colors.primarySoft, borderRadius: 12, alignItems: 'center', marginVertical: 6, minHeight: spacing.control, justifyContent: 'center' },
  dangerButton: { backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.danger },
  shareCardButton: { padding: 14, borderWidth: 0, borderColor: colors.primary, backgroundColor: colors.surface, borderRadius: 12, alignItems: 'center', marginVertical: 6, minHeight: spacing.control, justifyContent: 'center' },
  secondaryText: { fontSize: typography.body, color: colors.primary, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  dangerText: { color: colors.danger, fontFamily: 'Poppins_600SemiBold', fontSize: typography.body },
  shortInput: { minHeight: 56 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 4, minHeight: 48 },
  check: { fontSize: 24, color: colors.primary },
  shareCard: { borderWidth: 0, borderColor: colors.primary, borderRadius: 12, padding: 14, backgroundColor: colors.primarySoft, gap: 8, marginTop: 12 },
  cardLabel: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold', color: colors.textSecondary },
  capturedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.successSoft || colors.surface, borderRadius: 12, padding: 12 },
  capturedText: { flex: 1, color: colors.successInk || colors.text, fontFamily: 'Poppins_600SemiBold' },
  removeButton: { minHeight: 48, minWidth: 48, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8 },
  shareStatus: { fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', color: colors.primary },
  small: { fontSize: typography.caption, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5) },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, padding: 16, minHeight: 120, marginTop: 16, textAlignVertical: 'top' , fontSize: typography.body, backgroundColor: colors.surfaceSunken },
});
