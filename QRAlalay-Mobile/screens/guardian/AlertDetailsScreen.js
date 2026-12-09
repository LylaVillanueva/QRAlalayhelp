import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, typography, spacing, font } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import ScreenState from '../../components/ScreenState';
import ObservationActions from "../../components/ObservationActions";
import TabBar from "../../components/tabs/GuardianTabButtons";
import CaseLocationCard from "../../components/CaseLocationCard";
import { ActionButton, Card, Collapsible, Timeline, observationTone, stageTone } from "../../components/CaseParts";
import {
  AssistanceNoteSection,
  AttentionBanner,
  ObservationSummaryRow,
  PrimaryActionBar,
  RecipientSummary,
  TeamMemberRow,
  computeAge,
} from "../../components/ActiveEventParts";
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { buildCaseTimeline } from "../../utils/caseTimeline";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { useAppData } from "../../contexts/AppDataContext";
import useAlertDetails from "../../hooks/useAlertDetails";

export default function AlertDetails({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { account, residents = [], auditLogs = [] } = useAppData();
  const alertId = route.params?.alertId || route.params?.incidentId;
  const { alert, loading: alertLoading } = useAlertDetails(alertId);

  if (alertLoading || !alert) {
    return (
      <ScreenState
        loading={alertLoading}
        error={alertLoading ? null : t('requestNotFound')}
        onBack={() => navigation.goBack()}
      />
    );
  }

  const resident = residents.find((item) => item.id === alert.residentId) || null;
  const age = computeAge(resident?.birthDate);
  const statusLabel = stageLabel(alert.status, t);
  const isWithdrawn = alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled';
  const caseStatusTone = alert.status === 'closed' && isWithdrawn ? 'neutral' : stageTone(alert.status);
  const timeline = buildCaseTimeline(alert, auditLogs, t);
  const latestActivityTime = timeline.length ? timeline[timeline.length - 1].time : null;
  const recordedObservations = [
    alert.guardianStatus === 'Safe' || alert.guardianStatus === 'Not Safe' ? 1 : 0,
    alert.responderStatus === 'Safe' || alert.responderStatus === 'Not Safe' ? 1 : 0,
  ].reduce((sum, count) => sum + count, 0);
  const hasUrgentObservation = alert.hasDiscrepancy
    || alert.guardianStatus === 'Not Safe'
    || alert.responderStatus === 'Not Safe';
  const observationMeta = recordedObservations > 0
    ? t('recordedCount', { count: recordedObservations })
    : t('noneRecorded');

  const headline = alert.status === 'escalated'
    ? { tone: 'danger', icon: 'exclamation-triangle', title: t('stageEscalated'), body: alert.escalationReason || t('noteEscalated') }
    : alert.hasDiscrepancy
      ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeGuardianBody') }
      : (alert.guardianStatus === 'Not Safe' || alert.responderStatus === 'Not Safe') && alert.status !== 'closed'
        ? { tone: 'danger', icon: 'exclamation-circle', title: t('notSafeAttentionTitle'), body: t('notSafeGuardianBody') }
        : alert.status === 'closed'
          ? {
            tone: isWithdrawn ? 'neutral' : 'success',
            icon: isWithdrawn ? 'info-circle' : 'check-circle',
            title: isWithdrawn ? t('timelineWithdrawn') : t('timelineClosed'),
            body: isWithdrawn ? t('noteCancelled') : null,
          }
          : null;

  const responderAssignmentText = !alert.responderName
    ? t('barangayAssigning')
    : alert.assignment_status === 'pending_acceptance'
      ? t('assignmentPendingAcceptance')
      : t('assignedChip');
  const responderAssignmentTone = !alert.responderName
    ? 'neutral'
    : alert.assignment_status === 'pending_acceptance' ? 'pending' : 'info';

  const openObservation = (decision) => navigation.navigate('ConfirmationScreen', { status: decision, alertId: alert.id });
  const guardianQuestion = alert.residentName
    ? t('isNameSafe', { name: alert.residentName.split(' ')[0] })
    : t('reportSafety');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('requestDetails')} onBack={() => navigation.goBack()} />
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <RecipientSummary
          alert={alert}
          age={age}
          categoryLabel={residentTypeLabel(alert.residentType, t)}
          statusLabel={statusLabel}
          statusTone={caseStatusTone}
          onViewProfile={alert.residentId ? () => navigation.navigate('ProfileScreen', { residentId: alert.residentId }) : null}
          t={t}
        />

        {headline ? <AttentionBanner {...headline} /> : null}

        <CaseLocationCard alert={alert} allowRequesterLocations={account?.role === 'guardian'} />

        <AssistanceNoteSection note={alert.bystanderNote} reportCount={alert.reportCount} t={t} />

        <Card style={styles.teamCard}>
          <Text style={styles.cardHeading} accessibilityRole="header">{t('responseTeam')}</Text>
          <TeamMemberRow
            first
            icon={alert.responderName ? 'user-shield' : 'user-clock'}
            avatar={alert.responderName ? <Avatar uri={alert.responderPhotoUrl} name={alert.responderName} style={styles.smallPhoto} /> : null}
            roleLabel={t('roleResponder')}
            name={alert.responderName || t('noResponderAssigned')}
            statusText={responderAssignmentText}
            statusTone={responderAssignmentTone}
          />
          <TeamMemberRow
            icon="phone-alt"
            roleLabel={t('barangayHotline')}
            name={account?.barangayName || t('yourBarangay')}
            statusText={t('guardianContactSupportSub')}
            statusTone="info"
            actions={[
              {
                label: t('callBarangay'),
                icon: 'phone-alt',
                variant: 'secondary',
                onPress: () => navigation.navigate('EmergencyHelp'),
              },
            ]}
          />
        </Card>

        <Card style={styles.panel}>
          <Collapsible
            title={t('safetyObservations')}
            meta={observationMeta}
            defaultOpen={hasUrgentObservation}
            first
          >
            <ObservationSummaryRow
              first
              roleLabel={t('yourObservation')}
              statusLabel={alert.guardianStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.guardianStatus, t)}
              tone={observationTone(alert.guardianStatus)}
            />
            {alert.responderName ? (
              <ObservationSummaryRow
                roleLabel={t('roleResponder')}
                name={alert.responderName}
                statusLabel={alert.responderStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.responderStatus, t)}
                tone={observationTone(alert.responderStatus)}
              />
            ) : null}
            {alert.status !== 'closed' ? (
              <Text style={styles.helperNote}>{t('guardianAnswerNote')}</Text>
            ) : null}
          </Collapsible>

          {timeline.length ? (
            <Collapsible
              title={t('eventTimeline')}
              meta={latestActivityTime ? t('lastActivityAt', { time: latestActivityTime }) : timeline.length}
            >
              <Timeline items={timeline} />
            </Collapsible>
          ) : null}
        </Card>
      </ScrollView>

      {alert.status !== 'closed' ? (
        <PrimaryActionBar helperText={alert.guardianStatus === 'Waiting' ? guardianQuestion : null}>
          <ObservationActions reported={alert.guardianStatus}>
            <View style={styles.buttonRow}>
              {['Safe', 'Not Safe'].map((decision) => (
                <ActionButton
                  key={decision}
                  style={{ flex: 1 }}
                  disabled={alert.guardianStatus === decision}
                  variant={decision === 'Safe' ? 'success' : 'dangerSoft'}
                  label={alert.guardianStatus === decision
                    ? t('observationRecorded', { status: observationLabel(decision, t) })
                    : decision === 'Safe' ? t('reportSafe') : t('reportNotSafe')}
                  onPress={() => openObservation(decision)}
                />
              ))}
            </View>
          </ObservationActions>
        </PrimaryActionBar>
      ) : null}

      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24, gap: 12 },
  teamCard: { padding: 14, paddingBottom: 6 },
  cardHeading: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 4 },
  smallPhoto: { width: 38, height: 38 },
  panel: { paddingVertical: 4 },
  helperNote: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular, marginTop: 8 },
  buttonRow: { flexDirection: 'row', gap: 10 },
});
