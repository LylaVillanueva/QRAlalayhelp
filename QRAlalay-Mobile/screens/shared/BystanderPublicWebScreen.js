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
import BarangayContactActions from '../../components/BarangayContactActions';
import AppModal from '../../components/modals/AppModal';
import { createLiveLocation } from '../../services/liveLocation';
import { LOCATION_CONSENT_NOTICE_VERSION } from '../../constants/locationConsent';
import { distanceBetweenLocations, resolveNativeAddress } from '../../utils/locationAddress';
const { canResolveInitialLocationAddress } = require('../../utils/locationAddressEligibility');
const { mergeInitialLocationStatus } = require('../../utils/locationPresentation');

const addressLookupEnabled = process.env.EXPO_PUBLIC_PHOTON_EXTERNAL_LOOKUP_ENABLED === 'true';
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
  const [locationConsentVisible, setLocationConsentVisible] = useState(false);
  const [locationPrivacyExpanded, setLocationPrivacyExpanded] = useState(false);
  const [addressLookupChoice, setAddressLookupChoice] = useState(false);
  const [retainChoice, setRetainChoice] = useState(false);
  const [historyChoice, setHistoryChoice] = useState(false);
  const [historyDetailsExpanded, setHistoryDetailsExpanded] = useState(false);
  const [retainedLastPoint, setRetainedLastPoint] = useState(false);
  const [live, setLive] = useState({ status: 'off', lastAcceptedAt: null, accuracy: null, problem: null });
  const [liveNotice, setLiveNotice] = useState(null);
  const submissionLock = useRef(false);
  const captureSequence = useRef(0);
  const lastGeocodedPoint = useRef(null);
  const lastGeocodedAddress = useRef('');
  const resultRef = useRef(null);
  resultRef.current = result;
  const persistRef = useRef(null);

  const liveRef = useRef(null);
  if (!liveRef.current) {
    liveRef.current = createLiveLocation({
      api,
      watchPosition: watchExpoPosition,
      requestFix: async () => toPoint(await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High })),
      resolveAddress: async (point) => {
        if (Platform.OS === 'web') return null;
        if (lastGeocodedPoint.current && distanceBetweenLocations(lastGeocodedPoint.current, point) < 25) {
          return lastGeocodedAddress.current || null;
        }
        const resolved = await resolveNativeAddress(Location, Platform.OS, point);
        if (resolved.status === 'resolved' && resolved.address) {
          lastGeocodedPoint.current = point;
          lastGeocodedAddress.current = resolved.address;
          return resolved.address;
        }
        return null;
      },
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
    captureSequence.current += 1;
    liveSession.dispose();
    liveSession.restore({ locationToken: null, sharing: false, liveStarted: false });
    setLoading(true); setResident(null); setError(null); setSubmitted(false); setNote(''); setLandmark(''); setStatus(null);
    setStatusError(null); setTerminalNotice(null);
    setResult(null); setCancelled(false); setSecondsLeft(0);
    setCapture({ status: 'idle', point: null }); setInitial(null); setLiveNotice(null);
    setLocationConsentVisible(false); setLocationPrivacyExpanded(false); setAddressLookupChoice(false);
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
              setInitial((current) => mergeInitialLocationStatus(current, requestStatusResult.data));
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
          setInitial((previous) => mergeInitialLocationStatus(previous, current));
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
    const saved = await activePublicRequests.get(requestIdToRemove, ownerId).catch(() => null);
    const current = resultRef.current;
    const historyPolicyVersion = current?.historyPolicyVersion || saved?.historyPolicyVersion || null;
    if (historyPolicyVersion) {
      const terminalResult = current || {
        cancelToken: saved?.requestToken || requestToken,
        locationShareToken: saved?.locationShareToken || null,
        historyPolicyVersion,
        historyRetentionDays: saved?.historyRetentionDays || null,
      };
      liveSession.dispose();
      liveSession.restore({ locationToken: terminalResult.locationShareToken, sharing: false, liveStarted: true });
      await activePublicRequests.update(requestIdToRemove, ownerId, {
        terminal: true, terminalAt: new Date().toISOString(),
        status: finalStatus?.status || (finalStatus?.cancelled ? 'cancelled' : 'closed'),
      }).catch(() => {});
      setSubmitted(true);
      setCancelled(finalStatus?.cancelled === true);
      setStatus(finalStatus || { status: 'closed', cancelled: false });
      setResult(terminalResult);
      setInitial(null);
      setCapture({ status: 'idle', point: null });
      setTerminalNotice(null);
      setLiveNotice(null);
      setSecondsLeft(0);
      return;
    }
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
      const response = await api.cancelQrScan(result.cancelToken, {
        historyPolicyVersion: result.historyPolicyVersion || null,
      });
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
    const retentionNotice = result.historyPolicyVersion
      ? t('cancelWithHistoryNotice', { days: result.historyRetentionDays })
      : t('cancelWithoutHistoryNotice');
    AppAlert.alert(t('confirmCancelRequest'), `${t('confirmCancelRequestBody')} ${retentionNotice}`, [
      { text: t('keepRequest'), style: 'cancel' },
      { text: t('cancelRequest'), style: 'destructive', onPress: () => void performCancelAlert() },
    ]);
  }

  // One GPS reading, only when the requester taps "Use my current location".
  function declineLocationConsent() {
    setLocationConsentVisible(false);
    setLocationPrivacyExpanded(false);
    setAddressLookupChoice(false);
    void api.recordLocationConsentDecision(token, 'one_time_gps', false, LOCATION_CONSENT_NOTICE_VERSION).catch(() => {});
    if (addressLookupEnabled) {
      void api.recordLocationConsentDecision(token, 'external_address_lookup', false, LOCATION_CONSENT_NOTICE_VERSION).catch(() => {});
    }
  }

  async function captureLocation() {
    if (capture.status === 'locating') return;
    setLocationPrivacyExpanded(false);
    setLocationConsentVisible(true);
  }

  async function collectLocationAfterConsent() {
    const wantsAddressLookup = addressLookupChoice;
    setLocationConsentVisible(false);
    setLocationPrivacyExpanded(false);
    setAddressLookupChoice(false);
    try {
      const decision = await api.recordLocationConsentDecision(token, 'one_time_gps', true, LOCATION_CONSENT_NOTICE_VERSION);
      if (decision?.recorded !== true || decision?.granted !== true) throw new Error(t('locationConsentNotRecorded'));
    } catch {
      setCapture({ status: 'idle', point: null });
      AppAlert.error(t('oneTimeLocationConsentTitle'), t('locationConsentNotRecorded'), [
        { text: t('continueWithoutLocation'), style: 'cancel' },
        { text: t('tryAgain'), onPress: () => void captureLocation() },
      ]);
      return;
    }
    const lookupDecision = addressLookupEnabled
      ? await api.recordLocationConsentDecision(
        token, 'external_address_lookup', wantsAddressLookup, LOCATION_CONSENT_NOTICE_VERSION,
      ).catch(() => null)
      : null;
    const addressLookupConsented = addressLookupEnabled && lookupDecision?.recorded === true
      && lookupDecision?.granted === wantsAddressLookup;
    if (wantsAddressLookup && !addressLookupConsented) setLiveNotice(t('addressLookupConsentNotRecorded'));
    const captureId = ++captureSequence.current;
    setCapture({ status: 'locating', point: null, captureId, addressLookupConsented });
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
      const point = toPoint(location);
      const nativeResolved = await resolveNativeAddress(Location, Platform.OS, point);
      const nativeAddress = nativeResolved.status === 'resolved' ? nativeResolved.address : '';
      if (captureSequence.current !== captureId) return;
      setCapture({
        status: 'captured',
        point,
        captureId,
        addressLookupConsented,
        addressStatus: nativeAddress ? 'resolved' : addressLookupConsented ? 'waiting' : 'not-consented',
        resolvedAddress: nativeAddress,
      });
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
      if (locationPolicy?.enabled) {
        const historyDecision = await api.recordLocationConsentDecision(
          token, 'historical_retention', historyChoice, locationPolicy.policyVersion,
        ).catch(() => null);
        if (historyChoice && (historyDecision?.recorded !== true || historyDecision?.granted !== true)) {
          setLiveNotice(t('historyConsentNotRecorded'));
        }
      }
      let submitted = await api.recordQrScan(token, {
        ...(point ? {
          latitude: point.latitude,
          longitude: point.longitude,
          accuracyMeters: point.accuracy,
          deviceCapturedAt: point.capturedAt,
        } : {}),
        // Keep the reported landmark separate. Use the on-device native address
        // estimate when resolved; optional Photon lookup runs only as a fallback
        // after explicit consent and server acceptance.
        bystanderNotes: note.trim(), locationDescription: landmark.trim() || null,
        initialEstimatedAddress: capture.resolvedAddress || null,
        ...(historyChoice && locationPolicy?.enabled ? {
          historyPolicyVersion: locationPolicy.policyVersion,
          historyRetentionDays: locationPolicy.retentionDays,
        } : {}),
      });
      if (historyChoice && locationPolicy?.enabled && !submitted?.historyRetentionConsented
        && submitted?.recovered && submitted?.locationShareToken) {
        const applied = await api.consentLocationHistory(
          submitted.locationShareToken, locationPolicy.policyVersion,
        ).catch(() => null);
        if (applied?.consented === true) submitted = { ...submitted, historyRetentionConsented: true };
      }
      const submittedRequest = submitted?.historyRetentionConsented && locationPolicy?.enabled
        ? { ...submitted, historyPolicyVersion: locationPolicy.policyVersion,
          historyRetentionDays: locationPolicy.retentionDays }
        : submitted;
      if (historyChoice && !submittedRequest?.historyRetentionConsented) setLiveNotice(t('historyConsentNotRecorded'));
      setResult(submittedRequest);
      setSubmitted(true);
      const locationConfirmed = typeof submittedRequest?.initialLocationSubmitted === 'boolean';
      setInitial(submittedRequest?.recovered ? null : point
        ? locationConfirmed
          ? mergeInitialLocationStatus({
            shared: submittedRequest.initialLocationSubmitted,
            retained: submittedRequest.initialLocationRetained === true, ...point,
            estimatedAddress: capture.resolvedAddress || null,
            addressStatus: capture.resolvedAddress ? 'resolved' : capture.addressLookupConsented ? 'waiting' : 'not-consented',
          }, submittedRequest)
          : { pending: true, ...point }
        : locationConfirmed
          ? mergeInitialLocationStatus(null, submittedRequest)
          : { shared: false, retained: false });
      if (point && capture.addressLookupConsented && submittedRequest?.initialLocationSubmitted === false) {
        setCapture((current) => current.captureId === capture.captureId
          ? { ...current, addressStatus: 'not-saved' } : current);
      }
      if (!capture.resolvedAddress && canResolveInitialLocationAddress({
        hasCapturedPoint: Boolean(point),
        addressLookupConsented: capture.addressLookupConsented,
        initialLocationSubmitted: submittedRequest?.initialLocationSubmitted,
        locationShareToken: submittedRequest?.locationShareToken,
      })) {
        const captureId = capture.captureId;
        setCapture((current) => current.captureId === captureId
          ? { ...current, addressStatus: 'resolving' } : current);
        void api.resolveInitialLocationAddress(submittedRequest.locationShareToken).then((addressResult) => {
          if (captureSequence.current !== captureId) return;
          const resolvedAddress = addressResult?.saved ? addressResult.estimatedAddress : '';
          setCapture((current) => current.captureId === captureId ? {
            ...current, resolvedAddress: resolvedAddress || '',
            addressStatus: resolvedAddress ? 'resolved' : 'unavailable',
          } : current);
          if (resolvedAddress) setInitial((current) => current?.shared
            ? { ...current, estimatedAddress: resolvedAddress } : current);
        }).catch(() => {
          if (captureSequence.current === captureId) setCapture((current) => current.captureId === captureId
            ? { ...current, addressStatus: 'unavailable', resolvedAddress: '' } : current);
        });
      }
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
        historyPolicyVersion: submittedRequest?.historyPolicyVersion || null,
        historyRetentionDays: submittedRequest?.historyRetentionDays || null,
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
      { text: t('notNow'), style: 'cancel', onPress: () => {
        void api.recordLocationConsentDecision(token, 'live_location', false, LOCATION_CONSENT_NOTICE_VERSION).catch(() => {});
      } },
      { text: t('startSharing'), onPress: () => void startLive() },
    ]);
  }

  async function startLive() {
    let permission;
    try { permission = await Location.requestForegroundPermissionsAsync(); } catch { permission = null; }
    if (!permission?.granted) { setLiveNotice(t('liveUnavailableDenied')); return; }
    const retain = retainChoice;
    const historyConsent = locationPolicy?.enabled && !result?.historyPolicyVersion
      ? { granted: historyChoice, policyVersion: locationPolicy.policyVersion }
      : null;
    const outcome = await liveSession.start({
      retainLastKnown: retain, historyConsent, renewFirst: RENEW_FIRST.includes(live.status),
    });
    if (!SENDING.includes(outcome.status) || !result?.cancelToken) return;
    setRetainedLastPoint(retain);
    await activePublicRequests.update(result.cancelToken, ownerId, { locationRetentionConsented: retain }).catch(() => {});
    if (outcome.historyConsented && historyConsent?.granted) {
      setResult((current) => (current ? { ...current, historyPolicyVersion: locationPolicy.policyVersion,
        historyRetentionDays: locationPolicy.retentionDays } : current));
      await activePublicRequests.update(result.cancelToken, ownerId, {
        historyPolicyVersion: locationPolicy.policyVersion, historyRetentionDays: locationPolicy.retentionDays,
      }).catch(() => {});
    } else if (historyConsent?.granted && !outcome.historyConsented) {
      setLiveNotice(t('historyConsentNotRecorded'));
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

  function confirmWithdrawLocationConsent() {
    AppAlert.alert(t('locationConsentWithdrawalTitle'), t('locationConsentWithdrawalBody'), [
      { text: t('notNow'), style: 'cancel' },
      { text: t('removeTemporaryLocation'), style: 'destructive', onPress: async () => {
        try {
          const response = await api.withdrawLocationRetention(resultRef.current?.locationShareToken);
          if (response?.sharing !== false) throw new Error(t('locationConsentNotRecorded'));
          liveSession.dispose();
          liveSession.restore({ locationToken: resultRef.current?.locationShareToken, sharing: false, liveStarted: true });
          setInitial((value) => value ? { ...value, shared: true, retained: false } : value);
          setLiveNotice(t('locationConsentWithdrawn'));
        } catch {
          AppAlert.error(t('locationConsentWithdrawalTitle'), t('locationConsentNotRecorded'));
        }
      } },
    ]);
  }

  function confirmWithdrawHistoryConsent() {
    AppAlert.alert(t('historyWithdrawalTitle'), t('historyWithdrawalBody'), [
      { text: t('notNow'), style: 'cancel' },
      { text: t('withdrawHistoryConsent'), style: 'destructive', onPress: async () => {
        try {
          const response = await api.withdrawLocationHistoryConsent(
            resultRef.current?.locationShareToken, resultRef.current?.cancelToken,
          );
          if (response?.withdrawn !== true) throw new Error('The server did not confirm withdrawal.');
          const requestToken = resultRef.current?.cancelToken;
          setResult((current) => current ? { ...current, historyPolicyVersion: null, historyRetentionDays: null } : current);
          if (requestToken) await activePublicRequests.update(requestToken, ownerIdRef.current, {
            historyPolicyVersion: null, historyRetentionDays: null,
          }).catch(() => {});
          setLiveNotice(t('historyConsentWithdrawn'));
          if (cancelled || status?.cancelled || status?.status === 'closed') {
            if (requestToken) {
              await activePublicRequests.remove(requestToken, ownerIdRef.current).catch(() => {});
              await api.forgetPublicRequest(requestToken).catch(() => {});
            }
            setSubmitted(false);
            setCancelled(false);
            setResult(null);
            setStatus(null);
            setTerminalNotice(status?.cancelled || cancelled ? t('previousRequestCancelled') : t('previousCaseClosed'));
          }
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
        setInitial((previous) => mergeInitialLocationStatus(previous, nextStatus));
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
      {locationPolicy?.enabled && !result?.historyPolicyVersion && <TouchableOpacity style={styles.consentRow} onPress={() => setHistoryChoice((value) => !value)}
        accessibilityRole="checkbox" accessibilityState={{ checked: historyChoice }}>
        <Text style={styles.check}>{historyChoice ? '☑' : '□'}</Text>
        <Text style={styles.smallBody}>{t('historyRetentionChoice', { days: locationPolicy.retentionDays, version: locationPolicy.policyVersion })}</Text>
      </TouchableOpacity>}
      {locationPolicy?.enabled && !result?.historyPolicyVersion && <>
        <TouchableOpacity style={styles.privacyDisclosure} onPress={() => setHistoryDetailsExpanded((value) => !value)}
          accessibilityRole="button" accessibilityState={{ expanded: historyDetailsExpanded }}>
          <Text style={styles.link}>{t('showHistoryPrivacy')}</Text>
        </TouchableOpacity>
        {historyDetailsExpanded && <Text style={styles.small}>{t('historyRetentionDetails', { days: locationPolicy.retentionDays })}</Text>}
      </>}
      {button(label, confirmStartLive)}
    </>;
  }

  if (loading || error || !resident) return <ScreenState loading={loading} error={error} onBack={navigation?.canGoBack() ? navigation.goBack : undefined} />;
  const cancelOpen = !cancelled && status?.status !== 'closed' && result?.cancellableUntil && Date.parse(result.cancellableUntil) > Date.now();
  const terminalRequest = cancelled || status?.cancelled === true || status?.status === 'closed';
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

        {(!terminalRequest || result?.historyPolicyVersion) && <View style={styles.shareCard}>
          <Text style={styles.cardLabel}>{t('yourLocation')}</Text>
          {terminalRequest && result?.historyPolicyVersion && <Text style={styles.smallBody}>{t('historyConsentActive', {
            days: result.historyRetentionDays, version: result.historyPolicyVersion,
          })}</Text>}
          {initial?.pending ? <Text style={styles.smallBody}>{t('initialLocationChecking')}</Text>
            : initial?.shared ? <View>
              {initial.estimatedAddress
                ? <Text style={styles.smallBody}>{t('locEstimatedAddressLabel')}: {initial.estimatedAddress}</Text>
                : initial.latitude != null && initial.longitude != null
                  ? <Text style={styles.smallBody}>{t('locationCoordinates', {
                    value: `${Number(initial.latitude).toFixed(5)}, ${Number(initial.longitude).toFixed(5)}`,
                  })}</Text> : null}
              {(initial.accuracy != null || initial.capturedAt)
                ? <Text style={styles.smallBody}>{t('initialLocationSent', {
                  meters: initial.accuracy != null ? Math.round(initial.accuracy) : '—',
                  time: timeText(initial.capturedAt),
                })}</Text> : null}
              {landmark.trim() ? <Text style={styles.smallBody}>{t('locReportedLandmarkLabel')}: {landmark.trim()}</Text> : null}
              <Text style={styles.smallBody}>{t(initial.retained ? 'initialLocationRetained' : 'initialLocationNoLongerRetained')}</Text>
            </View>
            : initial?.shared === false ? <Text style={styles.smallBody}>{t('initialLocationNotShared')}</Text> : null}
          <Text style={styles.shareStatus} accessibilityLiveRegion="polite">{liveText()}</Text>
          {liveNotice ? <Text style={styles.small} accessibilityRole="alert">{liveNotice}</Text> : null}
          {!terminalRequest && liveActions()}
          {!terminalRequest && (initial?.shared || ['active', 'stale', 'paused', 'starting', 'stopFailed'].includes(live.status))
            ? button(t('removeTemporaryLocation'), confirmWithdrawLocationConsent, { danger: true }) : null}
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
        <View style={styles.shareCard}>
          <Text style={styles.cardLabel}>{t('location')}</Text>
          {capture.status === 'captured'
            ? <View>
              <View style={styles.capturedRow}>
                <Text style={[styles.smallBody, styles.capturedText]} accessibilityLiveRegion="polite">{t('locationCapturedMeta', {
                  meters: capture.point.accuracy != null ? Math.round(capture.point.accuracy) : '—', time: timeText(capture.point.capturedAt),
                })}</Text>
                <TouchableOpacity style={styles.removeButton} onPress={() => {
                  captureSequence.current += 1;
                  setCapture({ status: 'idle', point: null });
                }} accessibilityRole="button" accessibilityLabel={t('removeLocationLabel')}>
                  <Text style={styles.dangerText}>{t('removeLocation')}</Text>
                </TouchableOpacity>
              </View>
              {capture.resolvedAddress
                ? <View style={styles.addressPreview}>
                  <Text style={styles.addressPreviewLabel}>{t('locEstimatedAddress')}</Text>
                  <Text style={styles.smallBody}>{capture.resolvedAddress}</Text>
                  <TouchableOpacity accessibilityRole="link" onPress={() => Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {})}>
                    <Text style={styles.small}>{t('locAddressAttribution')}</Text>
                  </TouchableOpacity>
                </View>
                : <Text style={styles.small}>{t(capture.addressStatus === 'resolving'
                  ? 'addressLookupInProgress'
                  : capture.addressLookupConsented
                    ? capture.addressStatus === 'unavailable' ? 'addressLookupUnavailable'
                      : capture.addressStatus === 'not-saved' ? 'addressLookupLocationNotSaved'
                        : 'addressLookupAfterSubmission'
                    : 'addressLookupNotChosen')}</Text>}
              {!capture.resolvedAddress && <Text style={styles.smallBody}>{t('locationCoordinates', {
                value: `${Number(capture.point.latitude).toFixed(5)}, ${Number(capture.point.longitude).toFixed(5)}`,
              })}</Text>}
            </View>
            : button(capture.status === 'locating' ? t('gettingLocation') : t('useMyLocation'), captureLocation, { disabled: capture.status === 'locating' })}
          <Text style={styles.small}>{t('oneTimeLocationNote')}</Text>
        </View>
        <Text style={styles.smallBody}>{t('reportedAddressLabel')}</Text>
        <TextInput style={[styles.input, styles.shortInput]} maxLength={300} value={landmark} onChangeText={setLandmark} placeholder={t('reportedAddressPlaceholder')} />
        {locationPolicy?.enabled && <TouchableOpacity style={styles.consentRow}
          onPress={() => setHistoryChoice((value) => !value)}
          accessibilityRole="checkbox" accessibilityState={{ checked: historyChoice }}>
          <Text style={styles.check}>{historyChoice ? '☑' : '□'}</Text>
          <Text style={styles.smallBody}>{t('historyRetentionChoice', {
            days: locationPolicy.retentionDays, version: locationPolicy.policyVersion,
          })}</Text>
        </TouchableOpacity>}
        {locationPolicy?.enabled && <>
          <TouchableOpacity style={styles.privacyDisclosure} onPress={() => setHistoryDetailsExpanded((value) => !value)}
            accessibilityRole="button" accessibilityState={{ expanded: historyDetailsExpanded }}>
            <Text style={styles.link}>{t('showHistoryPrivacy')}</Text>
          </TouchableOpacity>
          {historyDetailsExpanded && <Text style={styles.small}>{t('historyRetentionDetails', { days: locationPolicy.retentionDays })}</Text>}
        </>}
        <TextInput style={styles.input} multiline maxLength={1000} value={note} onChangeText={setNote} placeholder={t('whatHappenedOptional')} />
        <TouchableOpacity style={styles.button} disabled={submitting} onPress={submitRequest} accessibilityRole="button">
          <Text style={styles.buttonText}>{submitting ? t('sending') : t('requestAssistanceButton')}</Text>
        </TouchableOpacity>
        <Text style={styles.small}>{t('locationOptionalNote')} <Text style={styles.link} onPress={() => Linking.openURL('mailto:qralalayhelp@gmail.com?subject=QRAlalay%20privacy%20request')}>{t('privacyQuestionsRequests')}</Text>.</Text>
      </View>}
      <Text style={styles.subtitle}>{t('needImmediateHelp')}</Text>
      <BarangayContactActions contacts={resident.contacts || []} barangayInfo={resident} heading compact />
      <TouchableOpacity style={styles.secondaryButton} onPress={() => call('911')} accessibilityRole="button"><Text style={styles.secondaryText}>{t('call911')}</Text></TouchableOpacity>
    </ScrollView>
    <AppModal visible={locationConsentVisible} title={t('oneTimeLocationConsentTitle')} tone="info"
      onClose={declineLocationConsent}
      actions={[
        { label: t('useMyLocation'), onPress: () => void collectLocationAfterConsent(), variant: 'primary' },
        { label: t('continueWithoutLocation'), onPress: declineLocationConsent, variant: 'text' },
      ]}>
      <Text style={styles.consentCopy}>{t('oneTimeLocationConsentShort')}</Text>
      {addressLookupEnabled ? <TouchableOpacity style={styles.consentRow} onPress={() => setAddressLookupChoice((value) => !value)}
        accessibilityRole="checkbox" accessibilityState={{ checked: addressLookupChoice }}>
        <Text style={styles.check}>{addressLookupChoice ? '☑' : '□'}</Text>
        <Text style={styles.smallBody}>{t('externalAddressLookupChoice')}</Text>
      </TouchableOpacity> : <Text style={styles.small}>{t('externalAddressLookupUnavailable')}</Text>}
      <TouchableOpacity style={styles.privacyDisclosure} onPress={() => setLocationPrivacyExpanded((value) => !value)}
        accessibilityRole="button" accessibilityState={{ expanded: locationPrivacyExpanded }}>
        <Text style={styles.link}>{locationPrivacyExpanded ? t('hideLocationPrivacy') : t('showLocationPrivacy')}</Text>
      </TouchableOpacity>
      {locationPrivacyExpanded && <View style={styles.privacyDetails}>
        <Text style={styles.small}>{locationPolicy?.enabled
          ? t('locationPrivacyDetailsEnabled', { days: locationPolicy.retentionDays })
          : t('locationPrivacyDetails')}</Text>
        {addressLookupEnabled && <Text style={styles.small}>{t('addressLookupPrivacyDetails')}</Text>}
      </View>}
    </AppModal>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background }, content: { padding: spacing.screen, paddingTop: 4, gap: 16, maxWidth: 600, width: '100%', alignSelf: 'center' },
  link: { fontSize: typography.body, fontFamily: 'Poppins_500Medium', color: colors.primary },
  title: { fontSize: typography.title, fontFamily: 'Poppins_700Bold', color: colors.primary , marginBottom: 8 }, subtitle: { fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', marginVertical: 12 },
  button: { padding: 16, backgroundColor: colors.primary, borderRadius: 12, alignItems: 'center', marginVertical: 12 , minHeight: spacing.control, justifyContent: 'center' }, buttonText: { fontSize: typography.body, color: colors.surface, fontFamily: 'Poppins_600SemiBold' },
  body: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', lineHeight: 27 },
  smallBody: { fontSize: typography.caption, fontFamily: 'Poppins_400Regular', color: colors.text, lineHeight: Math.ceil(typography.caption * 1.5), flexShrink: 1 },
  addressPreview: { gap: 3, marginTop: 8, padding: 10, borderRadius: 10, backgroundColor: colors.primarySoft },
  addressPreviewLabel: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold', color: colors.primary },
  consentCopy: { fontSize: typography.detail, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, lineHeight: Math.ceil(typography.detail * 1.5), textAlign: 'center', marginBottom: 8 },
  privacyDisclosure: { minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  privacyDetails: { gap: 10, padding: 12, borderRadius: 12, backgroundColor: colors.primarySoft },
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
