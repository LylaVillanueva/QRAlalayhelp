import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import BrandHeader from '../../components/BrandHeader';
import { useAppData } from '../../contexts/AppDataContext';
import { api } from '../../services/api';
import { colors, font, radius, shadow, spacing, typography } from '../../constants/theme';
import { TONES } from '../../components/CaseParts';
import OfficialTabBar from '../../components/tabs/OfficialTabButtons';
import GuardianTabBar from '../../components/tabs/GuardianTabButtons';
import ResponderTabBar from '../../components/tabs/ResponderTabButtons';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';

// Event type → translation key. Unknown types fall back to a readable form
// of the type itself.
const TITLES = {
  assistance_request_created: 'notifRequestCreated',
  assistance_request_joined: 'notifRequestJoined',
  responder_assigned: 'notifResponderAssigned',
  responder_assignment_accepted: 'notifResponderAccepted',
  case_escalated: 'notifCaseEscalated',
  guardian_safety_observation: 'notifGuardianUpdate',
  responder_safety_observation: 'notifResponderUpdate',
  case_report_submitted: 'timelineReport',
  case_report_reviewed: 'notifReportReviewed',
  case_closed: 'timelineClosed',
  guardian_invitation_created: 'notifInvitationRequested',
  guardian_relationship_approved: 'notifRelationshipApproved',
  guardian_relationship_revoked: 'notifRelationshipRevoked',
};

// Full wording for account notices, shown when the notice is opened. The
// list shows the short form so each row stays one line of what happened.
const ACCOUNT_DETAILS = {
  guardian_invitation_created: { short: 'notifInvitationShort', full: 'notifInvitationFull' },
  guardian_relationship_approved: { short: 'notifRelationshipShort', full: 'notifRelationshipFull' },
  guardian_relationship_revoked: { short: 'notifRelationshipRevokedShort', full: 'notifRelationshipRevokedFull' },
};

const ICONS = {
  case_escalated: ['exclamation-triangle', 'danger'], case_closed: ['check-circle', 'success'], case_report_reviewed: ['clipboard-check', 'success'],
  case_report_submitted: ['file-alt', 'info'], guardian_safety_observation: ['user-friends', 'info'], responder_safety_observation: ['user-shield', 'info'],
  guardian_invitation_created: ['envelope', 'pending'], guardian_relationship_approved: ['user-check', 'success'],
  guardian_relationship_revoked: ['user-minus', 'pending'],
};

// Group keys double as translation keys.
function dayGroup(value) {
  const time = Date.parse(value || '');
  if (Number.isNaN(time)) return 'earlier';
  const start = new Date(); start.setHours(0, 0, 0, 0);
  if (time >= start.getTime()) return 'today';
  if (time >= start.getTime() - 86400000) return 'yesterday';
  return 'earlier';
}

