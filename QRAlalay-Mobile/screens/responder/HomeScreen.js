import { colors, font, spacing, typography, radius, shadow } from '../../constants/theme';
import { incidentLocationSummary, sortAlertsByPriority } from '../../utils/models';
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import React, { useMemo, useState } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Avatar from "../../components/Avatar";
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import { Greeting } from "../../components/DashboardParts";
import { ActionButton, Card, Chip, EmptyState, InfoLine, ListRow, SectionHeader, StatStrip, TONES, observationTone, stageTone } from "../../components/CaseParts";
import { SafeAreaView } from 'react-native-safe-area-context';
import TabBar from "../../components/tabs/ResponderTabButtons";
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppData } from "../../contexts/AppDataContext";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import ActivePublicRequestBanner from '../../components/ActivePublicRequestBanner';
import { AppAlert } from '../../services/dialog';

// What the assigned responder should do next, said once at the top of the card.
function assignmentStep(alert, t) {
  if (alert.status === 'escalated') return { tone: 'danger', icon: 'exclamation-triangle', text: alert.escalationReason || t('noteEscalated') };
  if (alert.assignment_status === 'pending_acceptance') return { tone: 'pending', icon: 'clock', text: t('waitingForYouToAccept') };
  if (alert.responderStatus !== 'Waiting') return { tone: observationTone(alert.responderStatus), icon: 'check', text: t('youReported', { status: observationLabel(alert.responderStatus, t) }) };
  return { tone: 'info', icon: 'clipboard-check', text: t('recordYourObservation') };
}

