import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import BrandHeader from '../../components/BrandHeader';
import Text from '../../components/AppText';
import { useAppData } from '../../contexts/AppDataContext';
import { colors, font, radius, spacing, typography } from '../../constants/theme';
import { ActionButton, Card, Chip, Collapsible, EmptyState } from '../../components/CaseParts';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

// Outcome value → translation key.
const OUTCOMES = {
  reunited: 'outcomeReunited',
  assisted_independently: 'outcomeAssisted',
  referred: 'outcomeReferred',
  transferred: 'outcomeTransferred',
};

function formatTimestamp(value, t) {
  if (!value) return t('notRecorded');
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? t('notRecorded')
    : timestamp.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function caseReference(value, t) {
  return value ? t('caseReference', { ref: String(value).slice(0, 8).toUpperCase() }) : t('caseReferenceUnavailable');
}

function outcomeLabel(value, t) {
  return OUTCOMES[value] ? t(OUTCOMES[value]) : value || t('notRecorded');
}

export default function SubmittedIncidentReportScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const caseId = route.params?.alertId || route.params?.caseId;
  const { alerts, account, getCaseReports } = useAppData();
  const incident = alerts.find((item) => item.id === caseId);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    if (!caseId) {
      setReports([]);
      setError(t('caseReferenceMissing'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await getCaseReports(caseId);
      setReports(Array.isArray(result) ? result : []);
    } catch (loadError) {
      setError(loadError?.message || t('reportCouldNotLoad'));
    } finally {
      setLoading(false);
    }
  }, [caseId, getCaseReports, t]);

  useFocusEffect(useCallback(() => {
    loadReports();
  }, [loadReports]));

  const canRevise = Boolean(incident && incident.status !== 'closed'
    && incident.assignment_status === 'accepted'
    && incident.responderId === account?.id && reports.length);

  const latest = reports[0];
  const earlier = reports.slice(1);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assistanceReport')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View>
          {incident?.residentName ? <Text style={styles.residentName} accessibilityRole="header">{incident.residentName}</Text> : null}
          <Text style={styles.meta}>{caseReference(latest?.caseId || caseId, t)}</Text>
        </View>

        {loading && (
          <View style={styles.stateCard} accessibilityRole="progressbar">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>{t('loadingReport')}</Text>
          </View>
        )}

        {!loading && Boolean(error) && (
          <View style={styles.stateCard} accessibilityRole="alert">
            <FontAwesome5 name="exclamation-circle" size={21} color={colors.alertInk} />
            <Text style={styles.stateText}>{error}</Text>
            <TouchableOpacity onPress={loadReports} style={styles.retryButton} accessibilityRole="button">
              <Text style={styles.retryText}>{t('tryAgain')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {!loading && !error && reports.length === 0 && (
          <EmptyState icon="clipboard-list" title={t('noSubmittedReport')} />
        )}

        {!loading && !error && latest ? <ReportBody report={latest} t={t} /> : null}

        {!loading && !error && earlier.length ? (
          <Card style={styles.panel}>
            <Collapsible title={t('earlierSubmissions')} meta={earlier.length} first>
              {earlier.map((report, index) => (
                <View key={report.id} style={index > 0 && styles.earlierDivider}>
                  <Text style={styles.earlierTitle}>{t('submissionNumber', { number: earlier.length - index })}</Text>
                  <ReportBody report={report} nested t={t} />
                </View>
              ))}
            </Collapsible>
          </Card>
        ) : null}

        {!loading && !error && canRevise && (
          <View style={styles.revision}>
            <ActionButton label={t('submitRevision')} variant="secondary" icon="pen"
              onPress={() => navigation.navigate('IncidentReportScreen', {
                alertId: caseId,
                resident: { photoUrl: incident.residentPhotoUrl, name: incident.residentName, id: incident.residentId },
                initialReport: reports[0],
              })} />
            <Text style={styles.revisionNote}>{t('revisionNote')}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

// The persisted submission, read-only: outcome first, then what was done.
function ReportBody({ report, nested, t }) {
  const reviewed = Boolean(report.reviewedAt);
  return (
    <View style={styles.body}>
      <Text style={styles.meta}>{t('byName', { name: report.responderName || t('assignedResponder') })} · {formatTimestamp(report.submittedAt, t)}</Text>
      <View style={styles.chips}>
        <Chip icon={reviewed ? 'check-circle' : 'clock'} tone={reviewed ? 'success' : 'pending'}
          label={reviewed ? (report.reviewerName ? t('reviewedAtBy', { time: formatTimestamp(report.reviewedAt, t), name: report.reviewerName }) : t('reviewedAt', { time: formatTimestamp(report.reviewedAt, t) })) : t('awaitingOfficialReview')} />
        {!nested ? <Chip icon="eye" tone="neutral" label={t('readOnly')} /> : null}
      </View>
      <View style={styles.outcome} accessible accessibilityLabel={`${t('outcome')}: ${outcomeLabel(report.outcome, t)}`}>
        <FontAwesome5 name="hands-helping" size={20} color={colors.successInk} />
        <View style={{ flex: 1 }}>
          <Text style={styles.outcomeLabel}>{t('outcome')}</Text>
          <Text style={styles.outcomeValue}>{outcomeLabel(report.outcome, t)}</Text>
        </View>
      </View>
      <Card style={styles.reportCard}>
        <Detail label={t('actionsTaken')} value={report.actionsTaken} first t={t} />
        <Detail label={t('conditionObserved')} value={report.residentCondition} t={t} />
        {report.handoverDetails ? <Detail label={t('handover')} value={report.handoverDetails} t={t} /> : null}
      </Card>
    </View>
  );
}

function Detail({ label, value, first, t }) {
  return (
    <View style={[styles.detail, !first && styles.detailDivider]} accessible accessibilityLabel={`${label}: ${value || t('notRecorded')}`}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || t('notRecorded')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 32, gap: 12 },
  residentName: { color: colors.textPrimary, fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold },
  meta: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular },
  body: { gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  outcome: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.successSoft, borderRadius: radius.lg, padding: 16 },
  outcomeLabel: { color: colors.successInk, fontSize: typography.caption, fontFamily: font.medium },
  outcomeValue: { color: colors.textPrimary, fontSize: typography.detail + 1, fontFamily: font.semibold },
  reportCard: { paddingVertical: 4 },
  panel: { paddingVertical: 4 },
  earlierTitle: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: font.semibold, marginBottom: 8 },
  earlierDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft, paddingTop: 12, marginTop: 12 },
  detail: { paddingVertical: 12 },
  detailDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  label: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: font.semibold, marginBottom: 2 },
  value: { color: colors.textPrimary, fontSize: typography.detail - 1, lineHeight: 22, fontFamily: font.regular },
  stateCard: { alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.card },
  stateText: { color: colors.textSecondary, fontSize: typography.detail, fontFamily: font.regular, textAlign: 'center' },
  retryButton: { minHeight: 48, minWidth: 100, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: radius.md, paddingHorizontal: 18 },
  retryText: { color: colors.onPrimary, fontSize: typography.detail, fontFamily: font.semibold },
  revision: { gap: 8 },
  revisionNote: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, textAlign: 'center' },
});
