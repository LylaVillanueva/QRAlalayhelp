import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import Text from './AppText';
import { colors, spacing, typography } from '../constants/theme';
import { api } from '../services/api';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';
import { locationAddressKey, resolveNativeAddress } from '../utils/locationAddress';
const {
  OPENFREEMAP_ATTRIBUTION,
  boundsForLocations,
  coordinatesForMap,
  directionsUrlForLocation,
  locationState,
  resolveMapStyleUrl,
} = require('../utils/locationMapUtils');
const {
  groupRequesterHistory, markerKind, normalizeCaseLocationEvents, recordKey, sanitizeLocationRpcError,
} = require('../utils/locationHistory');
const { buildLocationSummary } = require('../utils/locationPresentation');

let MapLibre = null;
if (Platform.OS !== 'web' && Constants.appOwnership !== 'expo') {
  try { MapLibre = require('@maplibre/maplibre-react-native'); } catch { /* Expo Go and unlinked preview clients keep the list fallback. */ }
}
const NativeMap = MapLibre?.Map;
const NativeCamera = MapLibre?.Camera;
const NativeMarker = MapLibre?.Marker;
const MAP_STYLE_URL = resolveMapStyleUrl(process.env.EXPO_PUBLIC_MAP_STYLE_URL);
const MAP_LOAD_TIMEOUT_MS = 15000;

