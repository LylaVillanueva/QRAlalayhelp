import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import * as Location from 'expo-location';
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
  hasUsableCoordinates,
  locationKey,
  locationState,
  resolveMapStyleUrl,
} = require('./locationMapUtils');

let MapLibre = null;
if (Platform.OS !== 'web' && Constants.appOwnership !== 'expo') {
  try { MapLibre = require('@maplibre/maplibre-react-native'); } catch { /* Expo Go and unlinked preview clients keep the list fallback. */ }
}
const NativeMap = MapLibre?.Map;
const NativeCamera = MapLibre?.Camera;
const NativeMarker = MapLibre?.Marker;
const MAP_STYLE_URL = resolveMapStyleUrl(process.env.EXPO_PUBLIC_MAP_STYLE_URL);
const MAP_LOAD_TIMEOUT_MS = 15000;

function stateLabel(location, t) {
  if (location?.source === 'scan') return t('locScanNotLive');
  const state = locationState(location);
  if (state === 'live') return t('locLive');
  if (state === 'stale') return t('locStale');
  if (state === 'last_known') return t('locLastKnown');
  if (state === 'historical') return t('locHistorical');
  if (state === 'stopped') return t('locStopped');
  return t('locUnavailable');
}

function stateStyle(location) {
  const state = locationState(location);
  if (state === 'live') return styles.statusLive;
  if (state === 'stale') return styles.statusStale;
  if (state === 'stopped') return styles.statusStopped;
  return styles.statusMuted;
}

function requesterTitle(location, t) {
  if (location?.source === 'scan') return t('locInitialScan');
  return location?.requesterNumber == null ? t('locRequester') : t('locRequesterN', { number: location.requesterNumber });
}

function readableAddress(value) {
  if (!value) return '';
  if (value.formattedAddress) return value.formattedAddress;
  return [value.name, [value.streetNumber, value.street].filter(Boolean).join(' '), value.district, value.city, value.region]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .join(', ');
}

