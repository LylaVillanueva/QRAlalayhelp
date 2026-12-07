import { colors, typography, spacing, font, radius } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import ScreenState from '../../components/ScreenState';
import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import ObservationActions from "../../components/ObservationActions";
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppData } from "../../contexts/AppDataContext";
import useAlertDetails from "../../hooks/useAlertDetails";
import { ActionButton, Card, Chip, Collapsible, TONES, Timeline, observationTone, stageTone } from "../../components/CaseParts";
import { buildCaseTimeline } from "../../utils/caseTimeline";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import TabBar from "../../components/tabs/ResponderTabButtons";
import CaseLocationCard from "../../components/CaseLocationCard";
import { AppAlert } from '../../services/dialog';

export default function AlertDetails({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { account, auditLogs = [], markGuardianUnreachable, markResponderUnreachable, respondToAssignment } = useAppData();
  const alertId = route.params?.alertId || route.params?.incidentId;
  const { alert, loading: alertLoading } = useAlertDetails(alertId);
  const [guardianModalVisible, setGuardianModalVisible] = useState(false);
  const [locationModalVisible, setLocationModalVisible] = useState(false);
  const [submittingGuardian, setSubmittingGuardian] = useState(false);
  const [submittingLocation, setSubmittingLocation] = useState(false);
  const [declineVisible, setDeclineVisible] = useState(false);
  const [responding, setResponding] = useState(false);

  if (alertLoading || !alert) return <ScreenState loading={alertLoading} error={alertLoading ? null : t('requestNotFound')} onBack={() => navigation.goBack()} />;

  const isAssignedResponder = Boolean(alert.responderId && account?.id === alert.responderId);
  const reportSubmitted = Boolean(alert.report_submitted_at || alert.incidentReport);
  // Case actions are accepted by the server only after the responder accepts.
  const awaitingAcceptance = isAssignedResponder && alert.status !== 'closed' && alert.assignment_status === 'pending_acceptance' && Boolean(respondToAssignment);
  const hasAccepted = isAssignedResponder && alert.assignment_status === 'accepted';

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
  const guardianPending = alert.status !== 'closed' && !alert.officialReviewRequired && alert.guardianStatus === 'Waiting';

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

  const statusLabel = stageLabel(alert.status, t);

  const timeline = buildCaseTimeline(alert, auditLogs, t);
  const openReport = () => navigation.navigate(reportSubmitted ? 'SubmittedIncidentReportScreen' : 'IncidentReportScreen', { alertId: alert.id, resident: { photoUrl: alert.residentPhotoUrl, name: alert.residentName, id: alert.residentId } });
  const headline = alert.status === 'escalated' ? { tone: 'danger', icon: 'exclamation-triangle', title: t('stageEscalated'), body: alert.escalationReason || t('noteEscalated') }
    : alert.hasDiscrepancy ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeResponderBody') }
    : alert.status === 'closed' ? { tone: 'success', icon: 'check-circle', title: t('timelineClosed'), body: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? t('noteCancelled') : null }
    : awaitingAcceptance ? { tone: 'pending', icon: 'clock', title: t('waitingForYouToAccept'), body: null }
    : null;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assignmentDetails')} onBack={() => navigation.goBack()} />
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <TouchableOpacity style={styles.summary} onPress={() => navigation.navigate('ProfileScreen', { residentId: alert.residentId })}
          accessibilityRole="button" accessibilityLabel={t('residentInfoFor', { name: alert.residentName })} activeOpacity={0.8}>
          <Avatar uri={alert.residentPhotoUrl} name={alert.residentName} style={styles.residentPhoto} />
          <View style={{ flex: 1 }}>
            <Text style={styles.residentName}>{alert.residentName}</Text>
            <Text style={styles.small}>{residentTypeLabel(alert.residentType, t)} · {alert.scannedAt}</Text>
          </View>
          <Chip label={statusLabel} tone={stageTone(alert.status)} />
        </TouchableOpacity>

        {headline ? (
          <View style={[styles.headline, { backgroundColor: TONES[headline.tone].bg }]} accessibilityRole="alert">
            <FontAwesome5 name={headline.icon} size={18} color={TONES[headline.tone].ink} solid />
            <View style={{ flex: 1 }}>
              <Text style={[styles.headlineTitle, { color: TONES[headline.tone].ink }]}>{headline.title}</Text>
              {headline.body ? <Text style={styles.headlineBody}>{headline.body}</Text> : null}
            </View>
          </View>
        ) : null}

        {awaitingAcceptance ? (
          <View style={styles.buttonRow}>
            <ActionButton label={responding ? t('saving') : t('accept')} icon="check" disabled={responding} style={{ flex: 2 }} onPress={() => respond('accepted')} />
            <ActionButton label={t('decline')} variant="secondary" disabled={responding} style={{ flex: 1 }} onPress={() => setDeclineVisible(true)} />
          </View>
        ) : null}

        {hasAccepted && alert.status !== 'closed' ? (
          <ObservationActions reported={alert.responderStatus}>
            <View style={styles.buttonRow}>
              {['Safe', 'Not Safe'].map((decision) => {
                const recorded = alert.responderStatus === decision;
                return <ActionButton key={decision} style={{ flex: 1 }} disabled={recorded}
                  variant={decision === 'Safe' ? 'success' : 'dangerSoft'}
                  label={recorded ? t('observationRecorded', { status: observationLabel(decision, t) }) : decision === 'Safe' ? t('reportSafe') : t('reportNotSafe')}
                  onPress={() => navigation.navigate('ConfirmationScreen', {
                    status: decision,
                    alertId: alert.id,
                    resident: { name: alert.residentName, id: alert.residentId },
                  })} />;
              })}
            </View>
          </ObservationActions>
        ) : null}

        {(hasAccepted || (isAssignedResponder && reportSubmitted)) ? (
          <ActionButton label={reportSubmitted ? t('viewSubmittedReport') : t('submitReport')}
            icon={reportSubmitted ? 'file-alt' : 'pen'} variant={reportSubmitted ? 'secondary' : 'primary'} onPress={openReport} />
        ) : null}

        <CaseLocationCard alert={alert} allowRequesterLocations={isAssignedResponder} />

        <Card style={styles.panel}>
          <Collapsible title={t('peopleInvolved')} meta={alert.guardian_required === false ? 2 : 3} first>
            <PersonRow icon="user" title={t('qrRequester')} subtitle={t('requestedHelpByQr')} />
            {alert.bystanderNote ? <Text style={styles.note}>“{alert.bystanderNote}”</Text> : null}
            <PersonRow icon="user-friends" title={alert.guardian_required === false ? t('noRegisteredGuardian') : alert.guardianName || t('registeredGuardian')}
              subtitle={alert.guardianUnreachableReason ? `${alert.guardianUnreachableBySystem ? t('unreachableAuto') : t('unreachable')}: ${alert.guardianUnreachableReason}`
                : alert.guardian_contact_attempt_reason ? t('latestContactAttempt', { reason: alert.guardian_contact_attempt_reason }) : t('guardian')}
              chip={alert.guardian_required === false ? null : <Chip label={alert.guardianStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.guardianStatus, t)} tone={observationTone(alert.guardianStatus)} />} />
            {hasAccepted && guardianPending ? (
              <ActionButton label={t('documentContactAttempt')} variant="secondary" compact style={styles.inlineButton}
                onPress={() => setGuardianModalVisible(true)} />
            ) : null}
            <PersonRow avatar={<Avatar uri={alert.responderPhotoUrl} name={alert.responderName} style={styles.smallPhoto} />}
              title={alert.responderName || t('noResponderAssigned')} subtitle={alert.responderName ? t('roleResponder') : t('waitingForOfficial')} />
            {hasAccepted && alert.status !== 'closed' && !alert.responderUnreachableReason ? (
              <ActionButton label={t('cantReachLocation')} variant="dangerSoft" compact style={styles.inlineButton}
                onPress={() => setLocationModalVisible(true)} />
            ) : null}
            {alert.responderUnreachableReason ? <Text style={[styles.small, styles.indent]}>{t('couldNotReachLocation', { reason: alert.responderUnreachableReason })}</Text> : null}
          </Collapsible>
          {timeline.length ? (
            <Collapsible title={t('activity')} meta={timeline.length}>
              <Timeline items={timeline} />
            </Collapsible>
          ) : null}
          {alert.officialReviewRequired ? (
            <View style={styles.reviewRow} accessible>
              <FontAwesome5 name="clipboard-check" size={14} color={colors.textSecondary} />
              <Text style={styles.small}>{alert.backendStatus === 'closed' ? t('officialReviewApproved')
                : alert.readyForReview ? t('officialReviewPending') : t('officialReviewAfter')}</Text>
            </View>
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
      <TabBar />
    </SafeAreaView>
  );
}

function PersonRow({ icon, avatar, title, subtitle, chip }) {
  return <View style={styles.personRow} accessible accessibilityLabel={[title, subtitle].filter(Boolean).join(', ')}>
    {avatar || <View style={styles.personIcon}><FontAwesome5 name={icon} size={15} color={colors.primary} solid /></View>}
    <View style={{ flex: 1 }}>
      <Text style={styles.personTitle}>{title}</Text>
      {subtitle ? <Text style={styles.small}>{subtitle}</Text> : null}
    </View>
    {chip || null}
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30, gap: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', minHeight: 64 },
  residentPhoto: { width: 60, height: 60 },
  residentName: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  small: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular, flexShrink: 1 },
  headline: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: radius.lg, padding: 14 },
  headlineTitle: { fontSize: typography.detail, fontFamily: font.semibold },
  headlineBody: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  buttonRow: { flexDirection: 'row', gap: 10 },
  panel: { paddingVertical: 4 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, flexWrap: 'wrap' },
  personIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  personTitle: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },
  smallPhoto: { width: 40, height: 40 },
  note: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary, marginLeft: 52, marginBottom: 4 },
  inlineButton: { alignSelf: 'flex-start', marginLeft: 52, marginBottom: 6 },
  indent: { marginLeft: 52 },
  reviewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: colors.borderSoft, minHeight: 52 },
});
