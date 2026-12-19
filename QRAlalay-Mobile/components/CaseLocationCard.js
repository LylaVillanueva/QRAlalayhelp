import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Modal, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { colors, font, radius, shadow, spacing, typography } from '../constants/theme';
import { api } from '../services/api';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';
import {
  locationAddressKey,
  requestNativeGeocoderPermission,
  resolveNativeAddress,
} from '../utils/locationAddress';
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
  return t('locPointLastShared');
}

function requesterLabel(group, t) {
  if (group.scan) return t('locInitialScan');
  return group.requesterNumber == null ? t('locRequester') : t('locRequesterN', { number: group.requesterNumber });
}

function stateColor(state) {
  if (state === 'live') return colors.successInk;
  if (state === 'stale') return colors.warningInk;
  if (state === 'initial' || state === 'last_known' || state === 'historical') return colors.primary;
  return colors.textSecondary;
}

function stateBackground(state) {
  if (state === 'live') return colors.successSoft;
  if (state === 'stale') return colors.warningSoft;
  if (state === 'initial' || state === 'last_known' || state === 'historical') return colors.primarySoft;
  return '#EEF2F4';
}

export default function CaseLocationCard({ alert, allowRequesterLocations = false }) {
  const { t } = useAccessibilitySettings();
  const isClosedOrWithdrawn = alert.status === 'closed' || alert.outcome === 'cancelled' || alert.backendStatus === 'cancelled';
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
  const [selectedRequester, setSelectedRequester] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(isClosedOrWithdrawn);
  const [techDetailsOpen, setTechDetailsOpen] = useState(false);
  const [localAddresses, setLocalAddresses] = useState({});
  const [addressLookupState, setAddressLookupState] = useState({
    status: 'idle',
    permissionStatus: Platform.OS === 'ios' ? 'not-required' : 'unknown',
    canAskAgain: true,
    errorCode: 'NONE',
  });
  const [addressRetryCount, setAddressRetryCount] = useState(0);
  const [enablingAddressLookup, setEnablingAddressLookup] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshUnavailable, setRefreshUnavailable] = useState(false);
  const [refreshErrorCode, setRefreshErrorCode] = useState('');
  const [mapReady, setMapReady] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [mapRetry, setMapRetry] = useState(0);
  const [expandedMapVisible, setExpandedMapVisible] = useState(false);
  const [expandedMapReady, setExpandedMapReady] = useState(false);
  const [expandedMapUnavailable, setExpandedMapUnavailable] = useState(false);
  const [expandedMapRetry, setExpandedMapRetry] = useState(0);
  const cameraRef = useRef(null);
  const expandedCameraRef = useRef(null);
  const expandedMapTimer = useRef(null);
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
    setDetailsOpen(alert.status === 'closed' || alert.outcome === 'cancelled' || alert.backendStatus === 'cancelled');
    setTechDetailsOpen(false);
    setLocalAddresses({});
    setAddressLookupState({
      status: 'idle',
      permissionStatus: Platform.OS === 'ios' ? 'not-required' : 'unknown',
      canAskAgain: true,
      errorCode: 'NONE',
    });
    setAddressRetryCount(0);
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

  // Load authorized two-point Location Summary, stored estimated addresses, and
  // status on mount (and on manual Refresh) so active addresses and closed or
  // withdrawn summaries appear immediately without extra taps.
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

  // Current eligible points and authorized two-point summaries are merged.
  // Retention status never blocks an unexpired active point, and current rows
  // are never relabeled as initial points.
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
  const summaryPoints = useMemo(() => {
    if (group?.sameLocation && group.initial) return [group.latest || group.initial];
    const candidates = [group?.initial, group?.latest].filter(Boolean);
    const seen = new Set();
    return candidates.filter((item) => {
      const key = recordKey(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [group]);
  const mapPoints = useMemo(() => {
    if (group?.sameLocation && (group.latest || group.initial)) return [group.latest || group.initial];
    const candidates = [group?.initial, group?.latest, point].filter(Boolean);
    const seen = new Set();
    return candidates.filter((item) => {
      const key = recordKey(item);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [group, point]);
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
  // coordinate key; never reads viewer GPS or calls external Photon). Keys that
  // fail due to missing Android permission or transient geocoder errors are not
  // permanently blacklisted so explicit retry or Settings permission changes work.
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const targets = [point, ...summaryPoints].filter((item) => {
      if (!item || (typeof item.estimatedAddress === 'string' && item.estimatedAddress.trim())) return false;
      const key = locationAddressKey(item);
      return Boolean(key && !localAddresses[key] && !attemptedAddressKeys.current.has(key));
    });
    if (!targets.length) return undefined;
    let active = true;
    setAddressLookupState((current) => ({ ...current, status: 'resolving' }));
    (async () => {
      let lastOutcome = null;
      for (const target of targets) {
        const key = locationAddressKey(target);
        if (!key || localAddresses[key] || attemptedAddressKeys.current.has(key)) continue;
        attemptedAddressKeys.current.add(key);
        const resolved = await resolveNativeAddress(Location, Platform.OS, target);
        if (!active) return;
        lastOutcome = resolved;
        if (resolved.status === 'resolved' && resolved.address) {
          setLocalAddresses((current) => (current[key] === resolved.address ? current : { ...current, [key]: resolved.address }));
        } else if (resolved.status === 'permission-required') {
          attemptedAddressKeys.current.delete(key);
          break;
        }
      }
      if (active && lastOutcome) {
        setAddressLookupState({
          status: lastOutcome.status,
          permissionStatus: lastOutcome.diagnostic?.permissionStatus || 'unknown',
          canAskAgain: lastOutcome.diagnostic?.canAskAgain !== false,
          errorCode: lastOutcome.diagnostic?.errorCode || 'NONE',
        });
      }
    })();
    return () => { active = false; };
  }, [alert.id, point?.latitude, point?.longitude, point?.estimatedAddress, summaryPoints, addressRetryCount]);

  // If the viewer enabled Android location permission in OS Settings and
  // returned to QRAlalay, retry native reverse geocoding automatically.
  useEffect(() => {
    if (Platform.OS !== 'android' || addressLookupState.status !== 'permission-required') return undefined;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        attemptedAddressKeys.current = new Set();
        setAddressRetryCount((value) => value + 1);
      }
    });
    return () => sub.remove();
  }, [addressLookupState.status]);

  async function enableNativeAddressLookup() {
    if (enablingAddressLookup) return;
    setEnablingAddressLookup(true);
    try {
      const result = await requestNativeGeocoderPermission(Location, Platform.OS);
      if (result.granted) {
        attemptedAddressKeys.current = new Set();
        setAddressLookupState({
          status: 'resolving',
          permissionStatus: result.status || 'granted',
          canAskAgain: true,
          errorCode: 'NONE',
        });
        setAddressRetryCount((value) => value + 1);
      } else {
        setAddressLookupState({
          status: 'permission-required',
          permissionStatus: result.status || 'denied',
          canAskAgain: result.canAskAgain !== false,
          errorCode: 'PERMISSION_REQUIRED',
        });
        if (result.canAskAgain === false && typeof Linking.openSettings === 'function') {
          await Linking.openSettings().catch(() => {});
        }
      }
    } finally {
      setEnablingAddressLookup(false);
    }
  }

  function retryNativeAddressLookup() {
    attemptedAddressKeys.current = new Set();
    setAddressRetryCount((value) => value + 1);
  }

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

  useEffect(() => {
    if (!expandedMapVisible || !expandedMapReady || !expandedCameraRef.current || !point) return;
    const center = coordinatesForMap(point);
    if (center) expandedCameraRef.current.easeTo({ center, zoom: 16, duration: 350 });
  }, [expandedMapVisible, expandedMapReady, expandedMapRetry, selectedPoint, point?.latitude, point?.longitude]);

  async function directionsFor(targetPoint) {
    const url = directionsUrlForLocation(targetPoint);
    if (!url) return;
    try { await Linking.openURL(url); }
    catch { AppAlert.error(t('locDirectionsFailed'), t('locDirectionsFailedBody')); }
  }

  function viewOnMap(targetPoint) {
    if (!targetPoint) return;
    setSelectedPoint(recordKey(targetPoint));
    setExpandedMapUnavailable(false);
    setExpandedMapReady(false);
    setExpandedMapVisible(true);
  }

  function closeExpandedMap() {
    if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
    expandedMapTimer.current = null;
    setExpandedMapVisible(false);
    setExpandedMapReady(false);
    setExpandedMapUnavailable(false);
  }

  const hasNativeMap = NativeMap && NativeCamera && NativeMarker;
  useEffect(() => {
    if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
    expandedMapTimer.current = null;
    if (!expandedMapVisible || !hasNativeMap) return undefined;
    setExpandedMapReady(false);
    setExpandedMapUnavailable(false);
    expandedMapTimer.current = setTimeout(() => {
      expandedMapTimer.current = null;
      setExpandedMapUnavailable(true);
    }, MAP_LOAD_TIMEOUT_MS);
    return () => {
      if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
      expandedMapTimer.current = null;
    };
  }, [expandedMapVisible, expandedMapRetry, hasNativeMap]);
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
  const retainedExpiryDate = useMemo(() => {
    const dates = [group?.initial, group?.latest]
      .filter((item) => item?.retentionExpiresAt && item?.policyVersion)
      .map((item) => Date.parse(item.retentionExpiresAt))
      .filter((value) => Number.isFinite(value));
    if (!dates.length) return null;
    return new Date(Math.min(...dates)).toLocaleDateString();
  }, [group]);
  const summaryToggleMeta = summaryPoints.length > 0
    ? t(summaryPoints.length === 1 ? 'locSummaryOnePoint' : 'locSummaryTwoPoints')
    : null;

  return <View style={styles.card}>
    <View style={styles.headingRow}>
      <View style={styles.headingTitleWrap}>
        <FontAwesome5 name="map-marker-alt" size={14} color={colors.primary} solid />
        <Text style={styles.title} accessibilityRole="header">{t('location')}</Text>
      </View>
      {!loading && (group || point) ? (
        <View style={[styles.statusBadge, { backgroundColor: stateBackground(groupState) }]}>
          <View style={[styles.statusDot, { backgroundColor: stateColor(groupState) }]} />
          <Text style={[styles.status, { color: stateColor(groupState) }]}>{requesterStateLabel(groupState, t)}</Text>
        </View>
      ) : null}
    </View>

    {groups.length > 1 && <View style={styles.tabs} accessibilityRole="tablist">
      {groups.map((item) => {
        const selected = group && groupKey(item) === groupKey(group);
        const state = item.scan ? 'unavailable' : requesterState(item);
        return <TouchableOpacity key={groupKey(item)} style={[styles.tab, selected && styles.tabSelected]}
          accessibilityRole="tab" accessibilityState={{ selected }}
          accessibilityLabel={`${requesterLabel(item, t)}, ${item.scan ? t('locScanNotLive') : requesterStateLabel(state, t)}`}
          onPress={() => { setSelectedRequester(groupKey(item)); setSelectedPoint(null); }}>
          <View style={[styles.tabDot, { backgroundColor: stateColor(state) }]} />
          <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{requesterLabel(item, t)}</Text>
        </TouchableOpacity>;
      })}
    </View>}

    {refreshUnavailable && <View style={styles.noticeBanner} accessibilityRole="alert">
      <FontAwesome5 name="exclamation-circle" size={14} color={colors.warningInk} />
      <Text style={styles.error}>
        {t('locRefreshFailed')}{refreshErrorCode ? ` (${refreshErrorCode})` : ''}
      </Text>
    </View>}

    {loading && !currentRows.length && !historyRows.length ? <View style={styles.loading}>
      <ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text>
    </View> : null}

    {mapPoints.length > 0 && !hasNativeMap ? <View style={styles.mapFallback}>
      <FontAwesome5 name="map" size={16} color={colors.primary} />
      <View style={styles.mapFallbackCopy}>
        <Text style={styles.mapFallbackTitle}>{t('locMapPreviewUnavailable')}</Text>
        <Text style={styles.meta}>{t('locMapPreviewUnavailableBody')}</Text>
      </View>
    </View> : null}
    {mapPoints.length > 0 && hasNativeMap && mapUnavailable ? <View style={styles.mapFallback}>
      <FontAwesome5 name="map-marked-alt" size={16} color={colors.warningInk} />
      <View style={styles.mapFallbackCopy}>
        <Text style={styles.mapFallbackTitle}>{t('locTilesUnavailable')}</Text>
        <Text style={styles.meta}>{t('locTilesUnavailableBody')}</Text>
      </View>
      <TouchableOpacity style={styles.retryButton} accessibilityRole="button" onPress={retryMap}>
        <Text style={styles.buttonText}>{t('locRetryMap')}</Text>
      </TouchableOpacity>
    </View> : null}
    {mapPoints.length > 0 && hasNativeMap && !mapUnavailable && !expandedMapVisible ? <View style={styles.mapFrame}>
      <NativeMap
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
      {/* The selected requester is isolated; at most its initial and last shared pins appear. */}
      {mapPoints.map((item) => {
        const kind = kindOf(item);
        const selected = point && recordKey(item) === recordKey(point);
        const color = stateColor(item.recordState) === colors.textSecondary ? colors.primary : stateColor(item.recordState);
        return <NativeMarker key={recordKey(item)} id={recordKey(item)} lngLat={coordinatesForMap(item)} selected={selected}
          onPress={() => setSelectedPoint(recordKey(item))}
          accessibilityRole="button" accessibilityLabel={`${pointTitle(item, kind, t)}, ${pointStateLabel(item, t)}`}>
          {kind === 'initial'
            ? <View style={[styles.ring, { borderColor: color }, selected && styles.markerSelected]} />
            : <View style={[styles.pin, { backgroundColor: color }, selected && styles.markerSelected]}>
              <Text style={styles.pinText}>{group?.requesterNumber ?? '•'}</Text>
            </View>}
        </NativeMarker>;
      })}
      </NativeMap>
      <TouchableOpacity style={styles.expandMapButton} accessibilityRole="button"
        accessibilityLabel={t('locExpandMap')} onPress={() => viewOnMap(point || mapPoints[0])}>
        <FontAwesome5 name="expand-alt" size={13} color={colors.primary} />
        <Text style={styles.expandMapText}>{t('locExpandMap')}</Text>
      </TouchableOpacity>
    </View> : null}

    {!loading && group && !point ? <View style={styles.summary}>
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
        ? <Text style={styles.address}>{locationSummary.estimatedAddress}</Text>
        : <>
          <Text style={styles.summaryLabel}>{t('locCoordinatesFallbackLabel')}</Text>
          <Text style={styles.address}>{t('locCoordinates', { value: locationSummary.coordinates || coordinatesText(point.latitude, point.longitude) })}</Text>
          {Platform.OS !== 'web' && addressLookupState.status === 'resolving' ? (
            <Text style={styles.meta}>{t('locFindingAddress')}</Text>
          ) : null}
          {Platform.OS === 'android' && addressLookupState.status === 'permission-required' ? (
            <View style={styles.addressPrompt}>
              <Text style={styles.meta}>{t('locAddressPermissionNote')}</Text>
              <TouchableOpacity
                style={styles.addressPromptButton}
                accessibilityRole="button"
                disabled={enablingAddressLookup}
                onPress={() => void enableNativeAddressLookup()}>
                <FontAwesome5 name="map-marked-alt" size={13} color={colors.primary} />
                <Text style={styles.buttonText}>
                  {addressLookupState.canAskAgain === false ? t('openSettings') : t('locEnableAddressLookup')}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
          {Platform.OS !== 'web' && addressLookupState.status === 'unavailable' ? (
            <TouchableOpacity
              style={styles.addressRetryLink}
              accessibilityRole="button"
              onPress={retryNativeAddressLookup}>
              <FontAwesome5 name="sync-alt" size={11} color={colors.primary} />
              <Text style={styles.historyRefresh}>{t('retryAddressLookup')}</Text>
            </TouchableOpacity>
          ) : null}
        </>}
      {locationSummary.landmark ? <View style={styles.landmarkRow}>
        <FontAwesome5 name="compass" size={12} color={colors.primary} />
        <Text style={styles.landmarkText}>{t('locLandmark', { landmark: locationSummary.landmark })}</Text>
      </View> : null}
      {locationSummary.updatedAt ? <Text style={styles.meta}>{t('locLastUpdated', { time: when(locationSummary.updatedAt) })}</Text> : null}
    </View>}

    {point && <TouchableOpacity style={styles.directionsButton} accessibilityRole="button" onPress={() => void directionsFor(point)} activeOpacity={0.85}>
      <FontAwesome5 name="directions" size={15} color={colors.primary} solid />
      <Text style={styles.directionsText}>{t('locDirections')}</Text>
    </TouchableOpacity>}

    <View style={styles.disclosureGroup}>
      {allowRequesterLocations && <>
        <TouchableOpacity
          style={styles.disclosureRow}
          accessibilityRole="button"
          accessibilityState={{ expanded: detailsOpen }}
          onPress={() => setDetailsOpen((open) => !open)}>
          <View style={styles.disclosureLabelWrap}>
            <FontAwesome5 name="map-pin" size={13} color={colors.primary} />
            <Text style={styles.disclosureTitle}>{detailsOpen ? t('locHideSummary') : t('locViewSummary')}</Text>
          </View>
          {summaryToggleMeta ? <Text style={styles.disclosureMeta}>{summaryToggleMeta}</Text> : null}
          <FontAwesome5 name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={12} color={colors.textSecondary} />
        </TouchableOpacity>
        {detailsOpen && <View style={styles.historyPanel}>
          <View style={styles.historyHeading}>
            <Text style={styles.historyTitle}>{t('locSummarySection')}</Text>
            <TouchableOpacity style={styles.refreshBtn} accessibilityRole="button" onPress={() => setHistoryRefreshCount((value) => value + 1)}>
              <FontAwesome5 name="sync-alt" size={11} color={colors.primary} />
              <Text style={styles.historyRefresh}>{t('refresh')}</Text>
            </TouchableOpacity>
          </View>
          {historyLoading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text></View>}
          {historyUnavailable && !refreshUnavailable && <Text style={styles.error}>
            {historyErrorCode === '42501' || historyErrorCode === 'HTTP_403'
              ? t('locHistoryNotAuthorized') : `${t('locHistoryUnavailable')}${historyErrorCode ? ` (${historyErrorCode})` : ''}`}
          </Text>}
          {historyStatusUnavailable && !historyUnavailable && !refreshUnavailable && <Text style={styles.error}>
            {historyErrorCode === '42501' || historyErrorCode === 'HTTP_403'
              ? t('locHistoryNotAuthorized') : `${t('locHistoryStatusUnavailable')}${historyErrorCode ? ` (${historyErrorCode})` : ''}`}
          </Text>}
          {!historyUnavailable && !historyStatusUnavailable && <Text style={styles.meta}>{historyStatusCopy}</Text>}
          {groupHistoryStatus?.locationSubmissionStatus === 'unknown'
            ? <Text style={styles.meta}>{t('locSubmissionUnknown')}</Text> : null}

          {group?.sameLocation && group.initial && group.latest ? (
            <View style={styles.historySection}>
              <View style={[styles.historyRow, styles.historyRowSelected]}>
                <View style={styles.timelineMarker}><View style={styles.pinSmall} /></View>
                <View style={styles.timelineCopy}>
                  <Text style={styles.timelineTitle}>{t('locPointSameInitialAndLast')}</Text>
                  {resolvedAddressFor(group.latest) || resolvedAddressFor(group.initial)
                    ? <Text style={styles.historyAddress}>{resolvedAddressFor(group.latest) || resolvedAddressFor(group.initial)}</Text>
                    : <Text style={styles.meta}>{t('locCoordinates', { value: coordinatesText(group.latest.latitude, group.latest.longitude) })}</Text>}
                  {when(group.initial.serverReceivedAt) ? <Text style={styles.meta}>{t('locInitialTime', { time: when(group.initial.serverReceivedAt) })}</Text> : null}
                  {when(group.latest.serverReceivedAt) ? <Text style={styles.meta}>{t('locLastSharedTime', { time: when(group.latest.serverReceivedAt) })}</Text> : null}
                  <TouchableOpacity style={styles.mapActionLink} accessibilityRole="button" onPress={() => viewOnMap(group.latest)}>
                    <FontAwesome5 name="map" size={11} color={colors.primary} />
                    <Text style={styles.historyRefresh}>{t('locViewOnMap')}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          ) : summaryPoints.length > 0 && <View style={styles.historySection}>
            {summaryPoints.map((item) => {
              const kind = kindOf(item);
              const selected = point && recordKey(item) === recordKey(point);
              return <View key={recordKey(item)} style={[styles.historyRow, selected && styles.historyRowSelected]}>
                <View style={styles.timelineMarker}>
                  {kind === 'initial' ? <View style={styles.ringSmall} /> : <View style={styles.pinSmall} />}
                </View>
                <View style={styles.timelineCopy}>
                  <Text style={styles.timelineTitle}>{pointTitle(item, kind, t)}</Text>
                  {resolvedAddressFor(item)
                    ? <Text style={styles.historyAddress}>{resolvedAddressFor(item)}</Text>
                    : <Text style={styles.meta}>{t('locCoordinates', { value: coordinatesText(item.latitude, item.longitude) })}</Text>}
                  {when(item.serverReceivedAt) && <Text style={styles.meta}>{t('locLastUpdated', { time: when(item.serverReceivedAt) })}</Text>}
                  <TouchableOpacity style={styles.mapActionLink} accessibilityRole="button" onPress={() => viewOnMap(item)}>
                    <FontAwesome5 name="map" size={11} color={colors.primary} />
                    <Text style={styles.historyRefresh}>{t('locViewOnMap')}</Text>
                  </TouchableOpacity>
                </View>
              </View>;
            })}
          </View>}

          {retainedExpiryDate ? (
            <View style={styles.retentionFooter}>
              <FontAwesome5 name="shield-alt" size={12} color={colors.textSecondary} />
              <Text style={styles.meta}>{t('locExpiresAt', { date: retainedExpiryDate })}</Text>
            </View>
          ) : null}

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

      <TouchableOpacity
        style={[styles.disclosureRow, allowRequesterLocations && styles.disclosureDivider]}
        accessibilityRole="button"
        accessibilityState={{ expanded: techDetailsOpen }}
        onPress={() => setTechDetailsOpen((value) => !value)}>
        <View style={styles.disclosureLabelWrap}>
          <FontAwesome5 name="info-circle" size={13} color={colors.textSecondary} />
          <Text style={styles.disclosureTitleSecondary}>{techDetailsOpen ? t('locHideDetails') : t('locTechnicalDetails')}</Text>
        </View>
        <FontAwesome5 name={techDetailsOpen ? 'chevron-up' : 'chevron-down'} size={12} color={colors.textSecondary} />
      </TouchableOpacity>
      {techDetailsOpen && <View style={styles.techPanel}>
        <Text style={styles.disclaimer}>{t('locDisclaimer')}</Text>
        {point && <>
          <Text style={styles.meta}>{t('locCoordinates', { value: locationSummary.coordinates || coordinatesText(point.latitude, point.longitude) })}</Text>
          {locationSummary.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(locationSummary.accuracyMeters) })}</Text>}
          {point.serverReceivedAt && <Text style={styles.meta}>{t('locServerTime', { time: when(point.serverReceivedAt) })}</Text>}
          {point.deviceCapturedAt && <Text style={styles.meta}>{t('locDeviceTime', { time: when(point.deviceCapturedAt) })}</Text>}
          {locationSummary.estimatedAddress
            ? <Text style={styles.meta}>{pointHasServerAddress ? t('locAddressAttribution') : t('locEstimatedAddress')}</Text>
            : null}
          {point.retentionExpiresAt && point.policyVersion
            ? <Text style={styles.meta}>{t('locExpiresAt', { date: new Date(point.retentionExpiresAt).toLocaleDateString() })}</Text> : null}
        </>}
        {allowRequesterLocations && activeRequestCount != null ? (
          <Text style={styles.meta}>
            {t(activeRequestCount === 1 ? 'locActiveRequestOne' : 'locActiveRequests', { count: activeRequestCount })}
          </Text>
        ) : null}
        {mapPoints.length > 0 && <Text style={styles.mapAttribution}>{OPENFREEMAP_ATTRIBUTION}</Text>}
        {typeof __DEV__ !== 'undefined' && __DEV__ ? (
          <View style={styles.devDiag}>
            <Text style={styles.devDiagText}>
              {`DEV geocoder: ${Platform.OS} (${Constants.appOwnership === 'expo' ? 'expo-go' : 'native'}) · status=${pointHasServerAddress ? 'server' : addressLookupState.status} · perm=${addressLookupState.permissionStatus} · code=${addressLookupState.errorCode}`}
            </Text>
          </View>
        ) : null}
      </View>}
    </View>
    <Modal visible={expandedMapVisible} animationType="slide" presentationStyle="fullScreen"
      onRequestClose={closeExpandedMap}>
      <SafeAreaView style={styles.expandedContainer} edges={['top', 'right', 'bottom', 'left']}>
        <View style={styles.expandedHeader}>
          <TouchableOpacity style={styles.expandedClose} accessibilityRole="button"
            accessibilityLabel={t('locCloseMap')} onPress={closeExpandedMap}>
            <FontAwesome5 name="arrow-left" size={17} color={colors.primary} />
            <Text style={styles.expandedCloseText}>{t('locCloseMap')}</Text>
          </TouchableOpacity>
          <Text style={styles.expandedTitle} numberOfLines={1}>{t('location')}</Text>
          <View style={styles.expandedHeaderSpacer} />
        </View>
        <View style={styles.expandedMapArea}>
          {hasNativeMap && !expandedMapUnavailable ? <NativeMap
            key={`case-location-expanded-${alert.id}-${expandedMapRetry}`}
            style={styles.expandedMap}
            mapStyle={MAP_STYLE_URL}
            attribution
            attributionPosition={{ bottom: 168, right: 8 }}
            logo={false}
            onWillStartLoadingMap={() => {
              if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
              expandedMapTimer.current = setTimeout(() => {
                expandedMapTimer.current = null;
                setExpandedMapUnavailable(true);
              }, MAP_LOAD_TIMEOUT_MS);
            }}
            onDidFinishRenderingMapFully={() => {
              if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
              expandedMapTimer.current = null;
              setExpandedMapUnavailable(false);
              setExpandedMapReady(true);
            }}
            onDidFailLoadingMap={() => {
              if (expandedMapTimer.current) clearTimeout(expandedMapTimer.current);
              expandedMapTimer.current = null;
              setExpandedMapReady(false);
              setExpandedMapUnavailable(true);
            }}>
            <NativeCamera ref={expandedCameraRef}
              initialViewState={{ center: coordinatesForMap(point || mapPoints[0]), zoom: 16 }} />
            {mapPoints.map((item) => {
              const kind = kindOf(item);
              const selected = point && recordKey(item) === recordKey(point);
              const color = stateColor(item.recordState) === colors.textSecondary ? colors.primary : stateColor(item.recordState);
              return <NativeMarker key={`expanded-${recordKey(item)}`} id={`expanded-${recordKey(item)}`}
                lngLat={coordinatesForMap(item)} selected={selected}
                onPress={() => setSelectedPoint(recordKey(item))}
                accessibilityRole="button" accessibilityLabel={`${pointTitle(item, kind, t)}, ${pointStateLabel(item, t)}`}>
                {kind === 'initial'
                  ? <View style={[styles.ring, { borderColor: color }, selected && styles.markerSelected]} />
                  : <View style={[styles.pin, { backgroundColor: color }, selected && styles.markerSelected]}>
                    <Text style={styles.pinText}>{group?.requesterNumber ?? '•'}</Text>
                  </View>}
              </NativeMarker>;
            })}
          </NativeMap> : <View style={styles.expandedFallback}>
            <FontAwesome5 name="map-marked-alt" size={28} color={expandedMapUnavailable ? colors.warningInk : colors.primary} />
            <Text style={styles.expandedFallbackTitle}>{expandedMapUnavailable ? t('locTilesUnavailable') : t('locMapPreviewUnavailable')}</Text>
            <Text style={styles.meta}>{expandedMapUnavailable ? t('locTilesUnavailableBody') : t('locMapPreviewUnavailableBody')}</Text>
            {point && <TouchableOpacity style={styles.expandedDirections} accessibilityRole="button"
              onPress={() => void directionsFor(point)}>
              <FontAwesome5 name="directions" size={14} color={colors.onPrimary} />
              <Text style={styles.expandedDirectionsText}>{t('locDirections')}</Text>
            </TouchableOpacity>}
            {hasNativeMap && <TouchableOpacity style={styles.expandedRetry} accessibilityRole="button"
              onPress={() => { setExpandedMapUnavailable(false); setExpandedMapReady(false); setExpandedMapRetry((value) => value + 1); }}>
              <Text style={styles.buttonText}>{t('locRetryMap')}</Text>
            </TouchableOpacity>}
          </View>}
          {hasNativeMap && !expandedMapUnavailable && <View style={styles.mapControls}>
            <TouchableOpacity style={styles.mapControl} accessibilityRole="button" accessibilityLabel={t('locZoomIn')}
              onPress={() => expandedCameraRef.current?.zoomTo(18, { duration: 180 })}>
              <FontAwesome5 name="search-plus" size={16} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.mapControl} accessibilityRole="button" accessibilityLabel={t('locZoomOut')}
              onPress={() => expandedCameraRef.current?.zoomTo(12, { duration: 180 })}>
              <FontAwesome5 name="search-minus" size={16} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.mapControl} accessibilityRole="button" accessibilityLabel={t('locRecenterMap')}
              onPress={() => {
                const center = coordinatesForMap(point);
                if (center) expandedCameraRef.current?.easeTo({ center, zoom: 16, duration: 250 });
              }}>
              <FontAwesome5 name="crosshairs" size={16} color={colors.primary} />
            </TouchableOpacity>
          </View>}
        </View>
        {point && <View style={styles.expandedPointCard}>
          <View style={styles.expandedPointHeading}>
            <Text style={styles.expandedPointTitle}>{pointTitle(point, kindOf(point), t)}</Text>
            <Text style={styles.expandedPointState}>{pointStateLabel(point, t)}</Text>
          </View>
          <Text style={styles.expandedPointAddress}>
            {resolvedAddressFor(point) || t('locCoordinates', { value: coordinatesText(point.latitude, point.longitude) })}
          </Text>
          {locationSummary.landmark ? <Text style={styles.meta}>{t('locLandmark', { landmark: locationSummary.landmark })}</Text> : null}
          {(point.serverReceivedAt || point.deviceCapturedAt) ? <Text style={styles.meta}>
            {t('locLastUpdated', { time: when(point.serverReceivedAt || point.deviceCapturedAt) })}
          </Text> : null}
          <TouchableOpacity style={styles.expandedDirections} accessibilityRole="button" onPress={() => void directionsFor(point)}>
            <FontAwesome5 name="directions" size={14} color={colors.onPrimary} />
            <Text style={styles.expandedDirectionsText}>{t('locDirections')}</Text>
          </TouchableOpacity>
        </View>}
      </SafeAreaView>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, backgroundColor: colors.surface, padding: spacing.card, gap: 10, ...shadow.card },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  headingTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { fontSize: typography.detail, color: colors.textPrimary, fontFamily: font.semibold },
  statusBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  status: { fontSize: typography.caption - 1, fontFamily: font.semibold },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 22,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  tabSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  tabDot: { width: 8, height: 8, borderRadius: 4 },
  tabText: { fontSize: typography.caption, color: colors.textPrimary, fontFamily: font.medium },
  tabTextSelected: { color: colors.primary, fontFamily: font.semibold },
  noticeBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, backgroundColor: colors.warningSoft, borderRadius: radius.md, padding: 10 },
  mapFrame: { height: 156, position: 'relative', borderRadius: radius.md, overflow: 'hidden' },
  map: { height: 156, borderRadius: radius.md, overflow: 'hidden' },
  expandMapButton: { position: 'absolute', right: 8, top: 8, minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7,
    borderRadius: radius.pill, paddingHorizontal: 12, backgroundColor: colors.surface, ...shadow.card },
  expandMapText: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold },
  expandedContainer: { flex: 1, backgroundColor: colors.background },
  expandedHeader: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14,
    backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  expandedClose: { minHeight: 48, minWidth: 72, flexDirection: 'row', alignItems: 'center', gap: 8 },
  expandedCloseText: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold },
  expandedTitle: { flex: 1, textAlign: 'center', color: colors.textPrimary, fontSize: typography.detail, fontFamily: font.semibold },
  expandedHeaderSpacer: { width: 72 },
  expandedMapArea: { flex: 1, position: 'relative', backgroundColor: colors.surfaceSunken },
  expandedMap: { flex: 1 },
  mapControls: { position: 'absolute', top: 14, right: 12, gap: 8 },
  mapControl: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md,
    backgroundColor: colors.surface, ...shadow.card },
  expandedFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12 },
  expandedFallbackTitle: { color: colors.textPrimary, fontSize: typography.detail, fontFamily: font.semibold, textAlign: 'center' },
  expandedRetry: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: radius.md, backgroundColor: colors.primarySoft },
  expandedPointCard: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14, gap: 6, backgroundColor: colors.surface,
    borderTopWidth: 1, borderTopColor: colors.borderSoft },
  expandedPointHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  expandedPointTitle: { flex: 1, color: colors.textPrimary, fontSize: typography.caption + 1, fontFamily: font.semibold },
  expandedPointState: { color: colors.primary, fontSize: typography.caption - 1, fontFamily: font.semibold },
  expandedPointAddress: { color: colors.textPrimary, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium },
  expandedDirections: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: colors.primary, borderRadius: radius.md, marginTop: 4 },
  expandedDirectionsText: { color: colors.onPrimary, fontSize: typography.caption + 1, fontFamily: font.semibold },
  mapFallback: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    borderWidth: 1, borderColor: colors.borderSoft, borderRadius: radius.md, backgroundColor: colors.surfaceSunken, flexWrap: 'wrap' },
  mapFallbackCopy: { flex: 1, minWidth: 180, gap: 2 },
  mapFallbackTitle: { fontSize: typography.caption, color: colors.textPrimary, fontFamily: font.semibold },
  retryButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: radius.sm,
    backgroundColor: colors.primarySoft, paddingHorizontal: 14 },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 4, backgroundColor: colors.surface },
  pin: { minWidth: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  pinText: { color: colors.surface, fontSize: 12, fontFamily: font.semibold, textAlign: 'center' },
  markerSelected: { transform: [{ scale: 1.25 }] },
  summary: { gap: 4 },
  summaryLabel: { fontSize: typography.caption - 1, color: colors.textSecondary, fontFamily: font.medium },
  address: { fontSize: typography.body - 1, lineHeight: 24, color: colors.textPrimary, fontFamily: font.medium },
  landmarkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 2 },
  landmarkText: { flex: 1, fontSize: typography.caption, lineHeight: 20, color: colors.textPrimary, fontFamily: font.regular },
  meta: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular },
  error: { flex: 1, color: colors.warningInk, fontSize: typography.caption, lineHeight: 19, fontFamily: font.regular },
  loading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  directionsButton: {
    minHeight: 48,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.md,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
  },
  directionsText: { color: colors.primary, fontSize: typography.caption + 1, fontFamily: font.semibold, textAlign: 'center' },
  buttonText: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold, textAlign: 'center' },
  disclosureGroup: { borderTopWidth: 1, borderTopColor: colors.borderSoft, marginTop: 2 },
  disclosureRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  disclosureDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  disclosureLabelWrap: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  disclosureTitle: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.primary },
  disclosureTitleSecondary: { fontSize: typography.caption, fontFamily: font.medium, color: colors.textSecondary },
  disclosureMeta: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  historyPanel: { gap: 10, paddingBottom: 10 },
  historyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 36 },
  historyTitle: { fontSize: typography.caption, color: colors.textPrimary, fontFamily: font.semibold },
  refreshBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, paddingLeft: 10 },
  historyRefresh: { fontSize: typography.caption, color: colors.primary, fontFamily: font.semibold },
  historySection: { gap: 8, paddingTop: 2 },
  historyRow: { minHeight: 54, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 8, paddingHorizontal: 6 },
  historyRowSelected: { backgroundColor: colors.primarySoft, borderRadius: radius.sm, paddingHorizontal: 8 },
  historyAddress: { fontSize: typography.caption, lineHeight: 20, color: colors.textPrimary, fontFamily: font.medium },
  mapActionLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start', paddingRight: 10 },
  retentionFooter: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingTop: 4 },
  eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 6 },
  eventFlag: { width: 10, height: 18, borderLeftWidth: 2, borderTopWidth: 2, borderColor: colors.warningInk, marginLeft: 4, marginTop: 3 },
  timelineMarker: { width: 20, alignItems: 'center', paddingTop: 4 },
  ringSmall: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.surface },
  pinSmall: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  timelineCopy: { flex: 1, gap: 2 },
  timelineTitle: { fontSize: typography.caption, color: colors.textPrimary, fontFamily: font.semibold },
  techPanel: { gap: 6, paddingBottom: 8 },
  addressPrompt: { gap: 8, backgroundColor: colors.surfaceSunken, borderRadius: radius.md, padding: 10, marginTop: 4 },
  addressPromptButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 12,
    alignSelf: 'flex-start',
  },
  addressRetryLink: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'flex-start' },
  devDiag: { backgroundColor: colors.surfaceSunken, borderRadius: radius.sm, padding: 8, marginTop: 4 },
  devDiagText: { fontSize: 11, lineHeight: 15, color: colors.textSecondary, fontFamily: font.regular },
  disclaimer: { fontSize: typography.caption - 1, color: colors.textSecondary, lineHeight: 19, fontFamily: font.regular },
  mapAttribution: { fontSize: 11, lineHeight: 15, color: colors.textSecondary, fontFamily: font.regular },
});
