import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import Text from './AppText';
import { colors, spacing, typography } from '../constants/theme';
import { api } from '../services/api';

const NativeMap = Platform.OS === 'web' ? null : require('react-native-maps').default;
const NativeMarker = Platform.OS === 'web' ? null : require('react-native-maps').Marker;

const STALE_AFTER_MS = 2 * 60 * 1000;
const GEOCODE_MIN_INTERVAL_MS = 2 * 60 * 1000;
const GEOCODE_MAX_INTERVAL_MS = 5 * 60 * 1000;
const GEOCODE_MIN_DISTANCE_METERS = 250;

function coordinatesText(latitude, longitude) {
  return `${Number(latitude).toFixed(5)}, ${Number(longitude).toFixed(5)}`;
}

function readableAddress(value) {
  if (!value) return '';
  if (value.formattedAddress) return value.formattedAddress;
  return [value.name, [value.streetNumber, value.street].filter(Boolean).join(' '), value.district, value.city, value.region]
    .filter((part, index, all) => part && all.indexOf(part) === index)
    .join(', ');
}

export default function CaseLocationCard({ alert }) {
  const [live, setLive] = useState(null);
  const [address, setAddress] = useState('');
  const [addressUnavailable, setAddressUnavailable] = useState(false);
  const lastGeocode = useRef(null);
  const mapRef = useRef(null);

  useEffect(() => {
    let active = true;
    const refresh = () => {
      if (typeof api.getCaseLiveLocation !== 'function') { setLive(null); return; }
      Promise.resolve(api.getCaseLiveLocation(alert.id)).then((value) => { if (active) setLive(value || null); })
        .catch(() => { if (active) setLive((previous) => previous ? { ...previous, state: 'stale' } : null); });
    };
    refresh();
    const timer = setInterval(refresh, 20000);
    return () => { active = false; clearInterval(timer); };
  }, [alert.id]);

  const current = useMemo(() => {
    if (live?.latitude != null && live?.longitude != null) return live;
    if (alert.mapLatitude != null && alert.mapLongitude != null) {
      const scanTime = Date.parse(alert.location_captured_at || alert.created_at || '');
      if (alert.status === 'closed' || !Number.isFinite(scanTime) || Date.now() - scanTime >= 30 * 60 * 1000) return null;
      return { latitude: alert.mapLatitude, longitude: alert.mapLongitude, accuracyMeters: alert.scan_accuracy_meters ?? alert.accuracy_meters ?? null,
        lastSharedAt: alert.live_location_updated_at || alert.location_captured_at || alert.created_at, state: 'unavailable', source: 'scan' };
    }
    return null;
  }, [live, alert.mapLatitude, alert.mapLongitude, alert.scan_accuracy_meters, alert.accuracy_meters, alert.live_location_updated_at, alert.location_captured_at, alert.created_at, alert.status]);

  useEffect(() => {
    if (!current || !mapRef.current?.animateToRegion) return;
    mapRef.current.animateToRegion({ latitude: current.latitude, longitude: current.longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 350);
  }, [current?.latitude, current?.longitude]);

  useEffect(() => {
    let active = true;
    if (!current) return () => { active = false; };
    const prior = lastGeocode.current;
    const distanceMoved = prior ? Math.hypot(
      (current.latitude - prior.latitude) * 111320,
      (current.longitude - prior.longitude) * 111320 * Math.cos(current.latitude * Math.PI / 180),
    ) : Infinity;
    const sinceLastGeocode = prior ? Date.now() - prior.at : Infinity;
    if (prior && (sinceLastGeocode < GEOCODE_MIN_INTERVAL_MS
      || (sinceLastGeocode < GEOCODE_MAX_INTERVAL_MS && distanceMoved < GEOCODE_MIN_DISTANCE_METERS))) {
      return () => { active = false; };
    }
    setAddress(''); setAddressUnavailable(false);
    lastGeocode.current = { latitude: current.latitude, longitude: current.longitude, at: Date.now() };
    // Expo's native reverse geocoder is used only on the authorized staff device;
    // the address is not sent to or stored in QRAlalay.
    Location.reverseGeocodeAsync({ latitude: current.latitude, longitude: current.longitude })
      .then((results) => {
        if (!active) return;
        const value = readableAddress(results?.[0]);
        setAddress(value);
        setAddressUnavailable(!value);
      })
      .catch(() => { if (active) setAddressUnavailable(true); });
    return () => { active = false; };
  }, [current?.latitude, current?.longitude]);

  const timestamp = current?.lastSharedAt ? new Date(current.lastSharedAt) : null;
  const age = timestamp ? Date.now() - timestamp.getTime() : null;
  const isLive = current?.source !== 'scan' && current?.state === 'active' && age != null && age <= STALE_AFTER_MS;
  const isStale = current?.source !== 'scan' && (current?.state === 'stale' || (current?.state === 'active' && age != null && age > STALE_AFTER_MS));
  const status = isLive ? 'Live location shared by the bystander' : isStale ? 'Location is stale; updates may be paused or unavailable' :
    live?.state === 'stopped' ? 'Bystander stopped sharing; scan location shown when available' : live?.state === 'expired' ? 'Location-sharing session expired; scan location shown when available' : current?.source === 'scan' ? 'QR scan location (not live)' : 'Live location unavailable';
  const statusTone = isLive ? styles.statusLive : isStale ? styles.statusStale : styles.statusMuted;

  async function directions() {
    if (!current) return;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${current.latitude},${current.longitude}`;
    try { await Linking.openURL(url); }
    catch { Alert.alert('Could not open directions', 'Copy the displayed coordinates into a navigation app.'); }
  }

  return <View style={styles.card}>
    <Text style={styles.title}>Location</Text>
    <Text style={[styles.status, statusTone]}>{status}</Text>
    <Text style={styles.disclaimer}>This pin shows the bystander’s device location when shared. It may differ from the resident’s exact location.</Text>
    {current ? <>
      {NativeMap ? <NativeMap ref={mapRef} style={styles.map} initialRegion={{ latitude: current.latitude, longitude: current.longitude, latitudeDelta: 0.004, longitudeDelta: 0.004 }}
        accessibilityLabel="Map of the latest location shared by the bystander">
        <NativeMarker coordinate={{ latitude: current.latitude, longitude: current.longitude }} title="Bystander location" description={address || 'Approximate device location'} />
      </NativeMap> : null}
      <Text style={styles.address}>{address || (addressUnavailable ? 'Street address unavailable' : 'Finding nearby address…')}</Text>
      {alert.location && alert.location !== 'Location unavailable' && <Text style={styles.meta}>Scan note: {alert.location}</Text>}
      {current.accuracyMeters != null && <Text style={styles.meta}>Accuracy: about {Math.round(current.accuracyMeters)} m</Text>}
      {timestamp && <Text style={styles.meta}>Last updated: {timestamp.toLocaleString()}</Text>}
      <Text style={styles.coordinates}>Coordinates: {coordinatesText(current.latitude, current.longitude)}</Text>
      <TouchableOpacity style={styles.button} accessibilityRole="button" onPress={directions}><Text style={styles.buttonText}>Get Directions</Text></TouchableOpacity>
    </> : <>
      <Text style={styles.meta}>No coordinates are available. The request can still be handled using the manually provided location description.</Text>
      {alert.location && alert.location !== 'Location unavailable' && <Text style={styles.address}>Landmark: {alert.location}</Text>}
    </>}
  </View>;
}

const styles = StyleSheet.create({
  card: { borderWidth: 0, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, padding: spacing.card, gap: 8 },
  title: { fontSize: typography.detail, color: colors.text, fontFamily: 'Poppins_600SemiBold' },
  status: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold' },
  statusLive: { color: colors.successInk },
  statusStale: { color: colors.warningInk },
  statusMuted: { color: colors.textSecondary },
  disclaimer: { fontSize: typography.caption, color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5) },
  map: { height: 220, borderRadius: 12, overflow: 'hidden' },
  address: { fontSize: typography.body, color: colors.text, fontFamily: 'Poppins_500Medium' },
  meta: { fontSize: typography.caption, color: colors.textSecondary },
  coordinates: { fontSize: typography.caption, color: colors.textSecondary },
  button: { minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: colors.primarySoft, borderWidth: 0, borderColor: colors.primary },
  buttonText: { color: colors.primary, fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold' },
});