function coordinatesText(latitude, longitude) {
  return `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
}

function when(value) {
  const date = new Date(value || '');
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : null;
}

// Status of one returned point, from the server's record_state.
function pointStateLabel(point, t) {
  if (point?.source === 'scan') return t('locScanNotLive');
  switch (point?.recordState) {
    case 'initial': return t('locStateInitial');
    case 'live': return t('locLive');
    case 'stale': return t('locStale');
    case 'last_known': return t('locLastKnown');
    case 'historical': return t('locHistorical');
    default: return t('locUnavailable');
  }
}

// Status of a requester: the current sharing row wins, then the latest point.
function requesterState(group) {
  if (group.current) {
    const state = locationState(group.current);
    if (state !== 'unavailable' || !group.latest) {
      if (state === 'unavailable' && group.initial) return 'initial';
      return state;
    }
  }
  if (group.latest) return group.latest.recordState || 'unavailable';
  if (group.initial) return 'initial';
  return 'unavailable';
}

function requesterStateLabel(state, t) {
  if (state === 'live') return t('locLive');
  if (state === 'stale') return t('locStale');
  if (state === 'last_known') return t('locLastKnown');
  if (state === 'historical') return t('locHistorical');
  if (state === 'initial') return t('locStateInitial');
  if (state === 'stopped') return t('locStopped');
  return t('locUnavailable');
}

function historyStatusLabel(status, t) {
  const keys = {
    history_available: 'locStatusHistoryAvailable',
    temporary_location_available: 'locStatusTemporaryAvailable',
    no_location_submitted: 'locNoRequesterLocation',
    retention_declined: 'locStatusRetentionDeclined',
    retention_expired: 'locStatusRetentionExpired',
    evidence_deleted: 'locStatusEvidenceDeleted',
    retention_withdrawn: 'locStatusRetentionWithdrawn',
    retention_disabled: 'locStatusRetentionDisabled',
    history_unavailable: 'locStatusHistoryUnclear',
  };
  return t(keys[status] || 'locStatusHistoryUnclear');
}

function pointTitle(point, kind, t) {
  if (point.source === 'scan') return t('locInitialScan');
  if (kind === 'initial') return t('locPointInitial');
  if (kind === 'latest') return t('locPointLatest');
  if (point.recordState === 'historical' && point.recordType === 'legacy_snapshot') return t('locPointRetained');
  return point.sequence != null ? t('locPointUpdate', { number: point.sequence }) : t('locPointRetained');
}

function requesterLabel(group, t) {
  if (group.scan) return t('locInitialScan');
  return group.requesterNumber == null ? t('locRequester') : t('locRequesterN', { number: group.requesterNumber });
}

function stateColor(state) {
  if (state === 'live') return colors.successInk;
  if (state === 'stale') return colors.warningInk;
  return colors.textSecondary;
}

export default function CaseLocationCard({ alert, allowRequesterLocations = false }) {
  const { t } = useAccessibilitySettings();
  const [currentRows, setCurrentRows] = useState([]);
  const [historyRows, setHistoryRows] = useState([]);
  const [historyStatusRows, setHistoryStatusRows] = useState([]);
  const [historyUnavailable, setHistoryUnavailable] = useState(false);
  const [historyStatusUnavailable, setHistoryStatusUnavailable] = useState(false);
  const [historyErrorCode, setHistoryErrorCode] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRefreshCount, setHistoryRefreshCount] = useState(0);
  const [caseEvents, setCaseEvents] = useState([]);
  const [caseEventsUnavailable, setCaseEventsUnavailable] = useState(false);
  const [caseEventsLoading, setCaseEventsLoading] = useState(false);
  const isClosedOrWithdrawn = alert.status === 'closed' || alert.outcome === 'cancelled';
  const [selectedRequester, setSelectedRequester] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(isClosedOrWithdrawn);
  const [allPointsOpen, setAllPointsOpen] = useState(false);
  const [localAddresses, setLocalAddresses] = useState({});
  const [loading, setLoading] = useState(true);
  const [refreshUnavailable, setRefreshUnavailable] = useState(false);
  const [refreshErrorCode, setRefreshErrorCode] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [mapRetry, setMapRetry] = useState(0);
  const cameraRef = useRef(null);
  const mapLoadTimer = useRef(null);
  const lastFitSignature = useRef('');
  const historyRequest = useRef(0);
  const caseEventsRequest = useRef(0);
  const attemptedAddressKeys = useRef(new Set());

  function clearMapLoadTimer() {
    if (mapLoadTimer.current) clearTimeout(mapLoadTimer.current);
    mapLoadTimer.current = null;
  }
  function startMapLoadTimer() {
    clearMapLoadTimer();
    mapLoadTimer.current = setTimeout(() => {
      mapLoadTimer.current = null;
      setMapReady(false);
      setMapUnavailable(true);
    }, MAP_LOAD_TIMEOUT_MS);
  }
  function finishMapLoad() { clearMapLoadTimer(); setMapReady(true); setMapUnavailable(false); }
  function failMapLoad() { clearMapLoadTimer(); setMapReady(false); setMapUnavailable(true); }
  function retryMap() {
    clearMapLoadTimer();
    lastFitSignature.current = '';
    setMapReady(false);
    setMapUnavailable(false);
    setMapRetry((value) => value + 1);
  }

  useEffect(() => {
    setCurrentRows([]);
    setHistoryRows([]);
    setHistoryStatusRows([]);
    setHistoryUnavailable(false);
    setHistoryStatusUnavailable(false);
    setHistoryErrorCode('');
    setHistoryLoading(false);
    setCaseEvents([]);
    setCaseEventsUnavailable(false);
    setCaseEventsLoading(false);
    setSelectedRequester(null);
    setSelectedPoint(null);
    setDetailsOpen(alert.status === 'closed' || alert.outcome === 'cancelled');
    setAllPointsOpen(false);
    setLocalAddresses({});
    attemptedAddressKeys.current = new Set();
    historyRequest.current += 1;
    caseEventsRequest.current += 1;
    setMapReady(false);
    setMapUnavailable(false);
    setRefreshUnavailable(false);
    setRefreshErrorCode('');
    clearMapLoadTimer();
    lastFitSignature.current = '';
    return clearMapLoadTimer;
  }, [alert.id]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        if (allowRequesterLocations) {
          if (typeof api.listCaseRequestLocations !== 'function') throw new Error('unavailable');
          const current = await api.listCaseRequestLocations(alert.id);
          if (!active) return;
          setCurrentRows(Array.isArray(current) ? current : []);
          setRefreshUnavailable(false);
          setRefreshErrorCode('');
        } else if (typeof api.getCaseLiveLocation === 'function') {
          const value = await api.getCaseLiveLocation(alert.id);
          if (active) {
            setCurrentRows(value ? [{ ...value, requesterNumber: 1 }] : []);
            setRefreshUnavailable(false);
            setRefreshErrorCode('');
          }
        } else if (active) {
          setCurrentRows([]);
        }
      } catch (error) {
        if (active) {
          const rpcName = allowRequesterLocations ? 'list_case_request_locations' : 'get_case_shared_location';
          setRefreshErrorCode(sanitizeLocationRpcError(rpcName, error).code);
          setRefreshUnavailable(true);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    void refresh();
    const timer = setInterval(refresh, 20000);
    return () => { active = false; clearInterval(timer); };
  }, [alert.id, allowRequesterLocations]);

  // Load authorized history, stored estimated addresses, and status once on
  // mount (and on manual Refresh) so both live addresses and withdrawn/closed
  // historical locations appear immediately without extra taps.
  useEffect(() => {
    if (!allowRequesterLocations) return undefined;
    let active = true;
    const requestId = ++historyRequest.current;
    const load = async () => {
      setHistoryLoading(true);
      setHistoryErrorCode('');
      const [history, status] = await Promise.allSettled([
        typeof api.listCaseLocationHistory === 'function'
          ? api.listCaseLocationHistory(alert.id) : Promise.reject(new Error('unavailable')),
        typeof api.listCaseLocationHistoryStatus === 'function'
          ? api.listCaseLocationHistoryStatus(alert.id) : Promise.reject(new Error('unavailable')),
      ]);
      if (!active || requestId !== historyRequest.current) return;
      if (history.status === 'fulfilled') {
        setHistoryRows(Array.isArray(history.value) ? history.value : []);
        setHistoryUnavailable(false);
      } else {
        setHistoryUnavailable(true);
        setHistoryErrorCode(sanitizeLocationRpcError('list_case_location_history_with_addresses', history.reason).code);
      }
      if (status.status === 'fulfilled') {
        setHistoryStatusRows(Array.isArray(status.value) ? status.value : []);
        setHistoryStatusUnavailable(false);
      } else {
        setHistoryStatusUnavailable(true);
      }
      const failures = [
        history.status === 'rejected'
          ? sanitizeLocationRpcError('list_case_location_history_with_addresses', history.reason) : null,
        status.status === 'rejected'
          ? sanitizeLocationRpcError('list_case_location_history_status', status.reason) : null,
      ].filter(Boolean);
      const safeFailure = failures.find((failure) => failure.code === '42501' || failure.code === 'HTTP_403')
        || failures[0] || null;
      setHistoryErrorCode(safeFailure?.code || '');
      setHistoryLoading(false);
    };
    void load();
    return () => { active = false; };
  }, [alert.id, allowRequesterLocations, historyRefreshCount]);

  useEffect(() => {
    if (!allowRequesterLocations) return undefined;
    let active = true;
    const requestId = ++caseEventsRequest.current;
    const load = async () => {
      setCaseEventsLoading(true);
      setCaseEventsUnavailable(false);
      try {
        if (typeof api.getCaseHistory !== 'function') throw new Error('unavailable');
        const rows = await api.getCaseHistory(alert.id);
        if (active && requestId === caseEventsRequest.current) setCaseEvents(normalizeCaseLocationEvents(rows));
      } catch {
        if (active && requestId === caseEventsRequest.current) setCaseEventsUnavailable(true);
      } finally {
        if (active && requestId === caseEventsRequest.current) setCaseEventsLoading(false);
      }
    };
    void load();
    return () => { active = false; };
  }, [alert.id, allowRequesterLocations, historyRefreshCount]);

  // Current eligible points and authorized history are always merged. History
  // retention status does not decide whether an unexpired active point can be
  // shown, and current rows are never relabeled as initial points.
  const groups = useMemo(() => {
    const requesterRows = [...currentRows];
    for (const status of historyStatusRows) {
      if (status.requesterNumber == null || requesterRows.some((row) => Number(row.requesterNumber) === status.requesterNumber)) continue;
      requesterRows.push({ requesterNumber: status.requesterNumber, activeRequestCount: 0, state: 'unavailable' });
    }
    return groupRequesterHistory(requesterRows, historyRows);
  }, [currentRows, historyRows, historyStatusRows]);

  const groupKey = (group) => (group.scan ? 'scan' : `requester-${group.requesterNumber ?? 'none'}`);
  const group = groups.find((item) => groupKey(item) === selectedRequester)
    || groups.find((item) => ['live', 'stale'].includes(requesterState(item)))
    || groups.find((item) => item.records.length)
    || groups[0] || null;
  const points = group?.records || [];
  const point = points.find((item) => recordKey(item) === selectedPoint) || group?.latest || group?.initial || points[points.length - 1] || null;
  const mapPoints = useMemo(() => {
    const candidates = [group?.initial, group?.latest, point].filter(Boolean);
    const seen = new Set();
    return candidates.filter((item) => {
      const key = recordKey(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [group, point]);
  const summaryPoints = useMemo(() => {
    const candidates = [group?.initial, group?.latest].filter(Boolean);
    const seen = new Set();
    return candidates.filter((item) => {
      const key = recordKey(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [group]);
  const additionalPoints = points.filter((item) => !summaryPoints.some((summary) => recordKey(summary) === recordKey(item)));
  const resolvedAddressFor = (item) => {
    if (!item) return '';
    if (typeof item.estimatedAddress === 'string' && item.estimatedAddress.trim()) return item.estimatedAddress.trim();
    const key = locationAddressKey(item);
    return key && localAddresses[key] ? localAddresses[key] : '';
  };
  const pointWithResolvedAddress = point ? { ...point, estimatedAddress: resolvedAddressFor(point) || null } : null;
  const pointHasServerAddress = Boolean(typeof point?.estimatedAddress === 'string' && point.estimatedAddress.trim());
  const locationSummary = buildLocationSummary(pointWithResolvedAddress);
  const activeRequestCount = allowRequesterLocations
    ? Number(currentRows[0]?.activeRequestCount || historyRows[0]?.active_request_count || 0)
    : null;
  const markerSignature = `${group ? groupKey(group) : ''}:${mapPoints.map(recordKey).join('|')}`;

  // On Android/iOS, resolve any displayed coordinate that does not yet have a
  // server-stored estimated address via the device's own OS geocoder (cached by
  // coordinate key; never requests GPS permission or calls external Photon).
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const targets = [point, ...summaryPoints].filter((item) => {
      if (!item || (typeof item.estimatedAddress === 'string' && item.estimatedAddress.trim())) return false;
      const key = locationAddressKey(item);
      return Boolean(key && !attemptedAddressKeys.current.has(key));
    });
    if (!targets.length) return undefined;
    let active = true;
    (async () => {
      for (const target of targets) {
        const key = locationAddressKey(target);
        if (!key || attemptedAddressKeys.current.has(key)) continue;
        attemptedAddressKeys.current.add(key);
        const resolved = await resolveNativeAddress(Location, Platform.OS, target);
        if (!active) return;
        if (resolved.status === 'resolved' && resolved.address) {
          setLocalAddresses((current) => (current[key] === resolved.address ? current : { ...current, [key]: resolved.address }));
        }
      }
    })();
    return () => { active = false; };
  }, [alert.id, point?.latitude, point?.longitude, point?.estimatedAddress, summaryPoints]);

  useEffect(() => {
    if (!NativeMap || !NativeCamera || !NativeMarker || !mapPoints.length || mapUnavailable) {
      clearMapLoadTimer();
      return undefined;
    }
    startMapLoadTimer();
    return clearMapLoadTimer;
  }, [alert.id, mapPoints.length > 0, mapRetry, mapUnavailable]);

  useEffect(() => {
    if (!mapReady || !cameraRef.current || !mapPoints.length || markerSignature === lastFitSignature.current) return;
    lastFitSignature.current = markerSignature;
    if (mapPoints.length > 1) {
      const bounds = boundsForLocations(mapPoints);
      if (bounds) cameraRef.current.fitBounds(bounds, { padding: { top: 36, right: 36, bottom: 36, left: 36 }, duration: 350 });
    } else {
      const center = coordinatesForMap(mapPoints[0]);
      if (center) cameraRef.current.easeTo({ center, zoom: 15, duration: 350 });
    }
  }, [mapReady, markerSignature, mapPoints]);

  useEffect(() => {
    if (!selectedPoint || !mapReady || !point || !cameraRef.current) return;
    const center = coordinatesForMap(point);
    if (center) cameraRef.current.easeTo({ center, zoom: 16, duration: 350 });
  }, [selectedPoint, mapReady, point?.latitude, point?.longitude]);

  async function directions() {
    const url = directionsUrlForLocation(point);
    if (!url) return;
    try { await Linking.openURL(url); }
    catch { AppAlert.error(t('locDirectionsFailed'), t('locDirectionsFailedBody')); }
  }

  const hasNativeMap = NativeMap && NativeCamera && NativeMarker;
  const kindOf = (item) => markerKind(item, group?.latest);
  const groupState = group ? requesterState(group) : 'unavailable';
  const groupHistoryStatus = group
    ? historyStatusRows.find((row) => row.requesterNumber === group.requesterNumber) || null
    : null;

  const eventTitleKey = {
    request_withdrawn: 'locEventRequesterWithdrew',
    all_requests_withdrawn: 'locEventAllRequestsWithdrawn',
    case_closed: 'locEventCaseClosed',
    case_reopened: 'locEventCaseReopened',
  };
  const historyStatusCopy = groupHistoryStatus
    ? historyStatusLabel(groupHistoryStatus.historyStatus, t)
    : historyStatusUnavailable ? t('locHistoryStatusUnavailable')
      : detailsOpen ? t('locStatusHistoryUnclear') : t('locOpenHistoryToCheck');

  return <View style={styles.card}>
    <View style={styles.headingRow}>
      <Text style={styles.title}>{t('location')}</Text>
      {allowRequesterLocations && <Text style={styles.requestCount}>
        {t(activeRequestCount === 1 ? 'locActiveRequestOne' : 'locActiveRequests', { count: activeRequestCount })}
      </Text>}
    </View>
    <Text style={styles.disclaimer}>{t('locDisclaimer')}</Text>

    {groups.length > 1 && <View style={styles.tabs} accessibilityRole="tablist">
      {groups.map((item) => {
        const selected = group && groupKey(item) === groupKey(group);
        const state = item.scan ? 'unavailable' : requesterState(item);
        return <TouchableOpacity key={groupKey(item)} style={[styles.tab, selected && styles.tabSelected]}
          accessibilityRole="tab" accessibilityState={{ selected }}
          accessibilityLabel={`${requesterLabel(item, t)}, ${item.scan ? t('locScanNotLive') : requesterStateLabel(state, t)}`}
          onPress={() => { setSelectedRequester(groupKey(item)); setSelectedPoint(null); setAllPointsOpen(false); }}>
          <View style={[styles.tabDot, { backgroundColor: stateColor(state) }]} />
          <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{requesterLabel(item, t)}</Text>
        </TouchableOpacity>;
      })}
    </View>}

    {refreshUnavailable && <Text style={styles.error}>
      {t('locRefreshFailed')}{refreshErrorCode ? ` (${refreshErrorCode})` : ''}
    </Text>}
    {loading && !currentRows.length && !historyRows.length ? <View style={styles.loading}>
      <ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text>
    </View> : null}

    {!loading && group && !point ? <View style={styles.summary}>
      <Text style={[styles.status, { color: stateColor(groupState) }]}>{requesterStateLabel(groupState, t)}</Text>
      {group.current?.locationDescription ? <Text style={styles.address}>{group.current.locationDescription}</Text> : null}
      <Text style={styles.meta}>{historyStatusCopy}</Text>
    </View> : null}
    {!loading && !group ? <View style={styles.summary}>
      {alert.scan_address || alert.location
        ? <>
          <Text style={styles.address}>{alert.scan_address || alert.location}</Text>
          <Text style={styles.meta}>{t('locReportedAddress')}</Text>
        </>
        : <Text style={styles.meta}>{historyStatusUnavailable ? t('locHistoryStatusUnavailable') : t('locClosedNoHistory')}</Text>}
    </View> : null}

    {point && <View style={styles.summary}>
      {locationSummary.estimatedAddress
        ? <>
          <Text style={styles.summaryLabel}>{t('locEstimatedAddressLabel')}</Text>
          <Text style={styles.address}>{locationSummary.estimatedAddress}</Text>
          <Text style={styles.meta}>{pointHasServerAddress ? t('locAddressAttribution') : t('locEstimatedAddress')}</Text>
        </>
        : <>
          <Text style={styles.summaryLabel}>{t('locCoordinatesFallbackLabel')}</Text>
          <Text style={styles.coordinates}>{t('locCoordinates', { value: locationSummary.coordinates || coordinatesText(point.latitude, point.longitude) })}</Text>
        </>}
      {locationSummary.landmark ? <>
        <Text style={styles.summaryLabel}>{t('locReportedLandmarkLabel')}</Text>
        <Text style={styles.address}>{locationSummary.landmark}</Text>
      </> : null}
      <View style={styles.primaryMeta}>
        <Text style={[styles.status, { color: stateColor(groupState) }]}>{requesterStateLabel(groupState, t)}</Text>
        {locationSummary.updatedAt && <Text style={styles.meta}>{t('locLastUpdated', { time: when(locationSummary.updatedAt) })}</Text>}
        {locationSummary.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(locationSummary.accuracyMeters) })}</Text>}
        {point.retentionExpiresAt && point.policyVersion
          ? <Text style={styles.meta}>{t('locExpiresAt', { date: new Date(point.retentionExpiresAt).toLocaleDateString() })}</Text> : null}
      </View>
    </View>}

    {mapPoints.length > 0 && !hasNativeMap ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locMapPreviewUnavailable')}</Text>
      <Text style={styles.meta}>{t('locMapPreviewUnavailableBody')}</Text>
    </View> : null}
    {mapPoints.length > 0 && hasNativeMap && mapUnavailable ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locTilesUnavailable')}</Text>
      <Text style={styles.meta}>{t('locTilesUnavailableBody')}</Text>
      <TouchableOpacity style={styles.retryButton} accessibilityRole="button" onPress={retryMap}>
        <Text style={styles.buttonText}>{t('locRetryMap')}</Text>
      </TouchableOpacity>
    </View> : null}
    {mapPoints.length > 0 && hasNativeMap && !mapUnavailable ? <NativeMap
      key={`case-location-map-${alert.id}-${mapRetry}`}
      style={styles.map}
      mapStyle={MAP_STYLE_URL}
      attribution
      attributionPosition={{ bottom: 8, right: 8 }}
      logo={false}
      onWillStartLoadingMap={startMapLoadTimer}
      onDidFinishRenderingMapFully={finishMapLoad}
      onDidFailLoadingMap={failMapLoad}>
      <NativeCamera ref={cameraRef} initialViewState={{ center: coordinatesForMap(point || mapPoints[0]), zoom: 14 }} />
      {/* The selected requester is isolated; only its initial/latest and selected point appear. */}
      {mapPoints.map((item) => {
        const kind = kindOf(item);
        const selected = point && recordKey(item) === recordKey(point);
        const color = stateColor(item.recordState) === colors.textSecondary ? colors.primary : stateColor(item.recordState);
        return <NativeMarker key={recordKey(item)} id={recordKey(item)} lngLat={coordinatesForMap(item)} selected={selected}
          onPress={() => setSelectedPoint(recordKey(item))}
          accessibilityRole="button" accessibilityLabel={`${pointTitle(item, kind, t)}, ${pointStateLabel(item, t)}`}>
          {kind === 'initial'
            ? <View style={[styles.ring, { borderColor: color }, selected && styles.markerSelected]} />
            : kind === 'intermediate'
              ? <View style={[styles.dot, { backgroundColor: color }, selected && styles.markerSelected]} />
              : <View style={[styles.pin, { backgroundColor: color }, selected && styles.markerSelected]}>
                <Text style={styles.pinText}>{group?.requesterNumber ?? '•'}</Text>
              </View>}
        </NativeMarker>;
      })}
    </NativeMap> : null}
    {mapPoints.length > 0 && <Text style={styles.mapAttribution}>{OPENFREEMAP_ATTRIBUTION}</Text>}
    {point && <TouchableOpacity style={styles.button} accessibilityRole="button" onPress={directions}>
      <Text style={styles.buttonText}>{t('locDirections')}</Text>
    </TouchableOpacity>}

    {allowRequesterLocations && <>
      <TouchableOpacity style={styles.detailsToggle} accessibilityRole="button"
        accessibilityState={{ expanded: detailsOpen }} onPress={() => {
          const open = !detailsOpen;
          setDetailsOpen(open);
          if (open) setAllPointsOpen(false);
        }}>
        <Text style={styles.buttonText}>{detailsOpen ? t('locHideHistory') : t('locHistorySection')}</Text>
      </TouchableOpacity>
      {detailsOpen && <View style={styles.historyPanel}>
        <View style={styles.historyHeading}>
          <Text style={styles.historyTitle}>{t('locHistorySection')}</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => setHistoryRefreshCount((value) => value + 1)}>
            <Text style={styles.historyRefresh}>{t('refresh')}</Text>
          </TouchableOpacity>
        </View>
        {historyLoading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text></View>}
        {historyUnavailable && <Text style={styles.error}>
          {historyErrorCode === '42501' || historyErrorCode === 'HTTP_403'
            ? t('locHistoryNotAuthorized') : `${t('locHistoryUnavailable')}${historyErrorCode ? ` (${historyErrorCode})` : ''}`}
        </Text>}
        {historyStatusUnavailable && !historyUnavailable && <Text style={styles.error}>
          {historyErrorCode === '42501' || historyErrorCode === 'HTTP_403'
            ? t('locHistoryNotAuthorized') : `${t('locHistoryStatusUnavailable')}${historyErrorCode ? ` (${historyErrorCode})` : ''}`}
        </Text>}
        {!historyUnavailable && !historyStatusUnavailable && <Text style={styles.meta}>{historyStatusCopy}</Text>}
        {groupHistoryStatus?.locationSubmissionStatus === 'unknown'
          ? <Text style={styles.meta}>{t('locSubmissionUnknown')}</Text> : null}

        {summaryPoints.length > 0 && <View style={styles.historySection}>
          {summaryPoints.map((item) => {
            const kind = kindOf(item);
            const selected = point && recordKey(item) === recordKey(point);
            return <TouchableOpacity key={recordKey(item)} style={[styles.historyRow, selected && styles.historyRowSelected]}
              accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setSelectedPoint(recordKey(item))}>
              <View style={styles.timelineMarker}>
                {kind === 'initial' ? <View style={styles.ringSmall} /> : <View style={styles.pinSmall} />}
              </View>
              <View style={styles.timelineCopy}>
                <Text style={styles.timelineTitle}>{pointTitle(item, kind, t)}</Text>
                {resolvedAddressFor(item)
                  ? <Text style={styles.historyAddress}>{resolvedAddressFor(item)}</Text>
                  : <Text style={styles.meta}>{t('locCoordinates', { value: coordinatesText(item.latitude, item.longitude) })}</Text>}
                {when(item.serverReceivedAt) && <Text style={styles.meta}>{t('locLastUpdated', { time: when(item.serverReceivedAt) })}</Text>}
                {item.retentionExpiresAt && item.policyVersion
                  ? <Text style={styles.meta}>{t('locExpiresAt', { date: new Date(item.retentionExpiresAt).toLocaleDateString() })}</Text> : null}
              </View>
            </TouchableOpacity>;
          })}
        </View>}

        {additionalPoints.length > 0 && <>
          <TouchableOpacity style={styles.historyMore} accessibilityRole="button"
            accessibilityState={{ expanded: allPointsOpen }} onPress={() => setAllPointsOpen((value) => !value)}>
            <Text style={styles.historyRefresh}>{allPointsOpen
              ? t('locHideExtraPoints') : t('locShowExtraPoints', { count: additionalPoints.length })}</Text>
          </TouchableOpacity>
          {allPointsOpen && <View style={styles.historySection}>
            {additionalPoints.map((item) => {
              const kind = kindOf(item);
              const selected = point && recordKey(item) === recordKey(point);
              return <TouchableOpacity key={recordKey(item)} style={[styles.historyRow, selected && styles.historyRowSelected]}
                accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setSelectedPoint(recordKey(item))}>
                <View style={styles.timelineMarker}><View style={styles.dotSmall} /></View>
                <View style={styles.timelineCopy}>
                  <Text style={styles.timelineTitle}>{pointTitle(item, kind, t)}</Text>
                  {resolvedAddressFor(item)
                    ? <Text style={styles.historyAddress}>{resolvedAddressFor(item)}</Text>
                    : <Text style={styles.meta}>{t('locCoordinates', { value: coordinatesText(item.latitude, item.longitude) })}</Text>}
                  {when(item.serverReceivedAt) && <Text style={styles.meta}>{t('locLastUpdated', { time: when(item.serverReceivedAt) })}</Text>}
                  {item.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(item.accuracyMeters) })}</Text>}
                  {item.retentionExpiresAt && item.policyVersion
                    ? <Text style={styles.meta}>{t('locExpiresAt', { date: new Date(item.retentionExpiresAt).toLocaleDateString() })}</Text> : null}
                </View>
              </TouchableOpacity>;
            })}
          </View>}
        </>}

        {(caseEventsLoading || caseEventsUnavailable || caseEvents.length > 0) && <View style={styles.historySection}>
          <Text style={styles.historyTitle}>{t('locCaseActivity')}</Text>
          {caseEventsLoading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text></View>}
          {caseEventsUnavailable && <Text style={styles.meta}>{t('locCaseActivityUnavailable')}</Text>}
          {caseEvents.map((event) => <View key={event.id} style={styles.eventRow}>
            <View style={styles.eventFlag} />
            <View style={styles.timelineCopy}>
              <Text style={styles.timelineTitle}>{t(eventTitleKey[event.kind])}</Text>
              <Text style={styles.meta}>{when(event.createdAt)}</Text>
              {event.kind !== 'case_reopened' && <Text style={styles.meta}>{t('locEventCollectionEnded')}</Text>}
            </View>
          </View>)}
        </View>}
      </View>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 0, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, padding: spacing.card, gap: 8 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  title: { fontSize: typography.detail, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  requestCount: { fontSize: typography.caption, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  status: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold' },
  disclaimer: { fontSize: typography.caption, color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5) },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tabSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  tabDot: { width: 10, height: 10, borderRadius: 5 },
  tabText: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_500Medium' },
  tabTextSelected: { color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  map: { height: 160, borderRadius: 12, overflow: 'hidden' },
  mapFallback: { minHeight: 110, justifyContent: 'center', alignItems: 'center', gap: 6, padding: 12,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  mapFallbackTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  retryButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10,
    backgroundColor: colors.primarySoft, paddingHorizontal: 14, marginTop: 4 },
  mapAttribution: { fontSize: 10, lineHeight: 14, color: colors.textSecondary, textAlign: 'right' },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 4, backgroundColor: colors.surface },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.surface },
  pin: { minWidth: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  pinText: { color: colors.surface, fontSize: 12, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  markerSelected: { transform: [{ scale: 1.25 }] },
  summary: { gap: 4 },
  summaryLabel: { fontSize: typography.caption, color: colors.textSecondary, fontFamily: 'Poppins_500Medium', marginTop: 2 },
  address: { fontSize: typography.body, color: colors.text, fontFamily: 'Poppins_500Medium' },
  meta: { fontSize: typography.caption, color: colors.textSecondary },
  coordinates: { fontSize: typography.caption, color: colors.textSecondary },
  primaryMeta: { gap: 3, marginTop: 2 },
  error: { color: colors.warningInk, fontSize: typography.caption },
  loading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: colors.primarySoft, paddingHorizontal: 12, marginTop: 4 },
  buttonText: { color: colors.primary, fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  detailsToggle: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderTopWidth: 1, borderColor: colors.border, marginTop: 2 },
  historyPanel: { gap: 10, paddingTop: 2 },
  historyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 42 },
  historyTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  historyRefresh: { fontSize: typography.caption, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  historySection: { gap: 8, paddingTop: 4 },
  historyRow: { minHeight: 58, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8 },
  historyRowSelected: { backgroundColor: colors.primarySoft, borderRadius: 10, paddingHorizontal: 8 },
  historyAddress: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_500Medium' },
  historyMore: { minHeight: 44, justifyContent: 'center', alignItems: 'flex-start' },
  eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  eventFlag: { width: 10, height: 18, borderLeftWidth: 2, borderTopWidth: 2, borderColor: colors.warningInk, marginLeft: 4, marginTop: 3 },
  timelineMarker: { width: 20, alignItems: 'center', paddingTop: 4 },
  ringSmall: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.surface },
  dotSmall: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 3 },
  pinSmall: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  timelineCopy: { flex: 1, gap: 2 },
  timelineTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
});
