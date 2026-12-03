import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import BrandHeader from '../../components/BrandHeader';
import { useAppData } from '../../contexts/AppDataContext';
import { api } from '../../services/api';
import { colors, font, radius, spacing, typography } from '../../constants/theme';
import OfficialTabBar from '../../components/tabs/TabButtons';
import GuardianTabBar from '../../components/tabs/GuardianTabButtons';
import ResponderTabBar from '../../components/tabs/ResponderTabButtons';

const TITLES = {
  assistance_request_created: 'New assistance request',
  assistance_request_joined: 'A bystander joined an active request',
  responder_assigned: 'Responder assigned',
  responder_assignment_accepted: 'Responder accepted an assignment',
  case_escalated: 'Assistance case escalated',
  guardian_safety_observation: 'Guardian safety update',
  responder_safety_observation: 'Responder safety update',
  case_report_submitted: 'Assistance report submitted',
  case_report_reviewed: 'Assistance report reviewed',
  case_closed: 'Assistance case closed',
  guardian_invitation_created: 'Guardian invitation requested',
  guardian_relationship_approved: 'Guardian relationship approved',
};

function notificationTitle(type) {
  if (TITLES[type]) return TITLES[type];
  return String(type || 'QRAlalay update').replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function NotificationInboxScreen({ route, navigation }) {
  const { notifications, account, refresh, refreshNotifications, markNotificationRead } = useAppData();
  const [loading, setLoading] = useState(false);
  const [openingId, setOpeningId] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [handledEventId, setHandledEventId] = useState(null);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    Promise.all([refresh(), refreshNotifications()])
      .catch(() => { if (active) setLoadError('Notifications could not be refreshed. Pull this screen open again to retry.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, refreshNotifications]));

  const openNotification = useCallback(async (item) => {
    if (openingId) return;
    setOpeningId(item.id);
    try {
      await markNotificationRead(item.id);
      if (!item.caseId) return;
      // This read rechecks current role and case access before navigation.
      const currentCase = await api.getIncident(item.caseId);
      if (!currentCase) {
        Alert.alert('Update unavailable', 'This case is no longer available to your account.');
        return;
      }
      await refresh();
      navigation.navigate('AlertDetails', { alertId: item.caseId });
    } catch {
      Alert.alert('Update unavailable', 'The notification could not be opened. Refresh your account and try again.');
    } finally {
      setOpeningId(null);
    }
  }, [openingId, markNotificationRead, refresh, navigation]);

  useEffect(() => {
    const eventId = route.params?.eventId;
    if (!eventId || handledEventId === eventId || loading) return;
    const item = notifications.find((entry) => entry.eventId === eventId);
    if (item) {
      setHandledEventId(eventId);
      navigation.setParams({ eventId: undefined });
      openNotification(item);
    } else if (notifications.length > 0) {
      setHandledEventId(eventId);
      navigation.setParams({ eventId: undefined });
      Alert.alert('Update unavailable', 'This notification is no longer available in your account inbox.');
    }
  }, [route.params?.eventId, handledEventId, loading, notifications, navigation, openNotification]);

  const TabBar = account?.role === 'guardian' ? GuardianTabBar
    : account?.role === 'barangay_responder' ? ResponderTabBar : OfficialTabBar;
  const ordered = [...notifications].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title="Notifications" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
        {loading && ordered.length === 0 ? <Text style={styles.helper}>Loading your notifications…</Text> : null}
        {!loading && ordered.length === 0 ? <View style={styles.empty}>
          <FontAwesome5 name="bell" size={24} color={colors.primary} />
          <Text style={styles.emptyTitle}>No notifications yet</Text>
          <Text style={styles.helper}>Updates for cases and account relationships you can access will appear here.</Text>
        </View> : null}
        {ordered.map((item) => {
          const accountUpdate = !item.caseId && item.eventType === 'guardian_invitation_created';
          const subtitle = accountUpdate
            ? 'An official recorded an invitation request. This notice does not confirm email delivery. Email confirmation and account activation are still required.'
            : !item.caseId && item.eventType === 'guardian_relationship_approved'
              ? 'An authorized official approved this guardian relationship. Resident access remains subject to current account eligibility.'
            : item.caseId ? 'Open the latest case details. Access is checked again by the server.' : null;
          const busy = openingId === item.id;
          return <TouchableOpacity key={item.id} disabled={!!openingId} onPress={() => openNotification(item)}
            style={[styles.card, !item.readAt && styles.unread]} accessibilityRole="button"
            accessibilityLabel={`${notificationTitle(item.eventType)}${item.readAt ? '' : ', unread'}`}>
            <View style={styles.icon}><FontAwesome5 name={item.caseId ? 'hands-helping' : 'user-check'} size={18} color={colors.primary} /></View>
            <View style={styles.cardBody}>
              <View style={styles.titleRow}>
                <Text style={styles.title}>{notificationTitle(item.eventType)}</Text>
                {!item.readAt ? <Text style={styles.unreadLabel}>New</Text> : null}
              </View>
              <Text style={styles.timestamp}>{item.createdAt ? new Date(item.createdAt).toLocaleString() : 'Time unavailable'}</Text>
              {subtitle ? <Text style={styles.helper}>{subtitle}</Text> : null}
              {item.caseId ? <Text style={styles.open}>{busy ? 'Opening…' : 'View current case details ›'}</Text> : null}
            </View>
          </TouchableOpacity>;
        })}
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing.screen, paddingBottom: 24 },
  empty: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.card, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: typography.body, fontFamily: font.semibold, marginTop: 6 },
  helper: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: Math.ceil(typography.caption * 1.5), marginTop: 4 },
  error: { color: colors.alertInk, backgroundColor: colors.alertSoft, borderRadius: radius.md, padding: 12, marginBottom: 10 },
  card: { flexDirection: 'row', alignItems: 'flex-start', backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.card, marginBottom: 10 },
  unread: { backgroundColor: colors.primarySoft },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  cardBody: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  title: { flex: 1, color: colors.text, fontSize: typography.detail, fontFamily: font.semibold },
  unreadLabel: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold },
  timestamp: { color: colors.textSecondary, fontSize: typography.caption, marginTop: 4 },
  open: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold, marginTop: 8 },
});
