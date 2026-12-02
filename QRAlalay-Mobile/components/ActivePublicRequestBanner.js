import React, { useCallback, useState } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { colors, typography } from '../constants/theme';
import { activePublicRequests } from '../services/activePublicRequests';
import { api } from '../services/api';

export default function ActivePublicRequestBanner({ navigation, ownerId }) {
  const [requests, setRequests] = useState([]);
  const [stoppingId, setStoppingId] = useState(null);
  const refresh = useCallback(() => {
    let active = true;
    (async () => {
      const items = await activePublicRequests.list(ownerId);
      const current = await Promise.all(items.map(async (item) => {
        try {
          const status = await api.getPublicAssistanceStatus(item.requestToken);
          if (status?.cancelled || status?.status === 'closed') {
            await activePublicRequests.remove(item.id, ownerId);
            await api.forgetPublicRequest?.(item.requestToken);
            return null;
          }
          const location = item.locationShareToken ? await api.checkLocationShare(item.locationShareToken).catch(() => null) : null;
          let locationState = item.locationState;
          if (location?.sharing === false && !['off', 'stopped'].includes(locationState)) locationState = 'stopped';
          else if (location?.sharing === true && (!Number.isFinite(Date.parse(item.lastLocationAt)) || Date.now() - Date.parse(item.lastLocationAt) > 60000)) locationState = 'stale';
          else if (location?.sharing === true && locationState !== 'paused') locationState = 'active';
          const updated = locationState === item.locationState ? item : await activePublicRequests.update(item.id, ownerId, { locationState });
          return updated || item;
        } catch { return item; }
      }));
      if (active) setRequests(current.filter(Boolean));
    })();
    return () => { active = false; };
  }, [ownerId]);
  useFocusEffect(useCallback(() => refresh(), [refresh]));

  async function stopSharing(request) {
    if (!request.locationShareToken || stoppingId) return;
    setStoppingId(request.id);
    try {
      const response = await api.stopLocationShare(request.locationShareToken);
      if (!response?.ok) throw new Error('The server did not confirm that sharing stopped.');
      await activePublicRequests.update(request.id, ownerId, { locationState: 'stopped' });
      setRequests(await activePublicRequests.list(ownerId));
      Alert.alert('Location sharing stopped', request.historyPolicyVersion
        ? `QRAlalay will no longer receive GPS updates from this device for this request. The last shared location may remain part of the assistance record for authorized assistance, documentation and auditing for up to ${request.historyRetentionDays} days under the separately consented policy.`
        : request.locationRetentionConsented
          ? 'QRAlalay will no longer receive GPS updates from this device for this request. The last shared location may remain available to authorized assistance personnel only until the original 30-minute session expires. Longer historical retention is not active.'
        : 'QRAlalay will no longer receive GPS updates from this device for this request.');
    } catch {
      Alert.alert('Could not stop sharing', 'QRAlalay could not confirm that sharing stopped. Reopen the request when your connection is available. The session expires automatically.');
    } finally { setStoppingId(null); }
  }

  if (!requests.length) return null;
  return <View style={styles.wrap}>
    <Text style={styles.heading}>Your active assistance request{requests.length > 1 ? 's' : ''}</Text>
    {requests.map((request) => <View key={request.id} style={styles.card}>
      <View style={styles.titleRow}>
        <FontAwesome5 name="hands-helping" size={18} color={colors.primary} />
        <Text style={styles.title}>{request.publicName || 'Resident assistance request'}</Text>
      </View>
      <Text style={styles.status}>
        {request.locationState === 'active' ? 'Location sharing active' : request.locationState === 'paused' ? 'Location updates paused' : request.locationState === 'stale' ? 'Location update needs attention' : request.locationState === 'stopped' ? 'Location sharing stopped' : request.locationState === 'unavailable' ? 'Location unavailable; request remains active' : 'Assistance request active'}
      </Text>
      {request.lastLocationAt ? <Text style={styles.small}>Last successful update: {new Date(request.lastLocationAt).toLocaleString()}</Text> : null}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.returnButton} accessibilityRole="button" onPress={() => navigation.push('BystanderLanding', { requestId: request.id })}>
          <Text style={styles.returnText}>Return to Request</Text>
        </TouchableOpacity>
        {request.locationShareToken && !['off', 'stopped'].includes(request.locationState) ? <TouchableOpacity
          style={styles.stopButton} accessibilityRole="button" disabled={stoppingId === request.id} onPress={() => stopSharing(request)}>
          <Text style={styles.stopText}>{stoppingId === request.id ? 'Stopping…' : 'Stop Sharing Live Location'}</Text>
        </TouchableOpacity> : null}
      </View>
    </View>)}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10 },
  heading: { fontSize: typography.section, fontFamily: 'Poppins_700Bold', color: colors.textPrimary, marginBottom: 8 },
  card: { borderRadius: 14, padding: 14, backgroundColor: colors.primarySoft, marginBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  title: { flex: 1, fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', color: colors.textPrimary },
  status: { marginTop: 8, fontSize: typography.detail, fontFamily: 'Poppins_500Medium', color: colors.primary },
  small: { marginTop: 5, fontSize: typography.caption, color: colors.textSecondary },
  actions: { marginTop: 10, gap: 8 },
  returnButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  returnText: { color: colors.onPrimary, fontSize: typography.detail, fontFamily: 'Poppins_600SemiBold' },
  stopButton: { minHeight: 44, paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.surface, justifyContent: 'center', alignItems: 'center' },
  stopText: { color: colors.primary, fontSize: typography.detail, fontFamily: 'Poppins_600SemiBold' },
});
