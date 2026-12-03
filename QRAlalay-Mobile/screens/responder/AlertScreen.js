import { sortAlertsByPriority } from '../../utils/models';
import { colors, spacing } from '../../constants/theme';
import React, { useMemo } from 'react';
import { StyleSheet, FlatList } from 'react-native';
import BrandHeader from "../../components/BrandHeader";
import { SafeAreaView } from 'react-native-safe-area-context';
import TabBar from "../../components/tabs/ResponderTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { CaseCard, EmptyState } from "../../components/CaseParts";
import { observationLabel, stageLabel } from '../../utils/labels';

export default function AlertScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, account } = useAppData();

  // Open assignments only; closed cases are in History.
  const myAlerts = useMemo(
    () => sortAlertsByPriority(alerts.filter((alert) => alert.responderId === account.id && alert.status !== 'closed')),
    [alerts, account.id]
  );

  // The responder's own next step. Accepting, declining and recording an
  // observation all happen on the details screen, which confirms first.
  const step = (alert) => {
    if (alert.assignment_status === 'pending_acceptance') return { note: t('noteYourAcceptance'), label: t('acceptOrDecline'), variant: 'primary' };
    if (alert.responderStatus === 'Waiting') return { note: t('noteYourObservation'), label: t('recordObservation'), variant: 'primary' };
    return { note: t('youReported', { status: observationLabel(alert.responderStatus, t) }), label: t('open'), variant: 'secondary' };
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assignments')} />
      <FlatList
        data={myAlerts}
        keyExtractor={(alert) => alert.id}
        contentContainerStyle={styles.list}
        renderItem={({ item: alert }) => {
          const next = step(alert);
          const details = () => navigation.navigate('AlertDetails', { alertId: alert.id });
          return <CaseCard alert={alert} stageLabel={stageLabel(alert.status, t)}
            note={alert.status === 'escalated' ? alert.escalationReason || t('noteEscalated') : next.note}
            onPress={details} actionLabel={next.label} actionVariant={next.variant} onAction={details} />;
        }}
        ListEmptyComponent={<EmptyState icon="clipboard-check" title={t('noOpenAssignments')} body={t('noOpenAssignmentsBody')} />}
      />
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  list: { paddingHorizontal: spacing.screen - 4, paddingTop: 8, paddingBottom: 24 },
});