function coordinatesText(latitude, longitude) {
  return `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
}

export default function CaseLocationCard({ alert, allowRequesterLocations = false }) {
  const { t } = useAccessibilitySettings();
  const [locations, setLocations] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null);
  const [address, setAddress] = useState('');
  const [addressUnavailable, setAddressUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshUnavailable, setRefreshUnavailable] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const [mapRetry, setMapRetry] = useState(0);
  const lastGeocode = useRef(null);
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

  function finishMapLoad() {
    clearMapLoadTimer();
    setMapReady(true);
    setMapUnavailable(false);
  }

  function failMapLoad() {
    clearMapLoadTimer();
    setMapReady(false);
    setMapUnavailable(true);
  }

  function retryMap() {
    clearMapLoadTimer();
    lastFitSignature.current = '';
    setMapReady(false);
    setMapUnavailable(false);
    setMapRetry((value) => value + 1);
  }

  useEffect(() => {
    setLocations([]);
    setSelectedKey(null);
    setMapReady(false);
    setMapUnavailable(false);
    clearMapLoadTimer();
    lastFitSignature.current = '';
    return clearMapLoadTimer;
  }, [alert.id]);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        if (allowRequesterLocations) {
          if (typeof api.listCaseRequestLocations !== 'function') throw new Error('Location list is unavailable.');
          const value = await api.listCaseRequestLocations(alert.id);
          if (active) setLocations(Array.isArray(value) ? value : []);
        } else if (typeof api.getCaseLiveLocation === 'function') {
          const value = await api.getCaseLiveLocation(alert.id);
          if (active) setLocations(value ? [{ ...value, requesterNumber: 1 }] : []);
        } else if (active) {
          setLocations([]);
        }
        if (active) setRefreshUnavailable(false);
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

  const sessionLocations = useMemo(() => locations.map((location) => ({ ...location, source: 'share' })), [locations]);
  const hasSharedCoordinate = sessionLocations.some((location) => hasUsableCoordinates(location)
    && ['live', 'stale', 'last_known', 'historical'].includes(locationState(location)));
  const scanLocation = useMemo(() => {
    const latitude = allowRequesterLocations ? alert.scan_latitude : (alert.scan_latitude ?? alert.mapLatitude);
    const longitude = allowRequesterLocations ? alert.scan_longitude : (alert.scan_longitude ?? alert.mapLongitude);
    const scannedAt = Date.parse(alert.location_captured_at || alert.created_at || '');
    if (hasSharedCoordinate || alert.status === 'closed' || latitude == null || longitude == null
      || !Number.isFinite(scannedAt) || Date.now() - scannedAt >= 30 * 60 * 1000) return null;
    return {
      requesterNumber: null,
      state: 'unavailable',
      source: 'scan',
      latitude,
      longitude,
      accuracyMeters: alert.scan_accuracy_meters ?? alert.accuracy_meters ?? null,
      lastSharedAt: alert.location_captured_at || alert.created_at || null,
    };
  }, [allowRequesterLocations, alert.scan_latitude, alert.scan_longitude, alert.mapLatitude, alert.mapLongitude,
    alert.location_captured_at, alert.created_at, alert.status, alert.scan_accuracy_meters, alert.accuracy_meters, hasSharedCoordinate]);

  const displayLocations = useMemo(() => scanLocation ? [...sessionLocations, scanLocation] : sessionLocations,
    [sessionLocations, scanLocation]);
  const mapLocations = useMemo(() => displayLocations.filter(hasUsableCoordinates), [displayLocations]);
  const latestLocation = useMemo(() => mapLocations
    .filter((location) => location.source !== 'scan' && ['live', 'stale'].includes(locationState(location)))
    .sort((left, right) => Date.parse(right.lastSharedAt || '') - Date.parse(left.lastSharedAt || ''))[0]
    || mapLocations.find((location) => location.source !== 'scan' && ['last_known', 'historical'].includes(locationState(location)))
    || mapLocations.find((location) => location.source === 'scan')
    || mapLocations[0] || null, [mapLocations]);
  const selectedLocation = displayLocations.find((location) => locationKey(location) === selectedKey)
    || latestLocation || displayLocations[0] || null;
  const activeRequestCount = allowRequesterLocations
    ? Number(locations[0]?.activeRequestCount || 0)
    : null;
  const markerSignature = mapLocations.map(locationKey).sort().join('|');
  const timestamp = selectedLocation?.lastSharedAt ? new Date(selectedLocation.lastSharedAt) : null;
  const selectedHasCoordinates = hasUsableCoordinates(selectedLocation);

  useEffect(() => {
    if (!NativeMap || !NativeCamera || !NativeMarker || !mapLocations.length || mapUnavailable) {
      clearMapLoadTimer();
      return undefined;
    }
    startMapLoadTimer();
    return clearMapLoadTimer;
  }, [alert.id, mapLocations.length, mapRetry, mapUnavailable]);

  useEffect(() => {
    if (!mapReady || !cameraRef.current || !mapLocations.length || markerSignature === lastFitSignature.current) return;
    lastFitSignature.current = markerSignature;
    if (mapLocations.length > 1) {
      const bounds = boundsForLocations(mapLocations);
      if (bounds) cameraRef.current.fitBounds(bounds, { padding: { top: 36, right: 36, bottom: 36, left: 36 }, duration: 350 });
    } else {
      const center = coordinatesForMap(mapLocations[0]);
      if (center) cameraRef.current.easeTo({ center, zoom: 15, duration: 350 });
    }
  }, [mapReady, markerSignature, mapLocations]);

  useEffect(() => {
    if (!selectedKey || !mapReady || !selectedHasCoordinates || !cameraRef.current) return;
    const center = coordinatesForMap(selectedLocation);
    if (center) cameraRef.current.easeTo({ center, zoom: 15, duration: 350 });
  }, [selectedKey, mapReady, selectedHasCoordinates, selectedLocation?.latitude, selectedLocation?.longitude]);

  useEffect(() => {
    let active = true;
    if (!selectedHasCoordinates || selectedLocation.source === 'scan') {
      setAddress('');
      setAddressUnavailable(false);
      return () => { active = false; };
    }
    const latitude = Number(selectedLocation.latitude);
    const longitude = Number(selectedLocation.longitude);
    const prior = lastGeocode.current;
    const distanceMoved = prior ? Math.hypot(
      (latitude - prior.latitude) * 111320,
      (longitude - prior.longitude) * 111320 * Math.cos(latitude * Math.PI / 180),
    ) : Infinity;
    const sinceLastGeocode = prior ? Date.now() - prior.at : Infinity;
    if (prior && (sinceLastGeocode < 2 * 60 * 1000
      || (sinceLastGeocode < 5 * 60 * 1000 && distanceMoved < 250))) return () => { active = false; };
    setAddress('');
    setAddressUnavailable(false);
    lastGeocode.current = { latitude, longitude, at: Date.now() };
    // Reverse geocoding stays on the authorized staff device; QRAlalay does not store the result.
    Location.reverseGeocodeAsync({ latitude, longitude })
      .then((results) => {
        if (!active) return;
        const value = readableAddress(results?.[0]);
        setAddress(value);
        setAddressUnavailable(!value);
      })
      .catch(() => { if (active) setAddressUnavailable(true); });
    return () => { active = false; };
  }, [selectedHasCoordinates, selectedLocation?.latitude, selectedLocation?.longitude, selectedLocation?.source]);

  function selectLocation(location) {
    setSelectedKey(locationKey(location));
  }

  async function directions() {
    const url = directionsUrlForLocation(selectedLocation);
    if (!url) return;
    try { await Linking.openURL(url); }
    catch { AppAlert.error(t('locDirectionsFailed'), t('locDirectionsFailedBody')); }
  }

  return <View style={styles.card}>
    <View style={styles.headingRow}>
      <Text style={styles.title}>{t('location')}</Text>
      {allowRequesterLocations && <Text style={styles.requestCount}>
        {t(activeRequestCount === 1 ? 'locActiveRequestOne' : 'locActiveRequests', { count: activeRequestCount })}
      </Text>}
    </View>
    <Text style={styles.disclaimer}>{t('locDisclaimer')}</Text>

    {mapLocations.length > 0 && (!NativeMap || !NativeCamera || !NativeMarker) ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locMapPreviewUnavailable')}</Text>
      <Text style={styles.meta}>{t('locMapPreviewUnavailableBody')}</Text>
    </View> : null}
    {mapLocations.length > 0 && NativeMap && NativeCamera && NativeMarker && mapUnavailable ? <View style={styles.mapFallback}>
      <Text style={styles.mapFallbackTitle}>{t('locTilesUnavailable')}</Text>
      <Text style={styles.meta}>{t('locTilesUnavailableBody')}</Text>
      <TouchableOpacity style={styles.retryButton} accessibilityRole="button" onPress={retryMap}>
        <Text style={styles.buttonText}>{t('locRetryMap')}</Text>
      </TouchableOpacity>
    </View> : null}
    {mapLocations.length > 0 && NativeMap && NativeCamera && NativeMarker && !mapUnavailable ? <NativeMap
      key={`case-location-map-${alert.id}-${mapRetry}`}
      style={styles.map}
      mapStyle={MAP_STYLE_URL}
      attribution
      attributionPosition={{ bottom: 8, right: 8 }}
      logo={false}
      onWillStartLoadingMap={startMapLoadTimer}
      onDidFinishRenderingMapFully={finishMapLoad}
      onDidFailLoadingMap={failMapLoad}>
      <NativeCamera
        ref={cameraRef}
        initialViewState={{ center: coordinatesForMap(latestLocation), zoom: 13 }}
      />
      {mapLocations.map((location) => {
        const state = locationState(location);
        const selected = locationKey(location) === locationKey(selectedLocation);
        const markerColor = location.source === 'scan' || ['last_known', 'historical'].includes(state) ? colors.textSecondary
          : state === 'live' ? colors.successInk : colors.warningInk;
        const markerNumber = location.source === 'scan' ? 'S' : (location.requesterNumber ?? '•');
        return <NativeMarker
          key={locationKey(location)}
          id={locationKey(location)}
          lngLat={coordinatesForMap(location)}
          selected={selected}
          onPress={() => selectLocation(location)}
          accessibilityRole="button"
          accessibilityLabel={`${requesterTitle(location, t)}, ${stateLabel(location, t)}`}>
          <View style={[styles.marker, { backgroundColor: markerColor }, selected && styles.markerSelected]}>
            <Text style={styles.markerNumber}>{markerNumber}</Text>
          </View>
        </NativeMarker>;
      })}
    </NativeMap> : null}
    {mapLocations.length > 0 && <Text style={styles.mapAttribution}>{OPENFREEMAP_ATTRIBUTION}</Text>}

    {allowRequesterLocations && <View style={styles.requesterList}>
      {sessionLocations.map((location) => {
        const selected = locationKey(location) === locationKey(selectedLocation);
        const hasPoint = hasUsableCoordinates(location);
        return <TouchableOpacity
          key={locationKey(location)}
          style={[styles.requesterRow, selected && styles.requesterRowSelected]}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          accessibilityLabel={`${requesterTitle(location, t)}, ${stateLabel(location, t)}`}
          onPress={() => selectLocation(location)}>
          <View style={styles.requesterCopy}>
            <Text style={styles.requesterTitle}>{requesterTitle(location, t)}</Text>
            <Text style={[styles.status, stateStyle(location)]}>{stateLabel(location, t)}</Text>
            {hasPoint && location.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(location.accuracyMeters) })}</Text>}
            {location.lastSharedAt && <Text style={styles.meta}>{t('locLastUpdated', { time: new Date(location.lastSharedAt).toLocaleString() })}</Text>}
            {location.locationDescription && <Text style={styles.meta}>{t('locLandmark', { landmark: location.locationDescription })}</Text>}
            {!hasPoint && <Text style={styles.meta}>{t('locNoSessionLocation')}</Text>}
          </View>
          {selected && <Text style={styles.selectedLabel}>{t('locSelected')}</Text>}
        </TouchableOpacity>;
      })}
      {scanLocation && <TouchableOpacity
        style={[styles.requesterRow, locationKey(selectedLocation) === 'scan' && styles.requesterRowSelected]}
        accessibilityRole="button"
        accessibilityState={{ selected: locationKey(selectedLocation) === 'scan' }}
        onPress={() => selectLocation(scanLocation)}>
        <View style={styles.requesterCopy}>
          <Text style={styles.requesterTitle}>{requesterTitle(scanLocation, t)}</Text>
          <Text style={[styles.status, styles.statusMuted]}>{stateLabel(scanLocation, t)}</Text>
          {scanLocation.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(scanLocation.accuracyMeters) })}</Text>}
          {scanLocation.lastSharedAt && <Text style={styles.meta}>{t('locCaptured', { time: new Date(scanLocation.lastSharedAt).toLocaleString() })}</Text>}
        </View>
        {locationKey(selectedLocation) === 'scan' && <Text style={styles.selectedLabel}>{t('locSelected')}</Text>}
      </TouchableOpacity>}
    </View>}

    {refreshUnavailable && <Text style={styles.error}>{t('locRefreshFailed')}</Text>}
    {loading && locations.length === 0 ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.meta}>{t('locLoading')}</Text></View> : null}
    {!selectedLocation || !selectedHasCoordinates ? <>
      <Text style={[styles.status, stateStyle(selectedLocation)]}>{selectedLocation ? stateLabel(selectedLocation, t) : t('locUnavailable')}</Text>
      <Text style={styles.meta}>{t('locNoCoordinates')}</Text>
      {alert.location && alert.location !== 'Location unavailable' && <Text style={styles.address}>{t('locLandmark', { landmark: alert.location })}</Text>}
    </> : <>
      {!allowRequesterLocations && <Text style={[styles.status, stateStyle(selectedLocation)]}>{stateLabel(selectedLocation, t)}</Text>}
      <Text style={styles.address}>{selectedLocation.source === 'scan'
        ? t('locInitialScanNotLive')
        : selectedLocation.locationStatus === 'historical' ? t('locHistorical')
        : address || (addressUnavailable ? t('locAddressUnavailable') : t('locFindingAddress'))}</Text>
      {selectedLocation.locationDescription && <Text style={styles.meta}>{t('locLandmark', { landmark: selectedLocation.locationDescription })}</Text>}
      {alert.location && alert.location !== 'Location unavailable' && <Text style={styles.meta}>{t('locScanNote', { note: alert.location })}</Text>}
      {selectedLocation.accuracyMeters != null && <Text style={styles.meta}>{t('locAccuracy', { meters: Math.round(selectedLocation.accuracyMeters) })}</Text>}
      {timestamp && <Text style={styles.meta}>{t(selectedLocation.source === 'scan' ? 'locCaptured' : selectedLocation.locationStatus === 'historical' ? 'locLastReported' : 'locLastUpdated', { time: timestamp.toLocaleString() })}</Text>}
      <Text style={styles.coordinates}>{t('locCoordinates', { value: coordinatesText(selectedLocation.latitude, selectedLocation.longitude) })}</Text>
      <TouchableOpacity
        style={[styles.button, !selectedHasCoordinates && styles.buttonDisabled]}
        accessibilityRole="button"
        accessibilityState={{ disabled: !selectedHasCoordinates }}
        disabled={!selectedHasCoordinates}
        onPress={directions}>
        <Text style={styles.buttonText}>{t('locDirections')}</Text>
      </TouchableOpacity>
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 0, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, padding: spacing.card, gap: 8 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  title: { fontSize: typography.detail, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  requestCount: { fontSize: typography.caption, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  status: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold' },
  statusLive: { color: colors.successInk },
  statusStale: { color: colors.warningInk },
  statusStopped: { color: colors.textSecondary },
  statusMuted: { color: colors.textSecondary },
  disclaimer: { fontSize: typography.caption, color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5) },
  map: { height: 220, borderRadius: 12, overflow: 'hidden' },
  mapFallback: { minHeight: 110, justifyContent: 'center', alignItems: 'center', gap: 6, padding: 12,
    borderWidth: 1, borderStyle: 'dashed', borderColor: colors.border, borderRadius: 12, backgroundColor: colors.surface },
  mapFallbackTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  retryButton: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10,
    backgroundColor: colors.primarySoft, paddingHorizontal: 14, marginTop: 4 },
  mapAttribution: { fontSize: 10, lineHeight: 14, color: colors.textSecondary, textAlign: 'right' },
  marker: { minWidth: 30, height: 30, borderRadius: 15, borderWidth: 2, borderColor: colors.surface,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  markerSelected: { borderColor: colors.primary, borderWidth: 3, transform: [{ scale: 1.12 }] },
  markerNumber: { color: colors.surface, fontSize: 12, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  requesterList: { gap: 6 },
  requesterRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface },
  requesterRowSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  requesterCopy: { flex: 1, gap: 2 },
  requesterTitle: { fontSize: typography.caption, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  selectedLabel: { fontSize: typography.caption, color: colors.primary, fontFamily: 'Poppins_600SemiBold' },
  address: { fontSize: typography.body, color: colors.text, fontFamily: 'Poppins_500Medium' },
  meta: { fontSize: typography.caption, color: colors.textSecondary },
  coordinates: { fontSize: typography.caption, color: colors.textSecondary },
  error: { color: colors.warningInk, fontSize: typography.caption },
  loading: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  button: { minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: colors.primarySoft, borderWidth: 0, borderColor: colors.primary, paddingHorizontal: 12 },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: colors.primary, fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
});
