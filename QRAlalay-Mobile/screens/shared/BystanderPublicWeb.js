import { typography, spacing, colors } from '../../constants/theme';
import React, { useEffect, useRef, useState } from 'react';
import { AppState, Platform, View, StyleSheet, TouchableOpacity, ScrollView, Linking, Alert } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { api } from '../../services/api';
import ScreenState from "../../components/ScreenState";
import { activePublicRequests } from '../../services/activePublicRequests';

const PUBLIC_STATUS = { new: 'New Request', in_progress: 'In Progress', escalated: 'Escalated', closed: 'Closed' };

export default function BystanderPublicWeb({ route, navigation, session }) {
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
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [result, setResult] = useState(null);
  const [cancelled, setCancelled] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [shareLocationConsent, setShareLocationConsent] = useState(false);
  const [locationShareState, setLocationShareState] = useState('off');
  const [lastLocationAt, setLastLocationAt] = useState(null);
  const locationWatcher = useRef(null);
  const lastLocationUpdate = useRef(0);
  const locationHeartbeat = useRef(null);
  const latestSessionState = useRef(null);
  useEffect(() => {
    let active = true;
    clearLocationWatcher();
    setLoading(true); setResident(null); setError(null); setSubmitted(false); setNote(''); setLandmark(''); setStatus(null);
    setResult(null); setCancelled(false); setSecondsLeft(0);
    setShareLocationConsent(false); setLocationShareState('off'); setLastLocationAt(null);
    (async () => {
      try {
        let request = null;
        const effectiveToken = routeToken || null;
        if (!effectiveToken && requestId) request = await activePublicRequests.get(requestId, ownerId);
        const resolvedToken = effectiveToken || request?.qrToken;
        if (!resolvedToken) throw new Error('Please scan a current QR card issued by your barangay.');
        if (active) setQrToken(resolvedToken);
        const publicView = await api.getPublicQrView(resolvedToken);
        if (active) setResident(publicView);
        if (request) {
          if (active) {
            setResult({ cancelToken: request.requestToken, locationShareToken: request.locationShareToken, cancellableUntil: request.cancellableUntil });
            setSubmitted(true);
            setLastLocationAt(request.lastLocationAt ? new Date(request.lastLocationAt) : null);
          }
          const [requestStatus, locationStatus] = await Promise.all([
            api.getPublicAssistanceStatus(request.requestToken).catch(() => null),
            request.locationShareToken ? api.checkLocationShare(request.locationShareToken).catch(() => null) : null,
          ]);
          if (requestStatus?.cancelled || requestStatus?.status === 'closed') {
            await activePublicRequests.remove(request.id, ownerId);
            await api.forgetPublicRequest?.(request.requestToken);
            if (active) { setStatus(requestStatus); setCancelled(Boolean(requestStatus.cancelled)); setLocationShareState('stopped'); }
          } else if (active) {
            setStatus(requestStatus);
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
        if (current?.cancelled || current?.status === 'closed') {
          clearLocationWatcher();
          setLocationShareState('stopped');
          await activePublicRequests.remove(result.cancelToken, ownerId);
          await api.forgetPublicRequest?.(result.cancelToken);
        }
      } catch { /* Keep the last confirmed public status during a brief outage. */ }
    }, 20000);
    return () => clearInterval(timer);
  }, [result?.cancelToken, cancelled, status?.cancelled, status?.status, ownerId]);

  async function cancelAlert() {
    if (cancelling || !result?.cancelToken) return;
    setCancelling(true);
    try {
      const response = await api.cancelQrScan(result.cancelToken);
      if (response?.cancelled) { clearLocationWatcher(); setLocationShareState('stopped'); setCancelled(true); await activePublicRequests.remove(result.cancelToken, ownerId); }
      else {
        setResult((current) => (current ? { ...current, cancellableUntil: null } : current));
        Alert.alert('Cannot cancel', 'This alert can no longer be cancelled. Contact the barangay if it was a mistake.');
      }
    } catch (err) { Alert.alert('Could not cancel alert', err.message); }
    finally { setCancelling(false); }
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
      let started = await api.startLocationShare(locationToken);
      if (!started?.sharing && !didRenew && typeof api.renewLocationShare === 'function') {
        const renewed = await api.renewLocationShare(token, request.cancelToken);
        if (!renewed?.sharing || !renewed.locationToken) { setLocationShareState('stopped'); return; }
        locationToken = renewed.locationToken;
        setResult((current) => (current ? { ...current, locationShareToken: locationToken } : current));
        await activePublicRequests.update(request.cancelToken, ownerId, { locationShareToken: locationToken });
        started = await api.startLocationShare(locationToken);
      }
      if (!started?.sharing) { setLocationShareState('stopped'); return; }
      setLocationShareState('active');
      await activePublicRequests.update(request.cancelToken, ownerId, { locationState: 'active' });
      locationHeartbeat.current = setInterval(async () => {
        if (lastLocationUpdate.current && Date.now() - lastLocationUpdate.current > 120000) setLocationShareState('stale');
        try {
          const latest = await api.checkLocationShare(locationToken);
          if (!latest?.sharing) {
            clearLocationWatcher(); setLocationShareState('stopped');
            await activePublicRequests.update(request.cancelToken, ownerId, { locationState: 'stopped' }).catch(() => {});
            Alert.alert('Location sharing ended', 'Location sharing has ended. QRAlalay is no longer receiving your location updates.');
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
            Alert.alert('Location sharing ended', 'Location sharing has ended. QRAlalay is no longer receiving your location updates.');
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
    clearLocationWatcher();
    try {
      if (locationToken && typeof api.stopLocationShare === 'function') await api.stopLocationShare(locationToken);
      setLocationShareState('stopped');
      if (result?.cancelToken) await activePublicRequests.update(result.cancelToken, ownerId, { locationState: 'stopped' });
    } catch {
      setLocationShareState('stale');
      Alert.alert('Could not confirm that sharing stopped', 'Check your connection and try again. The session expires automatically after 30 minutes.');
    }
  }

  function confirmResumeLocationSharing() {
    const message = 'Resume temporary location sharing from this device? Updates pause when QRAlalay is in the background. You can stop sharing at any time.';
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(message)) void startLocationSharing(result);
      return;
    }
    Alert.alert('Resume location sharing?', message, [
      { text: 'Continue without location', style: 'cancel' },
      { text: 'Resume sharing', onPress: () => startLocationSharing(result) },
    ]);
  }

  useEffect(() => {
    const listener = AppState.addEventListener('change', (next) => {
      if (next !== 'active' && locationShareState === 'active') {
        clearLocationWatcher(); setLocationShareState('paused');
        if (result?.cancelToken) void activePublicRequests.update(result.cancelToken, ownerId, { locationState: 'paused' });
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
    if (submitting || submitted) return;
    setSubmitting(true);
    try {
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
      setResult(submittedRequest);
      setSubmitted(true);
      if (submittedRequest?.cancelToken) await activePublicRequests.save({
        id: submittedRequest.cancelToken,
        ownerId,
        qrToken: token,
        publicName: resident?.displayName || null,
        requestToken: submittedRequest.cancelToken,
        locationShareToken: submittedRequest.locationShareToken || null,
        cancellableUntil: submittedRequest.cancellableUntil || null,
        locationState: shareLocationConsent ? initialLocation ? 'active' : 'unavailable' : 'off',
        lastLocationAt: null,
      });
      if (shareLocationConsent && initialLocation) {
        setLocationShareState('active'); void startLocationSharing(submittedRequest, initialLocation);
      } else setLocationShareState(shareLocationConsent ? 'unavailable' : 'off');
    } catch (err) { Alert.alert('Could not send the request', err.message); }
    finally { setSubmitting(false); }
  }

  async function checkStatus() {
    if (checking || !result?.cancelToken) return;
    if (typeof api.getPublicAssistanceStatus !== 'function') {
      Alert.alert('Status unavailable', 'Checking request status is not available in this backend mode.');
      return;
    }
    setChecking(true);
    try {
      const nextStatus = await api.getPublicAssistanceStatus(result.cancelToken);
      setStatus(nextStatus);
      if (nextStatus?.cancelled || nextStatus?.status === 'closed') {
        clearLocationWatcher(); setLocationShareState('stopped');
        await activePublicRequests.remove(result.cancelToken, ownerId);
        await api.forgetPublicRequest?.(result.cancelToken);
      }
    }
    catch (err) { Alert.alert('Could not check status', err.message); }
    finally { setChecking(false); }
  }

  async function call(number) {
    try { await Linking.openURL(`tel:${number.replace(/[^+\d]/g, '')}`); }
    catch { Alert.alert('Unable to call', `Please dial ${number} on your phone.`); }
  }

  if (loading || error || !resident) return <ScreenState loading={loading} error={error} onBack={navigation?.canGoBack() ? navigation.goBack : undefined} />;
  return <SafeAreaView style={styles.container}>
    <ScrollView contentContainerStyle={styles.content}>
      {navigation?.canGoBack() && <Text style={[styles.link, { paddingVertical: 4, minHeight: 44 }]} onPress={() => navigation.goBack()}>‹ Back</Text>}
      <Text style={styles.title}>QRAlalay</Text>
      <Text style={styles.subtitle}>Help a resident</Text>
      <Text style={styles.body}>Valid resident card{resident.barangayName ? ` · Barangay ${resident.barangayName}` : ''}</Text>
      {/* Shown only when the barangay approved public disclosure for this resident. */}
      {resident.displayName ? <Text style={styles.body}>Name: {resident.displayName}</Text> : null}
      {resident.assistanceInstructions ? <Text style={styles.body}>How to help: {resident.assistanceInstructions}</Text> : null}
      {submitted ? <View>
        <Text style={styles.subtitle}>{cancelled ? 'Your request was cancelled. The barangay may already have been notified.' : 'Your assistance request was sent to the barangay.'}</Text>
        {!cancelled && <Text style={styles.body}>This does not contact emergency services. Call 911 if anyone is in immediate danger.</Text>}
        {!cancelled && <View style={styles.shareCard}>
          <Text style={styles.shareStatus}>{locationShareState === 'active' ? 'Live location sharing is on' : locationShareState === 'paused' ? 'Location updates paused while the app is inactive' : locationShareState === 'stale' ? 'Location is stale or temporarily unavailable' : locationShareState === 'stopped' ? 'Location sharing has ended' : locationShareState === 'unavailable' ? 'Location unavailable; your assistance request remains active' : 'Location was not shared'}</Text>
          <Text style={styles.small}>This is your device location, not necessarily the resident’s exact location. QRAlalay receives updates only while the app is active and the temporary session is valid.</Text>
          {lastLocationAt && <Text style={styles.small}>Last successful update: {lastLocationAt.toLocaleString()}</Text>}
          {locationShareState === 'active' ? <TouchableOpacity style={styles.shareCardButton} onPress={stopLocationSharing}><Text style={styles.secondaryText}>Stop Sharing Location</Text></TouchableOpacity>
            : ['paused', 'stale'].includes(locationShareState) ? <View>
              <TouchableOpacity style={styles.shareCardButton} onPress={confirmResumeLocationSharing}><Text style={styles.secondaryText}>{locationShareState === 'paused' ? 'Resume Sharing Location' : 'Retry Location Sharing'}</Text></TouchableOpacity>
              <TouchableOpacity style={styles.shareCardButton} onPress={stopLocationSharing}><Text style={styles.secondaryText}>Stop Sharing Location</Text></TouchableOpacity>
            </View>
            : <TouchableOpacity style={styles.shareCardButton} onPress={() => {
              const message = 'Share your location to help barangay personnel and the assigned responder find you and the resident. Your location will be shared temporarily during this assistance request. You can stop sharing at any time.';
              if (locationShareState === 'stale') { confirmResumeLocationSharing(); return; }
              if (['stopped', 'off'].includes(locationShareState)) {
                if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
                  if (window.confirm(message)) void startLocationSharing(result);
                  return;
                }
                Alert.alert('Share your location?', message, [
                  { text: 'Continue Without Location', style: 'cancel' },
                  { text: 'Start Sharing Location', onPress: () => startLocationSharing(result) },
                ]);
              } else startLocationSharing(result);
            }}><Text style={styles.secondaryText}>Start Sharing Location</Text></TouchableOpacity>}
        </View>}
        {status ? <Text style={styles.body}>Status: {status.cancelled ? 'Cancelled' : PUBLIC_STATUS[status.status] || 'Received'}</Text> : null}
        {!cancelled && <TouchableOpacity style={styles.secondaryButton} disabled={checking} onPress={checkStatus}>
          <Text style={styles.secondaryText}>{checking ? 'Checking…' : 'Check request status'}</Text>
        </TouchableOpacity>}
        {!cancelled && secondsLeft > 0 && <TouchableOpacity style={styles.secondaryButton} disabled={cancelling} onPress={cancelAlert}>
          <Text style={styles.secondaryText}>{cancelling ? 'Cancelling…' : `Cancel mistaken request (${secondsLeft}s)`}</Text>
        </TouchableOpacity>}
      </View> : <View>
        <Text style={styles.body}>Send an assistance request to the barangay. Location permission is optional; you can still submit without it.</Text>
        <TextInput style={[styles.input, styles.shortInput]} maxLength={300} value={landmark} onChangeText={setLandmark} placeholder="Where is the resident? Landmark (optional)" />
        <TextInput style={styles.input} multiline maxLength={1000} value={note} onChangeText={setNote} placeholder="What happened? (optional)" />
        <TouchableOpacity style={styles.consentRow} onPress={() => setShareLocationConsent((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: shareLocationConsent }}>
          <Text style={styles.check}>{shareLocationConsent ? '☑' : '□'}</Text><Text style={styles.body}>I consent to temporarily share this device’s location during this assistance request.</Text>
        </TouchableOpacity>
        <Text style={styles.small}>Share your location to help barangay personnel and the assigned responder find you and the resident. Your location will be shared temporarily during this assistance request. You can stop sharing at any time. Continue without location is always available.</Text>
        <TouchableOpacity style={styles.button} disabled={submitting} onPress={submitRequest} accessibilityRole="button"><Text style={styles.buttonText}>{submitting ? 'Sending…' : shareLocationConsent ? 'Request Assistance and Start Sharing Location' : 'Continue Without Location'}</Text></TouchableOpacity>
      </View>}
      <Text style={styles.subtitle}>Need immediate help?</Text>
      {(resident.contacts || []).slice(0, 1).map((contact) => (
        <TouchableOpacity key={contact.phone} style={styles.secondaryButton} onPress={() => call(contact.phone)} accessibilityRole="button">
          <Text style={styles.secondaryText}>Call Barangay · {contact.label}</Text>
        </TouchableOpacity>
      ))}
      {!(resident.contacts || []).length ? <Text style={styles.small}>No verified barangay phone number is available. Call 911 for an immediate emergency.</Text> : null}
      <TouchableOpacity style={styles.secondaryButton} onPress={() => call('911')} accessibilityRole="button"><Text style={styles.secondaryText}>Call 911</Text></TouchableOpacity>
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
