import { sortAlertsByPriority, matchesAlertFilter } from '../../utils/models';
import { colors, spacing } from '../../constants/theme';
import React, { useMemo } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import BrandHeader from "../../components/BrandHeader";
import { SafeAreaView } from 'react-native-safe-area-context';
import TabBar from "../../components/tabs/OfficialTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { CaseCard, EmptyState } from "../../components/CaseParts";
import { FilterChips } from "../../components/ListParts";
import { stageLabel } from '../../utils/labels';
import { caseNote } from '../../utils/caseNotes';

const FILTER_KEYS = [
  ['all', 'all'], ['active', 'filterOpenRequests'], ['unassigned', 'filterNeedResponder'],
  ['open', 'stageOpen'], ['pending', 'stagePending'], ['escalated', 'stageEscalated'], ['closed', 'stageClosed'],
];

// The one next step an official can take, in priority order (same as Home).
function nextAction(alert, navigation, t) {
  const details = () => navigation.navigate('AlertDetails', { alertId: alert.id });
  if (alert.status === 'closed') return { label: t('view'), variant: 'secondary', onPress: details };
  if (alert.status === 'escalated') return { label: t('review'), variant: 'primary', onPress: details };
  if (!alert.responderId) return { label: t('assignResponder'), variant: 'secondary', onPress: () => navigation.navigate('AssignResponder', { alertId: alert.id }) };
  if (alert.readyForReview) return { label: t('reviewAndClose'), variant: 'primary', onPress: details };
  return { label: t('open'), variant: 'secondary', onPress: details };
}

export default function AlertScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts } = useAppData();
  const requestedFilter = route.params?.filter || 'all';

  const filters = FILTER_KEYS.map(([key, label]) => ({ key, label: t(label), count: alerts.filter((alert) => matchesAlertFilter(alert, key)).length }));
  const visibleAlerts = useMemo(
    () => sortAlertsByPriority(alerts.filter((alert) => matchesAlertFilter(alert, requestedFilter))),
    [alerts, requestedFilter]
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assistanceRequests')} actions={[{ icon: 'clipboard-list', label: t('auditLog'), onPress: () => navigation.navigate('AuditLogScreen') }]} />
      <View style={styles.controls}>
        <FilterChips items={filters} value={requestedFilter} onChange={(key) => navigation.setParams({ filter: key })} />
      </View>
      <FlatList
        data={visibleAlerts}
        keyExtractor={(alert) => alert.id}
        contentContainerStyle={styles.list}
        renderItem={({ item: alert }) => {
          const action = nextAction(alert, navigation, t);
          return <CaseCard alert={alert} stageLabel={stageLabel(alert.status, t)} note={caseNote(alert, t)}
            onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })}
            actionLabel={action.label} actionVariant={action.variant} onAction={action.onPress} />;
        }}
        ListEmptyComponent={<EmptyState icon="bell-slash" title={t('noRequestsFound')} body={t('noRequestsFoundBody')} />}
      />
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  controls: { paddingHorizontal: spacing.screen - 4 },
  list: { paddingHorizontal: spacing.screen - 4, paddingBottom: 24 },
});
