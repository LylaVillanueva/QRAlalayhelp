import { colors, spacing } from '../../constants/theme';
import React, { useMemo } from 'react';
import { StyleSheet, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/ResponderTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { CaseCard, EmptyState } from "../../components/CaseParts";
import { stageLabel } from '../../utils/labels';

export default function IncidentScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, account } = useAppData();
  const incidents = useMemo(() => alerts.filter((alert) => alert.responderId === account.id && alert.status === 'closed'), [alerts, account.id]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('history')} subtitle={t('historySubtitle')} />
      <FlatList
        data={incidents}
        keyExtractor={(incident) => incident.id}
        contentContainerStyle={styles.list}
        renderItem={({ item: incident }) => (
          <CaseCard alert={incident} stageLabel={stageLabel(incident.status, t)}
            note={incident.incidentReport ? t('reportSubmitted') : t('noReportSubmitted')}
            onPress={() => navigation.navigate('AlertDetails', { alertId: incident.id })} />
        )}
        ListEmptyComponent={<EmptyState icon="history" title={t('noHistoryYet')} body={t('noHistoryYetBody')} />}
      />
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { paddingHorizontal: spacing.screen - 4, paddingTop: 8, paddingBottom: 24 },
});