function shortTime(value, group) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return group === 'earlier'
    ? date.toLocaleDateString([], { month: 'short', day: 'numeric' })
    : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function notificationTitle(type, t) {
  if (TITLES[type]) return t(TITLES[type]);
  return String(type || 'QRAlalay update').replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export default function NotificationInboxScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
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
      .catch(() => { if (active) setLoadError(t('notifRefreshFailed')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, refreshNotifications, t]));

  const openNotification = useCallback(async (item) => {
    if (openingId) return;
    setOpeningId(item.id);
    try {
      await markNotificationRead(item.id);
      if (!item.caseId) {
        const details = ACCOUNT_DETAILS[item.eventType];
        if (details) AppAlert.alert(notificationTitle(item.eventType, t), t(details.full));
        return;
      }
      // This read rechecks current role and case access before navigation.
      const currentCase = await api.getIncident(item.caseId);
      if (!currentCase) {
        AppAlert.error(t('updateUnavailable'), t('caseNoLongerAvailable'));
        return;
      }
      await refresh();
      navigation.navigate('AlertDetails', { alertId: item.caseId });
    } catch {
      AppAlert.error(t('updateUnavailable'), t('notificationCouldNotOpen'));
    } finally {
      setOpeningId(null);
    }
  }, [openingId, markNotificationRead, refresh, navigation, t]);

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
      AppAlert.error(t('updateUnavailable'), t('notificationNoLongerAvailable'));
    }
  }, [route.params?.eventId, handledEventId, loading, notifications, navigation, openNotification, t]);

  const TabBar = account?.role === 'guardian' ? GuardianTabBar
    : account?.role === 'barangay_responder' ? ResponderTabBar : OfficialTabBar;
  const ordered = [...notifications].sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('notifications')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        {loadError ? <Text style={styles.error}>{loadError}</Text> : null}
        {loading && ordered.length === 0 ? <Text style={styles.helper}>{t('loadingNotifications')}</Text> : null}
        {!loading && ordered.length === 0 ? <View style={styles.empty}>
          <FontAwesome5 name="bell" size={24} color={colors.primary} />
          <Text style={styles.emptyTitle}>{t('noNotificationsYet')}</Text>
          <Text style={styles.helper}>{t('noNotificationsBody')}</Text>
        </View> : null}
        {GROUPS.map((group) => {
          const items = ordered.filter((item) => dayGroup(item.createdAt) === group);
          if (!items.length) return null;
          return <View key={group}>
            <Text style={styles.group} accessibilityRole="header">{t(group)}</Text>
            <View style={styles.card}>
              {items.map((item, index) => {
                const busy = openingId === item.id;
                const unread = !item.readAt;
                const [icon, tone] = ICONS[item.eventType] || [item.caseId ? 'hands-helping' : 'user-check', 'info'];
                const toneStyle = TONES[tone];
                const shortKey = ACCOUNT_DETAILS[item.eventType]?.short;
                const subtitle = busy ? t('opening') : shortKey ? t(shortKey) : item.caseId ? t('tapToOpenCase') : '';
                const title = notificationTitle(item.eventType, t);
                const time = shortTime(item.createdAt, group);
                return <TouchableOpacity key={item.id} disabled={!!openingId} onPress={() => openNotification(item)}
                  style={[styles.row, index > 0 && styles.rowDivider]} accessibilityRole="button"
                  accessibilityLabel={[title, subtitle, time, unread ? t('unread') : ''].filter(Boolean).join(', ')}>
                  <View style={[styles.icon, { backgroundColor: toneStyle.bg }]}><FontAwesome5 name={icon} size={16} color={toneStyle.ink} solid /></View>
                  <View style={styles.rowBody}>
                    <Text style={[styles.title, unread && styles.titleUnread]}>{title}</Text>
                    {subtitle ? <Text style={styles.helper}>{subtitle}</Text> : null}
                  </View>
                  <View style={styles.trailing}>
                    <Text style={styles.timestamp}>{time}</Text>
                    {unread ? <View style={styles.unreadDot} /> : null}
                  </View>
                </TouchableOpacity>;
              })}
            </View>
          </View>;
        })}
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

const GROUPS = ['today', 'yesterday', 'earlier'];

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24 },
  empty: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.card, gap: 8 },
  emptyTitle: { color: colors.text, fontSize: typography.detail, fontFamily: font.semibold, marginTop: 6 },
  helper: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 20 },
  error: { color: colors.alertInk, backgroundColor: colors.alertSoft, borderRadius: radius.md, padding: 12, marginBottom: 10, fontSize: typography.caption + 1 },
  group: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: font.semibold, marginTop: 12, marginBottom: 6, marginLeft: 4 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14, ...shadow.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingVertical: 10 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  rowBody: { flex: 1 },
  title: { color: colors.text, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium },
  titleUnread: { fontFamily: font.semibold },
  trailing: { alignItems: 'flex-end', gap: 6 },
  timestamp: { color: colors.textSecondary, fontSize: typography.caption },
  unreadDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand },
});
