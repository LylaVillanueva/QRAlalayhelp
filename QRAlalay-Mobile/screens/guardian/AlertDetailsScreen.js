import { colors, typography, spacing, font, radius } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import ScreenState from '../../components/ScreenState';
import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import ObservationActions from "../../components/ObservationActions";
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import TabBar from "../../components/tabs/GuardianTabButtons";
import CaseLocationCard from "../../components/CaseLocationCard";
import { ActionButton, Card, Chip, Collapsible, TONES, Timeline, observationTone, stageTone } from "../../components/CaseParts";
import { buildCaseTimeline } from "../../utils/caseTimeline";
import { useAppData } from "../../contexts/AppDataContext";
import useAlertDetails from "../../hooks/useAlertDetails";

export default function AlertDetails({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { account, auditLogs = [] } = useAppData();
  const alertId = route.params?.alertId || route.params?.incidentId;
  const { alert, loading: alertLoading } = useAlertDetails(alertId);

  if (alertLoading || !alert) return <ScreenState loading={alertLoading} error={alertLoading ? null : t('requestNotFound')} onBack={() => navigation.goBack()} />;

  const statusLabel = stageLabel(alert.status, t);
  const timeline = buildCaseTimeline(alert, auditLogs, t);
  const headline = alert.status === 'escalated' ? { tone: 'danger', icon: 'exclamation-triangle', title: t('stageEscalated'), body: alert.escalationReason || t('noteEscalated') }
    : alert.hasDiscrepancy ? { tone: 'danger', icon: 'exclamation-triangle', title: t('disagreeTitle'), body: t('disagreeGuardianBody') }
    : alert.status === 'closed' ? { tone: 'success', icon: 'check-circle', title: t('timelineClosed'), body: alert.outcome === 'cancelled' || alert.cancelledReason || alert.backendStatus === 'cancelled' ? t('noteCancelled') : null }
    : null;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('requestDetails')} onBack={() => navigation.goBack()} />
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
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

        {alert.status !== 'closed' ? (
          <Card style={styles.askCard}>
            <Text style={styles.askTitle}>{alert.residentName ? t('isNameSafe', { name: alert.residentName.split(' ')[0] }) : t('reportSafety')}</Text>
            <Text style={styles.small}>{t('guardianAnswerNote')}</Text>
            <ObservationActions reported={alert.guardianStatus}>
              <View style={styles.buttonRow}>
                {['Safe', 'Not Safe'].map((decision) => (
                  <ActionButton key={decision} style={{ flex: 1 }} disabled={alert.guardianStatus === decision}
                    variant={decision === 'Safe' ? 'success' : 'dangerSoft'}
                    label={alert.guardianStatus === decision ? t('observationRecorded', { status: observationLabel(decision, t) }) : decision === 'Safe' ? t('reportSafe') : t('reportNotSafe')}
                    onPress={() => navigation.navigate('ConfirmationScreen', { status: decision, alertId: alert.id })} />
                ))}
              </View>
            </ObservationActions>
          </Card>
        ) : null}

        <CaseLocationCard alert={alert} allowRequesterLocations={account?.role === 'guardian'} />

        <Card style={styles.panel}>
          <Collapsible title={t('peopleInvolved')} meta={2} first>
            <PersonRow icon="user" title={t('qrRequester')} subtitle={t('requestedHelpByQr')} />
            {alert.bystanderNote ? <Text style={styles.note}>“{alert.bystanderNote}”</Text> : null}
            <PersonRow avatar={<Avatar uri={alert.responderPhotoUrl} name={alert.responderName} style={styles.smallPhoto} />}
              title={alert.responderName || t('noResponderAssigned')} subtitle={alert.responderName ? t('roleResponder') : t('barangayAssigning')}
              chip={alert.responderName ? <Chip label={alert.responderStatus === 'Waiting' ? t('assignedChip') : observationLabel(alert.responderStatus, t)}
                tone={alert.responderStatus === 'Waiting' ? 'info' : observationTone(alert.responderStatus)} /> : null} />
          </Collapsible>
          {timeline.length ? (
            <Collapsible title={t('activity')} meta={timeline.length}>
              <Timeline items={timeline} />
            </Collapsible>
          ) : null}
        </Card>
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
  content: { padding: spacing.screen },
  heading1: { fontSize: typography.section, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 6 },
  subheading: { fontSize: typography.detail, fontFamily: font.regular, color: colors.textSecondary },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30, gap: 12 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  residentPhoto: { width: 60, height: 60 },
  residentName: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  small: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular, flexShrink: 1 },
  headline: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: radius.lg, padding: 14 },
  headlineTitle: { fontSize: typography.detail, fontFamily: font.semibold },
  headlineBody: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  askCard: { gap: 8 },
  askTitle: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  panel: { paddingVertical: 4 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, flexWrap: 'wrap' },
  personIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  personTitle: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },
  smallPhoto: { width: 40, height: 40 },
  note: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary, marginLeft: 52, marginBottom: 4 },
});
