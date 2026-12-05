import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import Text from './AppText';
import { colors, spacing, typography } from '../constants/theme';
import { api } from '../services/api';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';
const {
  OPENFREEMAP_ATTRIBUTION,
  boundsForLocations,
  coordinatesForMap,
  directionsUrlForLocation,
  hasCoordinates,
  locationState,
  resolveMapStyleUrl,
} = require('../utils/locationMapUtils');
const { groupRequesterHistory, markerKind, recordKey } = require('../utils/locationHistory');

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
  if (group.latest) return group.latest.recordState === 'initial' ? 'unavailable' : group.latest.recordState;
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
  const [selectedRequester, setSelectedRequester] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshUnavailable, setRefreshUnavailable] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [mapRetry, setMapRetry] = useState(0);
  const cameraRef = useRef(null);
  const mapLoadTimer = useRef(null);
  const lastFitSignature = useRef('');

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
    setSelectedRequester(null);
    setSelectedPoint(null);
    setDetailsOpen(false);
    setMapReady(false);
    setMapUnavailable(false);
    clearMapLoadTimer();
    lastFitSignature.current = '';
    return clearMapLoadTimer;
  }, [alert.id]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      let requestListFailed = false;
      try {
        if (allowRequesterLocations) {
          const [current, history, historyStatus] = await Promise.allSettled([
            typeof api.listCaseRequestLocations === 'function' ? api.listCaseRequestLocations(alert.id) : Promise.reject(new Error('unavailable')),
            typeof api.listCaseLocationHistory === 'function' ? api.listCaseLocationHistory(alert.id) : Promise.reject(new Error('unavailable')),
            typeof api.listCaseLocationHistoryStatus === 'function' ? api.listCaseLocationHistoryStatus(alert.id) : Promise.reject(new Error('unavailable')),
          ]);
          if (!active) return;
          requestListFailed = current.status === 'rejected';
          setCurrentRows(current.status === 'fulfilled' && Array.isArray(current.value) ? current.value : []);
          if (history.status === 'fulfilled') {
            setHistoryRows(Array.isArray(history.value) ? history.value : []);
            setHistoryUnavailable(false);
          } else {
            setHistoryUnavailable(true);
          }
          if (historyStatus.status === 'fulfilled') {
            setHistoryStatusRows(Array.isArray(historyStatus.value) ? historyStatus.value : []);
            setHistoryStatusUnavailable(false);
          } else {
            setHistoryStatusRows([]);
            setHistoryStatusUnavailable(true);
          }
        } else if (typeof api.getCaseLiveLocation === 'function') {
          const value = await api.getCaseLiveLocation(alert.id);
          if (active) setCurrentRows(value ? [{ ...value, requesterNumber: 1 }] : []);
        } else if (active) {
          setCurrentRows([]);
        }
        if (active) setRefreshUnavailable(requestListFailed);
      } catch {
        if (active) setRefreshUnavailable(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    setLoading(true);
    void refresh();
    const timer = setInterval(refresh, 20000);
    return () => { active = false; clearInterval(timer); };
  }, [alert.id, allowRequesterLocations]);

  // When history cannot be read (or this account sees only the current point),
  // the current rows are shown as each requester's latest point. Nothing else
  // is inferred.
  const groups = useMemo(() => {
    const evidence = historyUnavailable || !allowRequesterLocations
      ? currentRows.filter(hasCoordinates).map((row) => ({
        recordType: 'latest',
        recordState: ['live', 'stale', 'last_known', 'historical'].includes(locationState(row)) ? locationState(row) : 'historical',
        requesterNumber: row.requesterNumber ?? null,
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        accuracyMeters: row.accuracyMeters ?? null,
        serverReceivedAt: row.lastSharedAt || null,
        locationDescription: row.locationDescription || null,
        estimatedAddress: row.estimatedAddress || row.estimated_address || null,
        requestSessionId: `current-${row.requesterNumber}`,
      }))
      : historyRows;
    const requesterRows = [...currentRows];
    for (const status of historyStatusRows) {
      if (status.requesterNumber == null || requesterRows.some((row) => Number(row.requesterNumber) === status.requesterNumber)) continue;
      requesterRows.push({ requesterNumber: status.requesterNumber, activeRequestCount: 0, state: 'unavailable' });
    }
    const list = groupRequesterHistory(requesterRows, evidence);
    // Legacy fallback: the case's initial scan point, only while history is
    // unavailable, the case is open and the 30-minute window has not passed.
    const latitude = allowRequesterLocations ? alert.scan_latitude : (alert.scan_latitude ?? alert.mapLatitude);
    const longitude = allowRequesterLocations ? alert.scan_longitude : (alert.scan_longitude ?? alert.mapLongitude);
    const scannedAt = Date.parse(alert.location_captured_at || alert.created_at || '');
    const anyPoint = list.some((group) => group.records.length);
    if ((historyUnavailable || !historyRows.length || !allowRequesterLocations) && !anyPoint && alert.status !== 'closed'
      && hasCoordinates({ latitude, longitude }) && Number.isFinite(scannedAt) && Date.now() - scannedAt < 30 * 60 * 1000) {
      const point = {
        source: 'scan', recordType: 'initial', recordState: 'initial', requesterNumber: null,
        latitude: Number(latitude), longitude: Number(longitude),
        accuracyMeters: alert.scan_accuracy_meters ?? alert.accuracy_meters ?? null,
        serverReceivedAt: alert.location_captured_at || alert.created_at || null,
        locationDescription: alert.location || null,
        estimatedAddress: alert.estimated_address || alert.estimatedAddress || null,
        requestSessionId: 'scan',
      };
      list.push({ requesterNumber: null, scan: true, current: null, records: [point], initial: point, latest: null, intermediate: [] });
    }
    return list;
  }, [currentRows, historyRows, historyStatusRows, historyUnavailable, allowRequesterLocations, alert.scan_latitude, alert.scan_longitude,
    alert.mapLatitude, alert.mapLongitude, alert.location_captured_at, alert.created_at, alert.status,
    alert.scan_accuracy_meters, alert.accuracy_meters]);

  const groupKey = (group) => (group.scan ? 'scan' : `requester-${group.requesterNumber ?? 'none'}`);
  const group = groups.find((item) => groupKey(item) === selectedRequester)
    || groups.find((item) => ['live', 'stale'].includes(requesterState(item)))
    || groups.find((item) => item.records.length)
    || groups[0] || null;
  const points = group?.records || [];
  const point = points.find((item) => recordKey(item) === selectedPoint) || group?.latest || group?.initial || points[points.length - 1] || null;
  const activeRequestCount = allowRequesterLocations
    ? Number(currentRows[0]?.activeRequestCount || historyRows[0]?.active_request_count || 0)
    : null;
  const markerSignature = `${group ? groupKey(group) : ''}:${points.map(recordKey).join('|')}`;
  const storedEstimatedAddress = point?.estimatedAddress?.trim() || '';
  const nearbyAddress = storedEstimatedAddress;

  useEffect(() => {
    if (!NativeMap || !NativeCamera || !NativeMarker || !points.length || mapUnavailable) {
      clearMapLoadTimer();
      return undefined;
    }
    startMapLoadTimer();
    return clearMapLoadTimer;
  }, [alert.id, points.length > 0, mapRetry, mapUnavailable]);

  useEffect(() => {
    if (!mapReady || !cameraRef.current || !points.length || markerSignature === lastFitSignature.current) return;
    lastFitSignature.current = markerSignature;
    if (points.length > 1) {
      const bounds = boundsForLocations(points);
      if (bounds) cameraRef.current.fitBounds(bounds, { padding: { top: 36, right: 36, bottom: 36, left: 36 }, duration: 350 });
    } else {
      const center = coordinatesForMap(points[0]);
      if (center) cameraRef.current.easeTo({ center, zoom: 15, duration: 350 });
    }
  }, [mapReady, markerSignature]);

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
  const pointKind = point ? kindOf(point) : null;
  const groupState = group ? requesterState(group) : 'unavailable';
  const groupHistoryStatus = group
    ? historyStatusRows.find((row) => row.requesterNumber === group.requesterNumber) || null
    : null;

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
          onPress={() => { setSelectedRequester(groupKey(item)); setSelectedPoint(null); }}>
          <View style={[styles.tabDot, { backgroundColor: stateColor(state) }]} />
          <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{requesterLabel(item, t)}</Text>
        </TouchableOpacity>;
      })}
    </View>}

    {points.length > 0 && !hasNativeMap ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locMapPreviewUnavailable')}</Text>
      <Text style={styles.meta}>{t('locMapPreviewUnavailableBody')}</Text>
    </View> : null}
    {points.length > 0 && hasNativeMap && mapUnavailable ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locTilesUnavailable')}</Text>
      <Text style={styles.meta}>{t('locTilesUnavailableBody')}</Text>
      <TouchableOpacity style={styles.retryButton} accessibilityRole="button" onPress={retryMap}>
        <Text style={styles.buttonText}>{t('locRetryMap')}</Text>
      </TouchableOpacity>
    </View> : null}
    {points.length > 0 && hasNativeMap && !mapUnavailable ? <NativeMap
      key={`case-location-map-${alert.id}-${mapRetry}`}
      style={styles.map}
      mapStyle={MAP_STYLE_URL}
      attribution
      attributionPosition={{ bottom: 8, right: 8 }}
      logo={false}
      onWillStartLoadingMap={startMapLoadTimer}
      onDidFinishRenderingMapFully={finishMapLoad}
      onDidFailLoadingMap={failMapLoad}>
      <NativeCamera ref={cameraRef} initialViewState={{ center: coordinatesForMap(point || points[0]), zoom: 14 }} />
      {/* Separate markers only; points are never joined into a path. */}
      {points.map((item) => {
        const kind = kindOf(item);
        const selected = point && recordKey(item) === recordKey(point);
        const color = kind === 'latest' ? stateColor(item.recordState) === colors.textSecondary ? colors.primary : stateColor(item.recordState) : colors.primary;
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
    {points.length > 0 && <Text style={styles.legend}>{t('locLegend')}</Text>}
    {points.length > 0 && <Text style={styles.mapAttribution}>{OPENFREEMAP_ATTRIBUTION}</Text>}

    {refreshUnavailable && <Text style={styles.error}>{t('locRefreshFailed')}</Text>}
    {historyUnavailable && allowRequesterLocations && <Text style={styles.error}>{t('locHistoryUnavailable')}</Text>}
    {historyStatusUnavailable && allowRequesterLocations && !historyUnavailable && <Text style={styles.error}>{t('locHistoryStatusUnavailable')}</Text>}
    {loading && !currentRows.length && !historyRows.length ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text></View> : null}

    {!loading && group && !point ? <View style={styles.summary}>
      <Text style={[styles.status, { color: stateColor(groupState) }]}>{requesterStateLabel(groupState, t)}</Text>
      {groupHistoryStatus
        ? <Text style={styles.meta}>{historyStatusLabel(groupHistoryStatus.historyStatus, t)}</Text>
        : <Text style={styles.meta}>{historyStatusUnavailable ? t('locHistoryStatusUnavailable') : t('locClosedNoHistory')}</Text>}
      {groupHistoryStatus?.locationSubmissionStatus === 'unknown'
        ? <Text style={styles.meta}>{t('locSubmissionUnknown')}</Text> : null}
      {group.current?.locationDescription ? <Text style={styles.meta}>{t('locLandmark', { landmark: group.current.locationDescription })}</Text> : null}
    </View> : null}
    {!loading && !group ? <View style={styles.summary}>
      {alert.location
        ? <>
          <Text style={styles.address}>{alert.location}</Text>
          <Text style={styles.meta}>{t('locReportedAddress')}</Text>
        </>
        : <Text style={styles.meta}>{historyStatusUnavailable ? t('locHistoryStatusUnavailable') : t('locClosedNoHistory')}</Text>}
    </View> : null}

    {point ? <View style={styles.summary}>
      {nearbyAddress
        ? <>
          <Text style={styles.address}>{nearbyAddress}</Text>
          <Text style={styles.meta}>{t('locSavedEstimatedAddress')}</Text>
        </>
        : point.locationDescription
          ? <>
            <Text style={styles.address}>{point.locationDescription}</Text>
            <Text style={styles.meta}>{t('locReportedAddress')}</Text>
          </>
          : <>
            <Text style={styles.coordinates}>{t('locCoordinates', { value: coordinatesText(point.latitude, point.longitude) })}</Text>
            <Text style={styles.meta}>{t('locAddressUnavailable')}</Text>
          </>}
      <Text style={[styles.status, { color: stateColor(point.recordState) }]}>{pointTitle(point, pointKind, t)} · {pointStateLabel(point, t)}</Text>
      {groupHistoryStatus && <Text style={styles.meta}>{historyStatusLabel(groupHistoryStatus.historyStatus, t)}</Text>}
      {groupHistoryStatus?.locationSubmissionStatus === 'unknown'
        ? <Text style={styles.meta}>{t('locSubmissionUnknown')}</Text> : null}
      {!group.scan && group.requesterNumber != null && <Text style={styles.meta}>{t('locReportedBy', { number: group.requesterNumber })}</Text>}
      {nearbyAddress && point.locationDescription && <Text style={styles.meta}>{t('locLandmark', { landmark: point.locationDescription })}</Text>}
      {!nearbyAddress && !point.locationDescription && <Text style={styles.meta}>{t('locAddressFallback')}</Text>}
      {point.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(point.accuracyMeters) })}</Text>}
      {when(point.serverReceivedAt) && <Text style={styles.meta}>{t('locServerTime', { time: when(point.serverReceivedAt) })}</Text>}
      <TouchableOpacity style={styles.button} accessibilityRole="button" onPress={directions}>
        <Text style={styles.buttonText}>{t('locDirections')}</Text>
      </TouchableOpacity>
    </View> : null}

    {points.length > 0 && <TouchableOpacity style={styles.detailsToggle} accessibilityRole="button"
      accessibilityState={{ expanded: detailsOpen }} onPress={() => setDetailsOpen((value) => !value)}>
      <Text style={styles.buttonText}>{detailsOpen ? t('locHideDetails') : t('locDetailsTimeline', { count: points.length })}</Text>
    </TouchableOpacity>}
    {detailsOpen && <View style={styles.timeline}>
      {/* Only points the server returned, in server receipt order. */}
      {points.map((item) => {
        const kind = kindOf(item);
        const selected = point && recordKey(item) === recordKey(point);
        return <TouchableOpacity key={recordKey(item)} style={[styles.timelineRow, selected && styles.timelineRowSelected]}
          accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setSelectedPoint(recordKey(item))}>
          <View style={styles.timelineMarker}>
            {kind === 'initial' ? <View style={[styles.ringSmall]} /> : kind === 'intermediate' ? <View style={styles.dotSmall} /> : <View style={styles.pinSmall} />}
          </View>
          <View style={styles.timelineCopy}>
            <Text style={styles.timelineTitle}>{pointTitle(item, kind, t)} · {pointStateLabel(item, t)}</Text>
            {when(item.serverReceivedAt) && <Text style={styles.meta}>{t('locServerTime', { time: when(item.serverReceivedAt) })}</Text>}
            {when(item.deviceCapturedAt) && <Text style={styles.meta}>{t('locDeviceTime', { time: when(item.deviceCapturedAt) })}</Text>}
            {item.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(item.accuracyMeters) })}</Text>}
            {item.estimatedAddress && <Text style={styles.address}>{item.estimatedAddress}</Text>}
            <Text style={styles.coordinates}>{t('locCoordinates', { value: coordinatesText(item.latitude, item.longitude) })}</Text>
          </View>
          {selected && <Text style={styles.selectedLabel}>{t('locSelected')}</Text>}
        </TouchableOpacity>;
      })}
    </View>}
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
  map: { height: 220, borderRadius: 12, overflow: 'hidden' },
  mapFallback: { minHeight: 110, justifyContent: 'center', alignItems: 'center', gap: 6, padding: 12,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  mapFallbackTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  retryButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10,
    backgroundColor: colors.primarySoft, paddingHorizontal: 14, marginTop: 4 },
  legend: { fontSize: typography.caption, color: colors.textSecondary },
  mapAttribution: { fontSize: 10, lineHeight: 14, color: colors.textSecondary, textAlign: 'right' },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 4, backgroundColor: colors.surface },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.surface },
  pin: { minWidth: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  pinText: { color: colors.surface, fontSize: 12, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  markerSelected: { transform: [{ scale: 1.25 }] },
  summary: { gap: 4 },
  address: { fontSize: typography.body, color: colors.text, fontFamily: 'Poppins_500Medium' },
  meta: { fontSize: typography.caption, color: colors.textSecondary },
  coordinates: { fontSize: typography.caption, color: colors.textSecondary },
  error: { color: colors.warningInk, fontSize: typography.caption },
  loading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: colors.primarySoft, paddingHorizontal: 12, marginTop: 4 },
  buttonText: { color: colors.primary, fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  detailsToggle: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: colors.border },
  timeline: { gap: 6 },
  timelineRow: { minHeight: 58, flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface },
  timelineRowSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  timelineMarker: { width: 20, alignItems: 'center', paddingTop: 4 },
  ringSmall: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: colors.primary, backgroundColor: colors.surface },
  dotSmall: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, marginTop: 3 },
  pinSmall: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  timelineCopy: { flex: 1, gap: 2 },
  timelineTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  selectedLabel: { fontSize: typography.caption, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
});
