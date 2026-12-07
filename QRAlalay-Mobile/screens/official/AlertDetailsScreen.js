import { colors, typography, spacing, font, radius } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import ScreenState from '../../components/ScreenState';
import React, { useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import TabBar from "../../components/tabs/OfficialTabButtons";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import { ActionButton, Card, Chip, Collapsible, TONES, Timeline, observationTone, stageTone } from "../../components/CaseParts";
import { buildCaseTimeline } from "../../utils/caseTimeline";
import { useAppData } from "../../contexts/AppDataContext";
import useAlertDetails from "../../hooks/useAlertDetails";
import CaseLocationCard from "../../components/CaseLocationCard";
import { AppAlert } from '../../services/dialog';

export default function AlertDetails({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { account, auditLogs = [], closeIncident, markGuardianUnreachable } = useAppData();
  const [closing, setClosing] = useState(false);
  const [showCloseReason, setShowCloseReason] = useState(false);
  const [showUnreachableModal, setShowUnreachableModal] = useState(false);
  const [markingUnreachable, setMarkingUnreachable] = useState(false);
  const alertId = route.params?.alertId || route.params?.incidentId;
  const { alert, loading: alertLoading } = useAlertDetails(alertId);
  if (alertLoading || !alert) return <ScreenState loading={alertLoading} error={alertLoading ? null : t('requestNotFound')} onBack={() => navigation.goBack()} />;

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
    try { await closeIncident(alert.id, reason); setShowCloseReason(false); }
    catch (error) { AppAlert.error(t('couldNotCloseCase'), error.message); }
    finally { setClosing(false); }
  };

  const statusLabel = stageLabel(alert.status, t);
  const hasResponderReport = !!alert.report_submitted_at && !!alert.final_action_summary?.trim()
    && alert.report_submitted_by === alert.assigned_responder_id;
  const closureChecks = [
    { label: t('checkResponderAccepted'), complete: alert.assignment_status === 'accepted' },
    { label: t('checkResponderSafe'), complete: alert.responderStatus === 'Safe' },
    { label: t('checkResponderReport'), complete: hasResponderReport },
    { label: alert.guardian_required === false ? t('checkNoGuardianNeeded')
      : alert.guardianUnreachableAt ? t('checkGuardianUnreachable') : t('checkGuardianSafe'),
    complete: alert.guardian_required === false || !!alert.guardianUnreachableAt || alert.guardianStatus === 'Safe' },
    { label: t('checkNoNotSafe'), complete: alert.guardianStatus !== 'Not Safe' && alert.responderStatus !== 'Not Safe' },
  ];

  const people = 1 + (alert.responderName ? 1 : 0) + (alert.guardian_required === false ? 0 : 1);
  const checksDone = closureChecks.filter((item) => item.complete).length;
  const timeline = buildCaseTimeline(alert, auditLogs, t);
  const headline = alert.status === 'escalated' ? { tone: 'danger', icon: 'exclamation-triangle', title: t('stageEscalated'), body: alert.escalationReason || t('noteEscalated') }
    : alert.hasDiscrepancy ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeOfficialBody') }
    : alert.status === 'closed' ? { tone: 'success', icon: 'check-circle', title: alert.outcome === 'cancelled' ? t('timelineWithdrawn') : t('timelineClosed'), body: alert.outcome === 'cancelled' ? t('withdrawnOfficialBody') : null }
    : null;
  const next = alert.status === 'closed' ? null
    : !alert.responderName ? { title: t('nextAssignResponder'), meta: t('noResponderYet'), label: t('assignResponder'), onPress: () => navigation.navigate('AssignResponder', { alertId: alert.id }), enabled: true }
    : { title: t('nextCloseCase'), meta: t('checksDone', { done: checksDone, total: closureChecks.length }), label: closing ? t('closing') : t('reviewAndClose'), onPress: () => setShowCloseReason(true), enabled: alert.readyForReview && !closing };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('requestDetails')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.summary}>
          <Avatar uri={alert.residentPhotoUrl} name={alert.residentName} style={styles.residentPhoto} />
          <View style={{ flex: 1 }}>
            <Text style={styles.residentName} accessibilityRole="header">{alert.residentName}</Text>
            <Text style={styles.small}>{residentTypeLabel(alert.residentType, t)} · {alert.scannedAt}</Text>
          </View>
          <Chip label={statusLabel} tone={stageTone(alert.status)} />
        </View>

        {headline ? (
          <View style={[styles.headline, { backgroundColor: TONES[headline.tone].bg }]} accessibilityRole="alert">
            <FontAwesome5 name={headline.icon} size={18} color={TONES[headline.tone].ink} solid />
            <View style={{ flex: 1 }}>
              <Text style={[styles.headlineTitle, { color: TONES[headline.tone].ink }]}>{headline.title}</Text>
              {headline.body ? <Text style={styles.headlineBody}>{headline.body}</Text> : null}
            </View>
          </View>
        ) : null}

        <CaseLocationCard alert={alert} allowRequesterLocations={account?.role === 'barangay_official'} />

        <Card style={styles.panel}>
          {next ? (
            <View style={styles.nextRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.nextTitle}>{next.title}</Text>
                <Text style={styles.small}>{next.meta}</Text>
              </View>
              <ActionButton label={next.label} onPress={next.onPress} disabled={!next.enabled} compact />
            </View>
          ) : null}

          {alert.status !== 'closed' && alert.responderName ? (
            <Collapsible title={t('closureChecks')} meta={`${checksDone}/${closureChecks.length}`} first={!next}>
              {closureChecks.map((item) => (
                <View key={item.label} style={styles.checkRow} accessible accessibilityLabel={`${item.complete ? t('done') : t('notYet')}: ${item.label}`}>
                  <FontAwesome5 name={item.complete ? 'check-circle' : 'circle'} size={15} color={item.complete ? colors.successInk : colors.warningInk} solid={item.complete} />
                  <Text style={styles.checkText}>{item.label}</Text>
                </View>
              ))}
              <Text style={[styles.small, { marginTop: 6 }]}>{t('closureChecksNote')}</Text>
            </Collapsible>
          ) : null}

          <Collapsible title={t('peopleInvolved')} meta={people} first={!next && !(alert.status !== 'closed' && alert.responderName)}>
            <PersonRow icon="user" title={t('qrRequester')} subtitle={t('requestedHelpByQr')} />
            {alert.bystanderNote ? <Text style={styles.note}>“{alert.bystanderNote}”</Text> : null}

            {alert.responderName ? (
              <PersonRow avatar={<Avatar uri={alert.responderPhotoUrl} name={alert.responderName} style={styles.smallPhoto} />}
                title={alert.responderName}
                subtitle={alert.assignment_status === 'pending_acceptance' ? t('responderPendingAcceptance') : t('responderAccepted')}
                chip={<Chip label={alert.responderStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.responderStatus, t)} tone={observationTone(alert.responderStatus)} />} />
            ) : <PersonRow icon="user-clock" title={t('noResponderAssigned')} subtitle={t('waitingForOfficial')} />}
            {alert.status !== 'closed' && alert.responderName ? (
              <ActionButton label={t('reassignResponder')} variant="secondary" compact style={styles.inlineButton}
                onPress={() => navigation.navigate('AssignResponder', { alertId: alert.id })} />
            ) : null}
            {alert.responderUnreachableReason ? <Text style={styles.small}>{t('couldNotReachLocation', { reason: alert.responderUnreachableReason })}</Text> : null}

            {alert.guardian_required === false ? null : (
              <PersonRow icon="user-friends" title={t('guardian')}
                subtitle={alert.guardianUnreachableReason ? `${alert.guardianUnreachableBySystem ? t('unreachableAuto') : t('unreachable')}: ${alert.guardianUnreachableReason}` : t('safetyObservation')}
                chip={<Chip label={alert.guardianStatus === 'Waiting' ? t('noObservation') : observationLabel(alert.guardianStatus, t)} tone={observationTone(alert.guardianStatus)} />} />
            )}
            {guardianPending ? (
              <ActionButton label={t('markGuardianUnreachable')} variant="dangerSoft" compact style={styles.inlineButton}
                onPress={() => setShowUnreachableModal(true)} />
            ) : null}
          </Collapsible>

          {alert.incidentReport ? (
            <Collapsible title={t('assistanceReport')} meta="1">
              <Text style={styles.reportText}>{alert.incidentReport}</Text>
            </Collapsible>
          ) : null}

          {timeline.length ? (
            <Collapsible title={t('activity')} meta={timeline.length}>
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
        <ReasonPromptModal visible={showCloseReason} title={t('closeReasonTitle')}
          placeholder={t('closeReasonPlaceholder')} confirmLabel={t('reviewAndClose')} submitting={closing}
          onCancel={() => setShowCloseReason(false)} onSubmit={submitClosure} />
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
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30, gap: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  residentPhoto: { width: 60, height: 60 },
  residentName: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  small: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular },
  headline: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: radius.lg, padding: 14 },
  headlineTitle: { fontSize: typography.detail, fontFamily: font.semibold },
  headlineBody: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  panel: { paddingVertical: 4 },
  nextRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, flexWrap: 'wrap' },
  nextTitle: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 5 },
  checkText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, flexWrap: 'wrap' },
  personIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  personTitle: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },
  smallPhoto: { width: 40, height: 40 },
  note: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary, marginLeft: 52, marginBottom: 4 },
  inlineButton: { alignSelf: 'flex-start', marginLeft: 52, marginBottom: 6 },
  reportText: { fontSize: typography.caption + 1, lineHeight: 22, fontFamily: font.regular, color: colors.textPrimary },
});
