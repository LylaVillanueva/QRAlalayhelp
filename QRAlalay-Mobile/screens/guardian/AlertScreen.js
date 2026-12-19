import { sortAlertsByPriority, matchesAlertFilter } from '../../utils/models';
import { colors, spacing } from '../../constants/theme';
import React, { useMemo } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import BrandHeader from "../../components/BrandHeader";
import { SafeAreaView } from 'react-native-safe-area-context';
import TabBar from '../../components/tabs/GuardianTabButtons';
import { useAppData } from '../../contexts/AppDataContext';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { CaseCard, EmptyState } from "../../components/CaseParts";
import { FilterChips } from "../../components/ListParts";
import { stageLabel } from '../../utils/labels';
import { caseNote } from '../../utils/caseNotes';

const FILTER_KEYS = [['all', 'all'], ['active', 'filterOpenRequests'], ['closed', 'stageClosed']];

export default function AlertScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, users, account } = useAppData();
  const activeFilter = route.params?.filter || 'all';

  const guardianAccount = useMemo(() => users.find((user) => user.id === account.id), [users, account.id]);
  const wardIds = guardianAccount?.wardIds || [];
  const myAlerts = useMemo(() => alerts.filter((alert) => wardIds.includes(alert.residentId)), [alerts, wardIds]);
  const visibleAlerts = useMemo(
    () => sortAlertsByPriority(myAlerts.filter((alert) => matchesAlertFilter(alert, activeFilter))),
    [myAlerts, activeFilter]
  );
  const filters = FILTER_KEYS.map(([key, label]) => ({ key, label: t(label), count: myAlerts.filter((alert) => matchesAlertFilter(alert, key)).length }));

  // The guardian's own step: report whether the resident is safe. The
  // details screen asks for confirmation before anything is recorded.
  const action = (alert) => {
    const details = () => navigation.navigate('AlertDetails', { alertId: alert.id });
    if (alert.status !== 'closed' && alert.guardianStatus === 'Waiting') return { label: t('reportSafety'), variant: 'primary', onPress: details };
    return { label: t('open'), variant: 'secondary', onPress: details };
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assistance')} />
      <View style={styles.controls}>
        <FilterChips items={filters} value={activeFilter} onChange={(key) => navigation.setParams({ filter: key })} />
      </View>
      <FlatList
        data={visibleAlerts}
        keyExtractor={(alert) => alert.id}
        contentContainerStyle={styles.list}
        renderItem={({ item: alert }) => {
          const next = action(alert);
          return <CaseCard alert={alert} stageLabel={stageLabel(alert.status, t)} note={caseNote(alert, t)}
            onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })}
            actionLabel={next.label} actionVariant={next.variant} onAction={next.onPress} />;
        }}
        // Neutral on purpose: no request does not mean the resident is safe.
        ListEmptyComponent={<EmptyState icon="bell" title={t('noRequestsFound')} body={t('guardianNoRequestsBody')} />}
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
