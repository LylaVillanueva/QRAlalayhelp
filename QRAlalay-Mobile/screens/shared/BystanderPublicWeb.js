import { typography, spacing, colors } from '../../constants/theme';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, View, StyleSheet, TouchableOpacity, ScrollView, Linking } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { api } from '../../services/api';
import ScreenState from "../../components/ScreenState";
import { activePublicRequests } from '../../services/activePublicRequests';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';

const PUBLIC_STATUS = { new: 'publicStatusNew', in_progress: 'publicStatusInProgress', escalated: 'publicStatusEscalated', closed: 'publicStatusClosed' };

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
  const [shareLocationConsent, setShareLocationConsent] = useState(false);
  const [historyRetentionConsent, setHistoryRetentionConsent] = useState(false);
  const [locationPolicy, setLocationPolicy] = useState(null);
  const [locationShareState, setLocationShareState] = useState('off');
  const [lastLocationAt, setLastLocationAt] = useState(null);
  const locationWatcher = useRef(null);
  const lastLocationUpdate = useRef(0);
  const locationHeartbeat = useRef(null);
  const latestSessionState = useRef(null);
  const submissionLock = useRef(false);
  useEffect(() => {
    let active = true;
    clearLocationWatcher();
    setLoading(true); setResident(null); setError(null); setSubmitted(false); setNote(''); setLandmark(''); setStatus(null);
    setStatusError(null); setTerminalNotice(null);
    setResult(null); setCancelled(false); setSecondsLeft(0);
    setShareLocationConsent(false); setLocationShareState('off'); setLastLocationAt(null);
    setHistoryRetentionConsent(false); setLocationPolicy(null);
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
              locationRetentionConsented: request.locationRetentionConsented === true,
              historyPolicyVersion: request.historyPolicyVersion || null,
              historyRetentionDays: request.historyRetentionDays || null });
            setSubmitted(true);
            setCancelled(request.cancelled === true);
            setLastLocationAt(request.lastLocationAt ? new Date(request.lastLocationAt) : null);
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
            setStatusError(requestStatusResult.statusError
              ? t('savedRequestStatusUnavailable')
              : null);
            setLocationShareState(locationStatus?.sharing ? 'paused'
              : ['active', 'paused', 'stale'].includes(request.locationState) ? 'stale'
                : request.locationState === 'stopped' ? 'stopped' : 'off');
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
        setStatusError(null);
        if (current?.cancelled || current?.status === 'closed') {
          clearLocationWatcher();
          await markPublicRequestTerminal(result.cancelToken, result.cancelToken, current);
        }
      } catch {
      setStatusError(t('latestStatusUnavailable'));
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [result?.cancelToken, cancelled, status?.cancelled, status?.status, ownerId]);

  async function markPublicRequestTerminal(requestIdToRemove, requestToken, finalStatus) {
    clearLocationWatcher();
    await activePublicRequests.remove(requestIdToRemove, ownerId).catch(() => {});
    if (typeof api.forgetPublicRequest === 'function') await api.forgetPublicRequest(requestToken).catch(() => {});
    setSubmitted(false);
    setCancelled(false);
    setStatus(null);
    setStatusError(null);
    setResult(null);
    setLastLocationAt(null);
    setShareLocationConsent(false);
    setHistoryRetentionConsent(false);
    setLocationShareState('off');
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
    const message = t('confirmCancelRequestBody');
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(message)) void performCancelAlert();
      return;
    }
    AppAlert.alert(t('confirmCancelRequest'), message, [
      { text: t('keepRequest'), style: 'cancel' },
      { text: t('cancelRequest'), style: 'destructive', onPress: () => void performCancelAlert() },
    ]);
  }

  function clearLocationWatcher() {
    locationWatcher.current?.remove?.();
    locationWatcher.current = null;
    if (locationHeartbeat.current) clearInterval(locationHeartbeat.current);
    locationHeartbeat.current = null;
    lastLocationUpdate.current = 0;
  }

  async function startLocationSharing(request = result, initial = null) {
    if (!request?.locationShareToken || !request?.cancelToken) return;
    if (locationWatcher.current && locationShareState !== 'stale' && locationShareState !== 'unavailable') return;
    if (locationWatcher.current) clearLocationWatcher();
    if (typeof api.startLocationShare !== 'function' || typeof Location.watchPositionAsync !== 'function') {
      setLocationShareState('unavailable'); return;
    }
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) { setLocationShareState('unavailable'); return; }
      let locationToken = request.locationShareToken;
      let didRenew = false;
      if (locationShareState === 'stopped') {
        if (typeof api.renewLocationShare !== 'function') { setLocationShareState('unavailable'); return; }
        const renewed = await api.renewLocationShare(token, request.cancelToken);
        if (!renewed?.sharing || !renewed.locationToken) { setLocationShareState('stopped'); return; }
        locationToken = renewed.locationToken;
        didRenew = true;
        setResult((current) => (current ? { ...current, locationShareToken: locationToken } : current));
        await activePublicRequests.update(request.cancelToken, ownerId, { locationShareToken: locationToken });
      }
      let started = await api.startLocationShare(locationToken, { retainLastKnown: true });
      if (!started?.sharing && !didRenew && typeof api.renewLocationShare === 'function') {
        const renewed = await api.renewLocationShare(token, request.cancelToken);
        if (!renewed?.sharing || !renewed.locationToken) { setLocationShareState('stopped'); return; }
        locationToken = renewed.locationToken;
        setResult((current) => (current ? { ...current, locationShareToken: locationToken } : current));
        await activePublicRequests.update(request.cancelToken, ownerId, { locationShareToken: locationToken });
        started = await api.startLocationShare(locationToken, { retainLastKnown: true });
      }
      if (!started?.sharing) { setLocationShareState('stopped'); return; }
      setResult((current) => current ? { ...current, locationRetentionConsented: true } : current);
      setLocationShareState('active');
      await activePublicRequests.update(request.cancelToken, ownerId, {
        locationState: 'active', locationRetentionConsented: true,
      });
      locationHeartbeat.current = setInterval(async () => {
        if (lastLocationUpdate.current && Date.now() - lastLocationUpdate.current > 120000) setLocationShareState('stale');
        try {
          const latest = await api.checkLocationShare(locationToken);
          if (!latest?.sharing) {
            clearLocationWatcher(); setLocationShareState('stopped');
            await activePublicRequests.update(request.cancelToken, ownerId, { locationState: 'stopped' }).catch(() => {});
            AppAlert.alert(t('locationSharingEnded'), t('lastLocationSessionNotice'));
          }
        } catch { setLocationShareState('stale'); }
      }, 20000);
      const send = async (position) => {
        const now = Date.now();
        if (now - lastLocationUpdate.current < 15000) return;
        lastLocationUpdate.current = now;
        try {
          const updated = await api.updateLocationShare(locationToken, {
            latitude: position.coords?.latitude ?? position.latitude,
            longitude: position.coords?.longitude ?? position.longitude,
            accuracy: position.coords?.accuracy ?? position.accuracy,
          });
          if (!updated?.sharing) {
            clearLocationWatcher(); setLocationShareState('stopped');
            await activePublicRequests.update(request.cancelToken, ownerId, { locationState: 'stopped' }).catch(() => {});
            AppAlert.alert(t('locationSharingEnded'), t('locationUpdatesEnded'));
            return;
          }
          const sentAt = new Date();
          setLastLocationAt(sentAt); setLocationShareState('active');
          await activePublicRequests.update(request.cancelToken, ownerId, { locationState: 'active', lastLocationAt: sentAt.toISOString() });
        } catch { setLocationShareState('stale'); }
      };
      if (initial) await send(initial);
      locationWatcher.current = await Location.watchPositionAsync({
        accuracy: Location.Accuracy.Balanced, timeInterval: 20000, distanceInterval: 20,
      }, send, () => setLocationShareState('stale'));
    } catch { setLocationShareState('unavailable'); }
  }

  async function stopLocationSharing() {
    const locationToken = result?.locationShareToken;
    if (!locationToken || typeof api.stopLocationShare !== 'function') return;
    clearLocationWatcher();
    try {
      const response = await api.stopLocationShare(locationToken);
      if (!response?.ok) throw new Error(t('sharingStopNotConfirmed'));
      setLocationShareState('stopped');
      if (result?.cancelToken) await activePublicRequests.update(result.cancelToken, ownerId, { locationState: 'stopped' });
      const confirmation = result?.historyPolicyVersion
        ? t('sharingStoppedHistoryNotice', { days: result.historyRetentionDays })
        : result?.locationRetentionConsented
          ? t('sharingStoppedSessionNotice')
        : t('noMoreLocationUpdates');
      if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.alert === 'function') window.alert(confirmation);
      else AppAlert.success(t('locationSharingStopped'), confirmation);
    } catch {
      setLocationShareState('stale');
      AppAlert.error(t('sharingStopFailed'), t('sharingStopFailedBody'));
    }
  }

  function confirmResumeLocationSharing() {
      const message = result?.historyPolicyVersion
        ? t('resumeHistorySharingBody', { days: result.historyRetentionDays })
        : t('resumeSessionSharingBody');
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(message)) void startLocationSharing(result);
      return;
    }
    AppAlert.alert(t('resumeLocationSharing'), message, [
      { text: t('continueWithoutLocation'), style: 'cancel' },
      { text: t('resumeSharing'), onPress: () => startLocationSharing(result) },
    ]);
  }

  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && locationShareState === 'active') {
        clearLocationWatcher(); setLocationShareState('paused');
        if (result?.cancelToken) void activePublicRequests.update(result.cancelToken, ownerId, { locationState: 'paused' });
      } else if (next === 'active' && locationShareState === 'paused' && result?.cancelToken) {
        void startLocationSharing(result);
      }
    });
    return () => { listener.remove(); };
  }, [locationShareState, result, ownerId]);
  latestSessionState.current = { result, locationShareState };
  useEffect(() => () => {
    clearLocationWatcher();
    const current = latestSessionState.current;
    if (current?.locationShareState === 'active' && current.result?.cancelToken) {
      void activePublicRequests.update(current.result.cancelToken, ownerId, { locationState: 'paused' });
    }
  }, [ownerId]);

  // Location is captured only after explicit consent; refusal never blocks submission.
  async function submitRequest() {
    if (submissionLock.current || submitting || submitted) return;
    submissionLock.current = true;
    setSubmitting(true);
    setTerminalNotice(null);
    try {
      if (shareLocationConsent && !locationPolicy) {
        AppAlert.error(t('locationSharingUnavailable'), t('locationPolicyUnavailableBody'));
        return;
      }
      let coordinates = {};
      let initialLocation = null;
      if (shareLocationConsent) try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.granted) {
          const location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          initialLocation = location;
          const accuracy = location.coords.accuracy;
          coordinates = {
            latitude: location.coords.latitude,
            longitude: location.coords.longitude,
            accuracyMeters: typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0 ? accuracy : null,
          };
        }
      } catch { /* A bystander can request assistance without location permission. */ }
      const submittedRequest = await api.recordQrScan(token, {
        ...coordinates, bystanderNotes: note.trim(), locationDescription: landmark.trim() || null,
      });
      let historyConsentRecorded = false;
      if (shareLocationConsent && historyRetentionConsent && locationPolicy?.enabled && submittedRequest?.locationShareToken) {
        try {
          const consent = await api.consentLocationHistory(submittedRequest.locationShareToken, locationPolicy.policyVersion);
          historyConsentRecorded = consent?.consented === true;
          if (!historyConsentRecorded) setStatusError(t('historyConsentNotConfirmed'));
        } catch {
          setStatusError(t('historyConsentNotRecorded'));
        }
      }
      const requestWithHistory = {
        ...submittedRequest,
        historyPolicyVersion: historyConsentRecorded ? locationPolicy.policyVersion : null,
        historyRetentionDays: historyConsentRecorded ? locationPolicy.retentionDays : null,
      };
      setResult(requestWithHistory);
      setSubmitted(true);
      if (requestWithHistory?.cancelToken) await activePublicRequests.save({
        id: requestWithHistory.cancelToken,
        ownerId,
        qrToken: token,
        publicName: resident?.displayName || null,
        requestToken: requestWithHistory.cancelToken,
        locationShareToken: requestWithHistory.locationShareToken || null,
        cancellableUntil: requestWithHistory.cancellableUntil || null,
        locationState: shareLocationConsent ? initialLocation ? 'active' : 'unavailable' : 'off',
        locationRetentionConsented: false,
        historyPolicyVersion: requestWithHistory.historyPolicyVersion,
        historyRetentionDays: requestWithHistory.historyRetentionDays,
        lastLocationAt: null,
      });
      if (shareLocationConsent && initialLocation) {
        setLocationShareState('active'); void startLocationSharing(requestWithHistory, initialLocation);
      } else setLocationShareState(shareLocationConsent ? 'unavailable' : 'off');
    } catch (err) { AppAlert.error(t('couldNotSendRequest'), err.message); }
    finally { submissionLock.current = false; setSubmitting(false); }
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
      setStatusError(null);
      if (nextStatus?.cancelled || nextStatus?.status === 'closed') {
        clearLocationWatcher(); setLocationShareState('stopped');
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

  if (loading || error || !resident) return <ScreenState loading={loading} error={error} onBack={navigation?.canGoBack() ? navigation.goBack : undefined} />;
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
        {!cancelled && <View style={styles.shareCard}>
          <Text style={styles.shareStatus}>{locationShareState === 'active' ? t('shareStateActive') : locationShareState === 'paused' ? t('shareStatePaused') : locationShareState === 'stale' ? t('shareStateStale') : locationShareState === 'stopped' ? result?.historyPolicyVersion ? t('shareStateHistoryRetained') : result?.locationRetentionConsented ? t('shareStateLastPointTemporary') : t('shareStateStopped') : locationShareState === 'unavailable' ? t('shareStateUnavailable') : t('locationNotShared')}</Text>
          <Text style={styles.small}>This is your device location, not necessarily the care recipient’s exact location. Live updates stop when sharing ends. {result?.historyPolicyVersion ? `Only the latest point may remain in the assistance record for up to ${result.historyRetentionDays} days under the consented policy.` : 'Authorized staff may see the latest point only until the original 30-minute session expires. Longer historical retention is not active for this request.'}</Text>
          {lastLocationAt && <Text style={styles.small}>{t('lastSuccessfulUpdate', { time: lastLocationAt.toLocaleString() })}</Text>}
          {['active', 'paused', 'stale'].includes(locationShareState) ? <TouchableOpacity style={styles.shareCardButton} onPress={stopLocationSharing}><Text style={styles.secondaryText}>{t('stopSharingLocation')}</Text></TouchableOpacity>
            : <TouchableOpacity style={styles.shareCardButton} onPress={confirmResumeLocationSharing}><Text style={styles.secondaryText}>{t('startSharingLocation')}</Text></TouchableOpacity>}
          <TouchableOpacity style={styles.shareCardButton} onPress={() => Linking.openURL('mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request').catch(() => AppAlert.alert(t('privacyRequest'), t('privacyQuestionsBody')))}>
            <Text style={styles.secondaryText}>{t('privacyQuestionsRequests')}</Text>
          </TouchableOpacity>
        </View>}
        {statusError ? <Text style={styles.small} accessibilityRole="alert">{statusError}</Text> : null}
        {status ? <Text style={styles.body}>{t('requestStatus')}: {status.cancelled ? t('cancelled') : t(PUBLIC_STATUS[status.status] || 'publicStatusReceived')}</Text> : null}
        {!cancelled && <TouchableOpacity style={styles.secondaryButton} disabled={checking} onPress={checkStatus}>
          <Text style={styles.secondaryText}>{checking ? t('checking') : t('checkRequestStatus')}</Text>
        </TouchableOpacity>}
        {!cancelled && status?.status !== 'closed' && (!result?.cancellableUntil || Date.parse(result.cancellableUntil) > Date.now())
          && <TouchableOpacity style={styles.secondaryButton} disabled={cancelling} onPress={cancelAlert}>
            <Text style={styles.secondaryText}>{cancelling ? t('cancelling') : result?.cancellableUntil ? t('cancelRequestCountdown', { seconds: secondsLeft }) : t('cancelRequest')}</Text>
          </TouchableOpacity>}
        {!cancelled && status?.status !== 'closed' && result?.cancellableUntil && Date.parse(result.cancellableUntil) <= Date.now()
          && <Text style={styles.small}>{t('requestCancellationExpired')}</Text>}
      </View> : <View>
        {terminalNotice ? <Text style={styles.small} accessibilityRole="alert">{terminalNotice}</Text> : null}
        {statusError ? <Text style={styles.small} accessibilityRole="alert">{statusError}</Text> : null}
        <Text style={styles.body}>{t('sendAssistanceIntro')}</Text>
        <TextInput style={[styles.input, styles.shortInput]} maxLength={300} value={landmark} onChangeText={setLandmark} placeholder={t('residentLandmarkOptional')} />
        <TextInput style={styles.input} multiline maxLength={1000} value={note} onChangeText={setNote} placeholder={t('whatHappenedOptional')} />
        <TouchableOpacity style={styles.consentRow} disabled={!locationPolicy} onPress={() => { setShareLocationConsent((value) => !value); if (shareLocationConsent) setHistoryRetentionConsent(false); }} accessibilityRole="checkbox" accessibilityState={{ checked: shareLocationConsent, disabled: !locationPolicy }}>
          <Text style={styles.check}>{shareLocationConsent ? '☑' : '□'}</Text><Text style={styles.body}>I consent to share this device’s location during the temporary session. Live updates stop when I stop sharing, the session expires, or the case closes. {locationPolicy?.enabled ? `A latest point can be retained for up to ${locationPolicy.retentionDays} days only with my separate consent below.` : locationPolicy ? 'Under the current configuration, the latest point may remain visible only until the original 30-minute session expires. Longer historical retention is not active.' : 'The location retention policy could not be verified, so location sharing is unavailable right now.'}</Text>
        </TouchableOpacity>
        {shareLocationConsent && locationPolicy?.enabled && <TouchableOpacity style={styles.consentRow} onPress={() => setHistoryRetentionConsent((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: historyRetentionConsent }}>
          <Text style={styles.check}>{historyRetentionConsent ? '☑' : '□'}</Text><Text style={styles.body}>I separately consent to retain only my latest reported location for up to {locationPolicy.retentionDays} days under policy {locationPolicy.policyVersion}, for authorized assistance, documentation and auditing. No movement history will be retained.</Text>
        </TouchableOpacity>}
        <Text style={styles.small}>The location belongs to this device and is not a confirmed location of the care recipient. Only authorized officials, assigned responders, and verified linked guardians may view it under case access rules. Historical locations are not shown publicly. Location sharing is optional; continue without location is always available. <Text style={styles.link} onPress={() => Linking.openURL('mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request')}>Privacy questions or requests</Text>.</Text>
        <TouchableOpacity style={styles.button} disabled={submitting} onPress={submitRequest} accessibilityRole="button"><Text style={styles.buttonText}>{submitting ? t('sending') : shareLocationConsent ? t('requestAssistanceStartSharing') : t('continueWithoutLocation')}</Text></TouchableOpacity>
      </View>}
      <Text style={styles.subtitle}>{t('needImmediateHelp')}</Text>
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
  secondaryButton: { padding: 14, borderWidth: 0, borderColor: colors.primary, backgroundColor: colors.primarySoft, borderRadius: 12, alignItems: 'center', marginVertical: 6, minHeight: spacing.control, justifyContent: 'center' },
  shareCardButton: { padding: 14, borderWidth: 0, borderColor: colors.primary, backgroundColor: colors.surface, borderRadius: 12, alignItems: 'center', marginVertical: 6, minHeight: spacing.control, justifyContent: 'center' },
  secondaryText: { fontSize: typography.body, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  shortInput: { minHeight: 56 },
  consentRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 12, minHeight: 48 },
  check: { fontSize: 24, color: colors.primary },
  shareCard: { borderWidth: 0, borderColor: colors.primary, borderRadius: 12, padding: 14, backgroundColor: colors.primarySoft, gap: 8 },
  shareStatus: { fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', color: colors.primary },
  small: { fontSize: typography.caption, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5) },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 12, padding: 16, minHeight: 120, marginTop: 16, textAlignVertical: 'top' , fontSize: typography.body, backgroundColor: colors.surfaceSunken },
});
