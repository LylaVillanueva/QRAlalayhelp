import React, { useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import { colors, typography, spacing, font } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import ScreenState from '../../components/ScreenState';
import TabBar from "../../components/tabs/OfficialTabButtons";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import CaseLocationCard from "../../components/CaseLocationCard";
import { Card, Collapsible, Timeline, observationTone, stageTone } from "../../components/CaseParts";
import {
  AssistanceNoteSection,
  AttentionBanner,
  ObservationSummaryRow,
  PrimaryActionBar,
  RecipientSummary,
  TeamMemberRow,
  computeAge,
  confirmAndCallPhone,
} from "../../components/ActiveEventParts";
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { buildCaseTimeline } from "../../utils/caseTimeline";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { useAppData } from "../../contexts/AppDataContext";
import useAlertDetails from "../../hooks/useAlertDetails";
import { AppAlert } from '../../services/dialog';

export default function AlertDetails({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { account, residents = [], auditLogs = [], closeIncident, markGuardianUnreachable } = useAppData();
  const [closing, setClosing] = useState(false);
  const [showCloseReason, setShowCloseReason] = useState(false);
  const [showUnreachableModal, setShowUnreachableModal] = useState(false);
  const [markingUnreachable, setMarkingUnreachable] = useState(false);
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
  const guardianContact = resident?.guardianContact || '';
  const guardianDisplayName = alert.guardianName || resident?.guardianName || t('registeredGuardian');
  const guardianPending = alert.status !== 'closed' && !alert.officialReviewRequired && alert.guardianStatus === 'Waiting';

  const submitGuardianUnreachable = async (reason) => {
    setMarkingUnreachable(true);
    try {
      await markGuardianUnreachable(alert.id, reason);
      setShowUnreachableModal(false);
    } catch (error) {
      AppAlert.error(t('couldNotMarkUnreachable'), error.message);
    } finally {
      setMarkingUnreachable(false);
    }
  };

  const submitClosure = async (reason) => {
    setClosing(true);
    try {
      await closeIncident(alert.id, reason);
      setShowCloseReason(false);
    } catch (error) {
      AppAlert.error(t('couldNotCloseCase'), error.message);
    } finally {
      setClosing(false);
    }
  };

  const statusLabel = stageLabel(alert.status, t);
  const caseStatusTone = alert.status === 'closed' && alert.outcome === 'cancelled' ? 'neutral' : stageTone(alert.status);
  const hasResponderReport = !!alert.report_submitted_at && !!alert.final_action_summary?.trim()
    && alert.report_submitted_by === alert.assigned_responder_id;
  const closureChecks = [
    { label: t('checkResponderAccepted'), complete: alert.assignment_status === 'accepted' },
    { label: t('checkResponderSafe'), complete: alert.responderStatus === 'Safe' },
    { label: t('checkResponderReport'), complete: hasResponderReport },
    {
      label: alert.guardian_required === false ? t('checkNoGuardianNeeded')
        : alert.guardianUnreachableAt ? t('checkGuardianUnreachable') : t('checkGuardianSafe'),
      complete: alert.guardian_required === false || !!alert.guardianUnreachableAt || alert.guardianStatus === 'Safe',
    },
    { label: t('checkNoNotSafe'), complete: alert.guardianStatus !== 'Not Safe' && alert.responderStatus !== 'Not Safe' },
  ];

  const checksDone = closureChecks.filter((item) => item.complete).length;
  const timeline = buildCaseTimeline(alert, auditLogs, t);
  const latestActivityTime = timeline.length ? timeline[timeline.length - 1].time : null;
  const recordedObservations = [
    alert.responderStatus === 'Safe' || alert.responderStatus === 'Not Safe' ? 1 : 0,
    alert.guardian_required !== false && (alert.guardianStatus === 'Safe' || alert.guardianStatus === 'Not Safe') ? 1 : 0,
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
      ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeOfficialBody') }
      : (alert.guardianStatus === 'Not Safe' || alert.responderStatus === 'Not Safe') && alert.status !== 'closed'
        ? { tone: 'danger', icon: 'exclamation-circle', title: t('notSafeAttentionTitle'), body: t('notSafeOfficialBody') }
        : alert.status === 'closed'
          ? {
            tone: alert.outcome === 'cancelled' ? 'neutral' : 'success',
            icon: alert.outcome === 'cancelled' ? 'info-circle' : 'check-circle',
            title: alert.outcome === 'cancelled' ? t('timelineWithdrawn') : t('timelineClosed'),
            body: alert.outcome === 'cancelled' ? t('withdrawnOfficialBody') : null,
          }
          : null;

  const responderAssignmentText = !alert.responderName
    ? t('waitingForOfficial')
    : alert.assignment_status === 'pending_acceptance'
      ? t('assignmentPendingAcceptance')
      : t('assignmentAccepted');
  const responderAssignmentTone = !alert.responderName
    ? 'neutral'
    : alert.assignment_status === 'pending_acceptance' ? 'pending' : 'success';

  const guardianParticipationText = alert.guardianUnreachableReason
    ? `${alert.guardianUnreachableBySystem ? t('unreachableAuto') : t('unreachable')}: ${alert.guardianUnreachableReason}`
    : alert.guardianStatus === 'Waiting'
      ? t('awaitingSafetyObservation')
      : t('observationRecorded', { status: observationLabel(alert.guardianStatus, t) });
  const guardianParticipationTone = alert.guardianUnreachableReason
    ? 'pending'
    : observationTone(alert.guardianStatus);

  const primaryAction = alert.status === 'closed'
    ? null
    : !alert.responderName
      ? {
        label: t('assignResponder'),
        icon: 'user-plus',
        onPress: () => navigation.navigate('AssignResponder', { alertId: alert.id }),
      }
      : {
        label: closing ? t('closing') : t('reviewAndClose'),
        icon: 'check-circle',
        disabled: !alert.readyForReview || closing,
        onPress: () => setShowCloseReason(true),
      };
  const primaryHelper = alert.status === 'closed'
    ? null
    : !alert.responderName
      ? t('noResponderYet')
      : t('checksDone', { done: checksDone, total: closureChecks.length });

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

        <CaseLocationCard alert={alert} allowRequesterLocations={account?.role === 'barangay_official'} />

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
            note={alert.responderUnreachableReason ? t('couldNotReachLocation', { reason: alert.responderUnreachableReason }) : null}
            actions={[
              alert.status !== 'closed' && alert.responderName ? {
                label: t('reassignResponder'),
                variant: 'secondary',
                onPress: () => navigation.navigate('AssignResponder', { alertId: alert.id }),
              } : null,
            ]}
          />

          {alert.guardian_required === false ? (
            <TeamMemberRow
              icon="user-friends"
              roleLabel={t('guardian')}
              name={t('noRegisteredGuardian')}
              statusText={t('checkNoGuardianNeeded')}
              statusTone="neutral"
            />
          ) : (
            <TeamMemberRow
              icon="user-friends"
              roleLabel={t('guardian')}
              name={guardianDisplayName}
              statusText={guardianParticipationText}
              statusTone={guardianParticipationTone}
              actions={[
                guardianContact ? {
                  label: t('callGuardian'),
                  icon: 'phone-alt',
                  variant: 'secondary',
                  onPress: () => confirmAndCallPhone({ phone: guardianContact, label: guardianDisplayName, t }),
                } : null,
                guardianPending ? {
                  label: t('markGuardianUnreachable'),
                  variant: 'dangerSoft',
                  onPress: () => setShowUnreachableModal(true),
                } : null,
              ]}
            />
          )}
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
              roleLabel={t('roleResponder')}
              name={alert.responderName || t('noResponderAssigned')}
              statusLabel={alert.responderStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.responderStatus, t)}
              tone={observationTone(alert.responderStatus)}
            />
            {alert.guardian_required === false ? null : (
              <ObservationSummaryRow
                roleLabel={t('guardian')}
                name={guardianDisplayName}
                statusLabel={alert.guardianStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.guardianStatus, t)}
                tone={observationTone(alert.guardianStatus)}
                detail={alert.guardianUnreachableReason ? `${alert.guardianUnreachableBySystem ? t('unreachableAuto') : t('unreachable')}: ${alert.guardianUnreachableReason}` : null}
              />
            )}
          </Collapsible>

          {alert.status !== 'closed' && alert.responderName ? (
            <Collapsible title={t('closureChecks')} meta={`${checksDone}/${closureChecks.length}`}>
              {closureChecks.map((item) => (
                <View key={item.label} style={styles.checkRow} accessible accessibilityLabel={`${item.complete ? t('done') : t('notYet')}: ${item.label}`}>
                  <FontAwesome5 name={item.complete ? 'check-circle' : 'circle'} size={15} color={item.complete ? colors.successInk : colors.warningInk} solid={item.complete} />
                  <Text style={styles.checkText}>{item.label}</Text>
                </View>
              ))}
              <Text style={[styles.small, { marginTop: 6 }]}>{t('closureChecksNote')}</Text>
            </Collapsible>
          ) : null}

          <Collapsible title={t('caseReports')} meta={alert.incidentReport ? t('oneSubmitted') : t('noneSubmitted')}>
            {alert.incidentReport
              ? <Text style={styles.reportText}>{alert.incidentReport}</Text>
              : <Text style={styles.small}>{t('noReportSubmittedYet')}</Text>}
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

        <ReasonPromptModal
          visible={showUnreachableModal}
          title={t('unreachableReasonTitle')}
          placeholder={t('unreachableReasonPlaceholder')}
          confirmLabel={t('markUnreachable')}
          submitting={markingUnreachable}
          onCancel={() => setShowUnreachableModal(false)}
          onSubmit={submitGuardianUnreachable}
        />
        <ReasonPromptModal
          visible={showCloseReason}
          title={t('closeReasonTitle')}
          placeholder={t('closeReasonPlaceholder')}
          confirmLabel={t('reviewAndClose')}
          submitting={closing}
          onCancel={() => setShowCloseReason(false)}
          onSubmit={submitClosure}
        />
      </ScrollView>
      <PrimaryActionBar helperText={primaryHelper} primary={primaryAction} />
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
  small: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  checkText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  reportText: { fontSize: typography.caption + 1, lineHeight: 22, fontFamily: font.regular, color: colors.textPrimary },
});
