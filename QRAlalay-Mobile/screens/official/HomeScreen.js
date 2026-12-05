import { colors, spacing } from '../../constants/theme';
import { sortAlertsByPriority } from '../../utils/models';
import { stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import React, { useMemo } from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import BrandHeader from "../../components/BrandHeader";
import { Greeting } from "../../components/DashboardParts";
import { Card, CaseCard, EmptyState, ListRow, SectionHeader, StatStrip } from "../../components/CaseParts";
import { SafeAreaView } from 'react-native-safe-area-context';
import TabBar from "../../components/tabs/OfficialTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { typeStyles } from "../../constants/auditTypes";
import ActivePublicRequestBanner from '../../components/ActivePublicRequestBanner';

// The one next step an official can take on a request, in priority order.
// Only routes to screens that already enforce their own rules.
function nextAction(alert, navigation, t) {
  const details = () => navigation.navigate('AlertDetails', { alertId: alert.id });
  if (alert.status === 'escalated') return { label: t('review'), variant: 'primary', onPress: details };
  if (!alert.responderId) return { label: t('assignResponder'), variant: 'secondary', onPress: () => navigation.navigate('AssignResponder', { alertId: alert.id }) };
  if (alert.readyForReview) return { label: t('reviewAndClose'), variant: 'primary', onPress: details };
  return { label: t('open'), variant: 'secondary', onPress: details };
}

const ACTIVITY_TONE = { escalations: 'danger', closure: 'success', assignments: 'info', assistance: 'danger' };

export default function HomeScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, residents, auditLogs, account, notifications = [] } = useAppData();

  const counts = useMemo(() => ({
    active: alerts.filter((a) => a.status !== 'closed').length,
    unassigned: alerts.filter((a) => a.status !== 'closed' && !a.responderId).length,
    residents: residents.length,
  }), [alerts, residents]);

  const attentionAlerts = sortAlertsByPriority(alerts.filter((a) => a.status !== 'closed')).slice(0, 3);
  const recentActivity = auditLogs.filter((log) => ['assistance', 'assignments', 'escalations', 'closure'].includes(log.category)).slice(0, 2);

  const openAlerts = () => navigation.navigate('AlertScreen', { filter: 'active' });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader actions={[
        { icon: 'clipboard-list', label: t('auditLog'), onPress: () => navigation.navigate('AuditLogScreen') },
        { icon: 'inbox', label: t('notifications'), onPress: () => navigation.navigate('NotificationInbox'), badge: notifications.filter((item) => !item.readAt).length },
      ]} />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <ActivePublicRequestBanner navigation={navigation} ownerId={account.id} />
        <Greeting name={account.fullName} role={t('roleOfficial')} />
        <StatStrip items={[
          { label: t('tileOpen'), icon: 'bell', count: counts.active, tone: 'danger', onPress: openAlerts },
          { label: t('tileNeedResponder'), icon: 'user-plus', count: counts.unassigned, tone: 'pending', onPress: () => navigation.navigate('AlertScreen', { filter: 'unassigned' }) },
          { label: t('careRecipients'), icon: 'heart', count: counts.residents, tone: 'info', onPress: () => navigation.navigate('ResidentScreen') },
        ]} />

        <SectionHeader title={t('needsAttention')} count={counts.active} actionLabel={t('seeAll')} onAction={openAlerts} />
        {attentionAlerts.length === 0 ? (
          <EmptyState icon="hands-helping" title={t('noOpenRequests')} body={t('noOpenRequestsOfficialBody')} />
        ) : attentionAlerts.map((alert) => {
          const action = nextAction(alert, navigation, t);
          return <CaseCard key={alert.id} alert={alert} stageLabel={stageLabel(alert.status, t)}
            onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })}
            actionLabel={action.label} actionVariant={action.variant} onAction={action.onPress} />;
        })}

        <SectionHeader title={t('recentActivity')} actionLabel={t('auditLog')} onAction={() => navigation.navigate('AuditLogScreen')} />
        {recentActivity.length === 0 ? (
          <EmptyState icon="clipboard-list" title={t('noRecentActivity')} />
        ) : (
          <Card style={styles.listCard}>
            {recentActivity.map((item, index) => (
              <ListRow key={item.id || index} first={index === 0}
                icon={(typeStyles[item.category] || typeStyles.system).icon}
                iconTone={ACTIVITY_TONE[item.category] || 'info'}
                title={item.titleKey ? t(item.titleKey) : item.title} subtitle={item.subject} trailing={item.time} />
            ))}
          </Card>
        )}
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24 },
  listCard: { paddingVertical: 4 },
});
