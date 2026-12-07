import React, { useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import { colors, typography, spacing, font } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import ScreenState from '../../components/ScreenState';
import ObservationActions from "../../components/ObservationActions";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import TabBar from "../../components/tabs/ResponderTabButtons";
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
  const { account, residents = [], auditLogs = [], markGuardianUnreachable, markResponderUnreachable, respondToAssignment } = useAppData();
  const alertId = route.params?.alertId || route.params?.incidentId;
  const { alert, loading: alertLoading } = useAlertDetails(alertId);
  const [guardianModalVisible, setGuardianModalVisible] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [submittingGuardian, setSubmittingGuardian] = useState(false);
  const [submittingLocation, setSubmittingLocation] = useState(false);
  const [declineVisible, setDeclineVisible] = useState(false);
  const [responding, setResponding] = useState(false);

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
  const isAssignedResponder = Boolean(alert.responderId && account?.id === alert.responderId);
  const reportSubmitted = Boolean(alert.report_submitted_at || alert.incidentReport);
  // Case actions are accepted by the server only after the responder accepts.
  const awaitingAcceptance = isAssignedResponder && alert.status !== 'closed' && alert.assignment_status === 'pending_acceptance' && Boolean(respondToAssignment);
  const hasAccepted = isAssignedResponder && alert.assignment_status === 'accepted';
  const guardianPending = alert.status !== 'closed' && !alert.officialReviewRequired && alert.guardianStatus === 'Waiting';

  const respond = async (decision, reason = null) => {
    if (responding || !respondToAssignment) return;
    setResponding(true);
    try {
      await respondToAssignment(alert.id, decision, reason);
      setDeclineVisible(false);
      if (decision === 'declined') navigation.navigate('Home');
    } catch (error) {
      AppAlert.error(t('couldNotUpdateAssignment'), error.message);
    } finally {
      setResponding(false);
    }
  };

  const submitGuardianUnreachable = async (reason) => {
    setSubmittingGuardian(true);
    try {
      await markGuardianUnreachable(alert.id, reason);
      setGuardianModalVisible(false);
    } catch (error) {
      AppAlert.error(t('couldNotSaveContactAttempt'), error.message);
    } finally {
      setSubmittingGuardian(false);
    }
  };

  const submitLocationUnreachable = async (reason) => {
    setSubmittingLocation(true);
    try {
      await markResponderUnreachable(alert.id, reason);
      setLocationModalVisible(false);
    } catch (error) {
      AppAlert.error(t('couldNotReportThis'), error.message);
    } finally {
      setSubmittingLocation(false);
    }
  };

  const openObservation = (decision) => navigation.navigate('ConfirmationScreen', {
    status: decision,
    alertId: alert.id,
    resident: { name: alert.residentName, id: alert.residentId },
  });

  const openReport = () => navigation.navigate(
    reportSubmitted ? 'SubmittedIncidentReportScreen' : 'IncidentReportScreen',
    { alertId: alert.id, resident: { photoUrl: alert.residentPhotoUrl, name: alert.residentName, id: alert.residentId } },
  );

  const statusLabel = stageLabel(alert.status, t);
  const caseStatusTone = alert.status === 'closed' && (alert.outcome === 'cancelled' || alert.backendStatus === 'cancelled')
    ? 'neutral'
    : stageTone(alert.status);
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
      ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeResponderBody') }
      : (alert.guardianStatus === 'Not Safe' || alert.responderStatus === 'Not Safe') && alert.status !== 'closed'
        ? { tone: 'danger', icon: 'exclamation-circle', title: t('notSafeAttentionTitle'), body: t('notSafeResponderBody') }
        : alert.status === 'closed'
          ? {
            tone: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? 'neutral' : 'success',
            icon: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? 'info-circle' : 'check-circle',
            title: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? t('timelineWithdrawn') : t('timelineClosed'),
            body: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? t('noteCancelled') : null,
          }
          : awaitingAcceptance
            ? { tone: 'pending', icon: 'clock', title: t('waitingForYouToAccept'), body: null }
            : null;

  const responderAssignmentText = !alert.responderName
    ? t('waitingForOfficial')
    : alert.assignment_status === 'pending_acceptance'
      ? t('assignmentPendingAcceptance')
      : t('assignmentAccepted');
  const responderAssignmentTone = !alert.responderName
    ? 'neutral'
    : alert.assignment_status === 'pending_acceptance' ? 'pending' : 'success';

  const guardianStatusText = alert.guardian_required === false
    ? t('checkNoGuardianNeeded')
    : alert.guardianUnreachableReason
      ? `${alert.guardianUnreachableBySystem ? t('unreachableAuto') : t('unreachable')}: ${alert.guardianUnreachableReason}`
      : alert.guardian_contact_attempt_reason
        ? t('latestContactAttempt', { reason: alert.guardian_contact_attempt_reason })
        : alert.guardianStatus === 'Waiting'
          ? t('awaitingSafetyObservation')
          : t('observationRecorded', { status: observationLabel(alert.guardianStatus, t) });

  const needsInitialObservation = hasAccepted && alert.status !== 'closed' && alert.responderStatus === 'Waiting';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assignmentDetails')} onBack={() => navigation.goBack()} />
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

        <CaseLocationCard alert={alert} allowRequesterLocations={isAssignedResponder} />

        <AssistanceNoteSection note={alert.bystanderNote} reportCount={alert.reportCount} t={t} />

        <Card style={styles.teamCard}>
          <Text style={styles.cardHeading} accessibilityRole="header">{t('responseTeam')}</Text>
          <TeamMemberRow
            first
            icon="user-shield"
            avatar={alert.responderName ? <Avatar uri={alert.responderPhotoUrl} name={alert.responderName} style={styles.smallPhoto} /> : null}
            roleLabel={t('roleResponder')}
            name={alert.responderName || t('noResponderAssigned')}
            statusText={responderAssignmentText}
            statusTone={responderAssignmentTone}
            note={alert.responderUnreachableReason ? t('couldNotReachLocation', { reason: alert.responderUnreachableReason }) : null}
            actions={[
              hasAccepted && alert.status !== 'closed' && !alert.responderUnreachableReason ? {
                label: t('cantReachLocation'),
                variant: 'dangerSoft',
                onPress: () => setLocationModalVisible(true),
              } : null,
            ]}
          />

          <TeamMemberRow
            icon="user-friends"
            roleLabel={t('guardian')}
            name={alert.guardian_required === false ? t('noRegisteredGuardian') : guardianDisplayName}
            statusText={guardianStatusText}
            statusTone={alert.guardian_required === false ? 'neutral' : alert.guardianUnreachableReason ? 'pending' : observationTone(alert.guardianStatus)}
            actions={[
              hasAccepted && alert.guardian_required !== false && guardianContact ? {
                label: t('callGuardian'),
                icon: 'phone-alt',
                variant: 'secondary',
                onPress: () => confirmAndCallPhone({ phone: guardianContact, label: guardianDisplayName, t }),
              } : null,
              hasAccepted && guardianPending ? {
                label: t('documentContactAttempt'),
                variant: 'secondary',
                onPress: () => setGuardianModalVisible(true),
              } : null,
            ]}
          />
        </Card>

        <Card style={styles.panel}>
          <Collapsible
            title={t('safetyObservations')}
            meta={observationMeta}
            defaultOpen={hasUrgentObservation || (hasAccepted && alert.status !== 'closed' && alert.responderStatus !== 'Waiting')}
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
              />
            )}
            {hasAccepted && alert.status !== 'closed' ? (
              <ObservationActions reported={alert.responderStatus}>
                <View style={styles.buttonRow}>
                  {['Safe', 'Not Safe'].map((decision) => {
                    const recorded = alert.responderStatus === decision;
                    return (
                      <ActionButton
                        key={decision}
                        style={{ flex: 1 }}
                        compact
                        disabled={recorded}
                        variant={decision === 'Safe' ? 'success' : 'dangerSoft'}
                        label={recorded ? t('observationRecorded', { status: observationLabel(decision, t) }) : decision === 'Safe' ? t('reportSafe') : t('reportNotSafe')}
                        onPress={() => openObservation(decision)}
                      />
                    );
                  })}
                </View>
              </ObservationActions>
            ) : null}
          </Collapsible>

          {(hasAccepted || (isAssignedResponder && reportSubmitted)) ? (
            <Collapsible title={t('caseReports')} meta={reportSubmitted ? t('oneSubmitted') : t('noneSubmitted')}>
              {alert.officialReviewRequired ? (
                <View style={styles.reviewRow} accessible>
                  <FontAwesome5 name="clipboard-check" size={14} color={colors.textSecondary} />
                  <Text style={styles.small}>
                    {alert.backendStatus === 'closed' ? t('officialReviewApproved')
                      : alert.readyForReview ? t('officialReviewPending') : t('officialReviewAfter')}
                  </Text>
                </View>
              ) : null}
              <ActionButton
                label={reportSubmitted ? t('viewSubmittedReport') : t('submitReport')}
                icon={reportSubmitted ? 'file-alt' : 'pen'}
                variant="secondary"
                compact
                onPress={openReport}
                style={styles.reportButton}
              />
            </Collapsible>
          ) : null}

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
          visible={guardianModalVisible}
          title={t('contactAttemptTitle')}
          placeholder={t('unreachableReasonPlaceholder')}
          confirmLabel={t('saveContactAttempt')}
          submitting={submittingGuardian}
          onCancel={() => setGuardianModalVisible(false)}
          onSubmit={submitGuardianUnreachable}
        />
        <ReasonPromptModal
          visible={locationModalVisible}
          title={t('cantReachTitle')}
          placeholder={t('cantReachPlaceholder')}
          confirmLabel={t('reportThis')}
          submitting={submittingLocation}
          onCancel={() => setLocationModalVisible(false)}
          onSubmit={submitLocationUnreachable}
        />
        <ReasonPromptModal
          visible={declineVisible}
          title={t('declineReasonTitle')}
          placeholder={t('declineReasonPlaceholder')}
          confirmLabel={t('declineAssignment')}
          submitting={responding}
          onCancel={() => setDeclineVisible(false)}
          onSubmit={(reason) => respond('declined', reason)}
        />
      </ScrollView>

      {awaitingAcceptance ? (
        <PrimaryActionBar
          helperText={t('waitingForYouToAccept')}
          primary={{ label: responding ? t('saving') : t('accept'), icon: 'check', disabled: responding, onPress: () => respond('accepted') }}
          secondary={{ label: t('decline'), variant: 'secondary', disabled: responding, onPress: () => setDeclineVisible(true) }}
        />
      ) : needsInitialObservation ? (
        <PrimaryActionBar helperText={t('recordYourObservation')}>
          <View style={styles.buttonRow}>
            <ActionButton style={{ flex: 1 }} variant="success" label={t('reportSafe')} onPress={() => openObservation('Safe')} />
            <ActionButton style={{ flex: 1 }} variant="dangerSoft" label={t('reportNotSafe')} onPress={() => openObservation('Not Safe')} />
          </View>
        </PrimaryActionBar>
      ) : (hasAccepted && alert.status !== 'closed') ? (
        <PrimaryActionBar
          primary={{
            label: reportSubmitted ? t('viewSubmittedReport') : t('submitReport'),
            icon: reportSubmitted ? 'file-alt' : 'pen',
            variant: reportSubmitted ? 'secondary' : 'primary',
            onPress: openReport,
          }}
        />
      ) : (isAssignedResponder && reportSubmitted) ? (
        <PrimaryActionBar
          secondary={{ label: t('viewSubmittedReport'), icon: 'file-alt', onPress: openReport }}
        />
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
  small: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular, flexShrink: 1 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 6 },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 10 },
  reportButton: { alignSelf: 'flex-start' },
});