export default function HomeScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, account, respondToAssignment, notifications = [] } = useAppData();
  const [responding, setResponding] = useState(false);
  const [declinePrompt, setDeclinePrompt] = useState(false);

  const myAssignments = useMemo(
    () => sortAlertsByPriority(alerts.filter((alert) => alert.responderId === account.id && alert.status !== 'closed')),
    [alerts, account.id]
  );
  const recentIncidents = useMemo(
    () => alerts.filter((alert) => alert.responderId === account.id && alert.status === 'closed').slice(0, 3),
    [alerts, account.id]
  );
  const completedCount = useMemo(
    () => alerts.filter((alert) => alert.responderId === account.id && alert.status === 'closed').length,
    [alerts, account.id]
  );
  const currentAssignment = myAssignments[0];

  async function respond(decision, reason = null) {
    if (responding || !respondToAssignment) return;
    setResponding(true);
    try {
      await respondToAssignment(currentAssignment.id, decision, reason);
      setDeclinePrompt(false);
    } catch (error) {
      AppAlert.error(t('couldNotUpdateAssignment'), error.message);
    } finally {
      setResponding(false);
    }
  }

  const step = currentAssignment ? assignmentStep(currentAssignment, t) : null;
  const stepTone = step ? TONES[step.tone] : null;
  const guardianLabel = currentAssignment ? t('guardianStatusChip', { status: observationLabel(currentAssignment.guardianStatus, t) }) : '';
  const responderLabel = currentAssignment ? t('youStatusChip', { status: currentAssignment.responderStatus !== 'Waiting' ? observationLabel(currentAssignment.responderStatus, t)
    : currentAssignment.assignment_status === 'pending_acceptance' ? t('notAcceptedYet') : t('accepted') }) : '';

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader actions={[
        { icon: 'inbox', label: t('notifications'), onPress: () => navigation.navigate('NotificationInbox'), badge: notifications.filter((item) => !item.readAt).length },
      ]} />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <Greeting name={account.fullName} role={t('roleResponder')} />
        <ActivePublicRequestBanner navigation={navigation} ownerId={account.id} />
        <StatStrip items={[
          { label: t('tileAssigned'), icon: 'user-shield', count: myAssignments.length, tone: 'info', onPress: () => navigation.navigate('AlertScreen') },
          { label: t('tileCompleted'), icon: 'check-circle', count: completedCount, tone: 'success', onPress: () => navigation.navigate('IncidentScreen') },
        ]} />

        <SectionHeader title={t('currentAssignment')} count={myAssignments.length > 1 ? myAssignments.length : null}
          actionLabel={myAssignments.length > 1 ? t('seeAll') : null} onAction={() => navigation.navigate('AlertScreen')} />
        {!currentAssignment ? (
          <EmptyState icon="clipboard-check" title={t('noOpenAssignments')} body={t('noOpenAssignmentsBody')} />
        ) : (
          <View style={styles.assignment}>
            <View style={[styles.stepStrip, { backgroundColor: stepTone.bg }]} accessible accessibilityRole="text"
              accessibilityLabel={`${stageLabel(currentAssignment.status, t)}. ${step.text}. ${currentAssignment.scannedAt}`}>
              <FontAwesome5 name={step.icon} size={14} color={stepTone.ink} solid />
              <Text style={[styles.stepText, { color: stepTone.ink }]}>{step.text}</Text>
              <Text style={styles.stepTime}>{currentAssignment.scannedAt}</Text>
            </View>

            <View style={styles.assignmentBody}>
              <View style={styles.residentRow}>
                <Avatar uri={currentAssignment.residentPhotoUrl} name={currentAssignment.residentName} style={styles.residentPhoto} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.residentName}>{currentAssignment.residentName}</Text>
                  <Text style={styles.residentType}>{residentTypeLabel(currentAssignment.residentType, t)}</Text>
                </View>
                <Chip label={stageLabel(currentAssignment.status, t)} tone={stageTone(currentAssignment.status)} />
              </View>

              {(currentAssignment.location || currentAssignment.locationHasCoordinates) ? <InfoLine icon="map-marker-alt" accessibilityLabel={t('locationIs', { location: incidentLocationSummary(currentAssignment, t) })}>{incidentLocationSummary(currentAssignment, t)}</InfoLine> : null}
              {currentAssignment.bystanderNote ? <InfoLine icon="comment-alt" muted accessibilityLabel={t('bystanderNoteIs', { note: currentAssignment.bystanderNote })}>“{currentAssignment.bystanderNote}”</InfoLine> : null}

              <View style={styles.chips}>
                <Chip label={guardianLabel} tone={observationTone(currentAssignment.guardianStatus)} />
                <Chip label={responderLabel} tone={currentAssignment.responderStatus !== 'Waiting' ? observationTone(currentAssignment.responderStatus) : 'info'} />
              </View>

              {currentAssignment.assignment_status === 'pending_acceptance' && respondToAssignment ? (
                <View style={styles.buttonRow}>
                  <ActionButton label={responding ? t('saving') : t('accept')} icon="check" disabled={responding} style={{ flex: 2 }}
                    onPress={() => respond('accepted')} />
                  <ActionButton label={t('decline')} variant="secondary" disabled={responding} style={{ flex: 1 }}
                    onPress={() => setDeclinePrompt(true)} />
                </View>
              ) : currentAssignment.status !== 'closed' && currentAssignment.assignment_status === 'accepted' && (
                <View style={styles.buttonRow}>
                  {['Safe', 'Not Safe'].map((decision) => {
                    const recorded = currentAssignment.responderStatus === decision;
                    return <ActionButton key={decision} style={{ flex: 1 }} disabled={recorded}
                      variant={decision === 'Safe' ? 'success' : 'dangerSoft'}
                      label={recorded ? t('observationRecorded', { status: observationLabel(decision, t) }) : decision === 'Safe' ? t('reportSafe') : t('reportNotSafe')}
                      onPress={() => navigation.navigate('ConfirmationScreen', {
                        status: decision,
                        alertId: currentAssignment.id,
                        resident: { name: currentAssignment.residentName, id: currentAssignment.residentId },
                      })} />;
                  })}
                </View>
              )}

              <TouchableOpacity style={styles.detailsLink} onPress={() => navigation.navigate('AlertDetails', { alertId: currentAssignment.id })}
                accessibilityRole="button" accessibilityLabel={t('fullDetailsAndMap')}>
                <Text style={styles.detailsText}>{t('fullDetailsAndMap')}</Text>
                <FontAwesome5 name="chevron-right" size={12} color={colors.primary} />
              </TouchableOpacity>
            </View>
            <ReasonPromptModal visible={declinePrompt} title={t('declineReasonTitle')}
              placeholder={t('declineReasonPlaceholder')} confirmLabel={t('declineAssignment')} submitting={responding}
              onCancel={() => setDeclinePrompt(false)} onSubmit={(reason) => respond('declined', reason)} />
          </View>
        )}

        <SectionHeader title={t('recentHistory')} actionLabel={t('seeAll')} onAction={() => navigation.navigate('IncidentScreen')} />
        {recentIncidents.length === 0 ? (
          <EmptyState icon="history" title={t('noClosedCasesYet')} />
        ) : (
          <Card style={styles.listCard}>
            {recentIncidents.map((incident, index) => (
              <ListRow key={incident.id} first={index === 0} icon="check" iconTone="success"
                title={incident.residentName} subtitle={`${stageLabel(incident.status, t)} · ${incident.scannedAt}`}
                onPress={() => navigation.navigate('AlertDetails', { alertId: incident.id })} />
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
  assignment: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', ...shadow.card },
  stepStrip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, flexWrap: 'wrap' },
  stepText: { flex: 1, fontSize: typography.caption + 1, fontFamily: font.semibold },
  stepTime: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  assignmentBody: { padding: 16, gap: 10 },
  residentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  residentPhoto: { width: 52, height: 52 },
  residentName: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  residentType: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
  detailsLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  detailsText: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.primary },
  listCard: { paddingVertical: 4 },
});
