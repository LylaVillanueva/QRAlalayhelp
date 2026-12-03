import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import BrandHeader from '../../components/BrandHeader';
import Text from '../../components/AppText';
import { useAppData } from '../../contexts/AppDataContext';
import { colors, spacing, typography } from '../../constants/theme';

const OUTCOMES = {
  reunited: 'Reunited with guardian or family',
  assisted_independently: 'Assisted; no handover needed',
  referred: 'Referred to another service',
  transferred: 'Transferred to another agency',
};

function formatTimestamp(value) {
  if (!value) return 'Not recorded';
  const timestamp = new Date(value);
  return Number.isNaN(timestamp.getTime()) ? 'Not recorded' : timestamp.toLocaleString();
}

function caseReference(value) {
  return value ? `Case #${String(value).slice(0, 8).toUpperCase()}` : 'Case reference unavailable';
}

export default function SubmittedIncidentReportScreen({ route, navigation }) {
  const caseId = route.params?.alertId || route.params?.caseId;
  const { alerts, account, getCaseReports } = useAppData();
  const incident = alerts.find((item) => item.id === caseId);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadReports = useCallback(async () => {
    if (!caseId) {
      setReports([]);
      setError('The case reference is missing. Return to assistance history and reopen the case.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await getCaseReports(caseId);
      setReports(Array.isArray(result) ? result : []);
    } catch (loadError) {
      setError(loadError?.message || 'The submitted report could not be retrieved.');
    } finally {
      setLoading(false);
    }
  }, [caseId, getCaseReports]);

  useFocusEffect(useCallback(() => {
    loadReports();
  }, [loadReports]));

  const canRevise = Boolean(incident && incident.status !== 'closed'
    && incident.assignment_status === 'accepted'
    && incident.responderId === account?.id && reports.length);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title="Submitted assistance report" onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.caseCard}>
          <Text style={styles.caseReference}>{caseReference(caseId)}</Text>
          {incident?.residentName ? <Text style={styles.residentName}>{incident.residentName}</Text> : null}
          <Text style={styles.helper}>Read-only record retrieved from the authorized case history.</Text>
        </View>

        {loading && (
          <View style={styles.stateCard} accessibilityRole="progressbar">
            <ActivityIndicator color={colors.primary} />
            <Text style={styles.stateText}>Loading submitted report…</Text>
          </View>
        )}

        {!loading && Boolean(error) && (
          <View style={styles.stateCard} accessibilityRole="alert">
            <FontAwesome5 name="exclamation-circle" size={21} color={colors.alertInk} />
            <Text style={styles.stateText}>{error}</Text>
            <TouchableOpacity onPress={loadReports} style={styles.retryButton} accessibilityRole="button">
              <Text style={styles.retryText}>Retry</Text>
            </TouchableOpacity>
          </View>
        )}

        {!loading && !error && reports.length === 0 && (
          <View style={styles.stateCard}>
            <FontAwesome5 name="clipboard-list" size={23} color={colors.textSecondary} />
            <Text style={styles.stateText}>No submitted report is available for this case.</Text>
          </View>
        )}

        {!loading && !error && reports.map((report, index) => {
          const reviewed = Boolean(report.reviewedAt);
          const heading = index === 0
            ? (reports.length > 1 ? 'Latest submission' : 'Submitted report')
            : `Earlier submission ${reports.length - index}`;
          return (
            <View key={report.id} style={styles.reportCard}>
              <View style={styles.reportHeading}>
                <Text style={styles.reportTitle}>{heading}</Text>
                <View style={[styles.status, reviewed ? styles.reviewed : styles.pending]}>
                  <FontAwesome5 name={reviewed ? 'check-circle' : 'clock'} size={13} color={reviewed ? colors.successInk : colors.warningInk} />
                  <Text style={[styles.statusText, reviewed ? styles.reviewedText : styles.pendingText]}>
                    {reviewed ? 'Official review complete' : 'Awaiting official review'}
                  </Text>
                </View>
              </View>

              <Detail label="Case reference" value={caseReference(report.caseId || caseId)} />
              <Detail label="Submitted by responder" value={report.responderName || 'Assigned responder'} />
              <Detail label="Submitted" value={formatTimestamp(report.submittedAt)} />
              {reviewed ? <Detail label="Review recorded" value={formatTimestamp(report.reviewedAt)} /> : null}
              {report.reviewerName ? <Detail label="Reviewed by" value={report.reviewerName} /> : null}
              <Detail label="Reason and actions taken" value={report.actionsTaken} />
              <Detail label="Resident condition as observed" value={report.residentCondition} />
              <Detail label="Assistance outcome" value={OUTCOMES[report.outcome] || report.outcome || 'Not recorded'} />
              {report.handoverDetails ? <Detail label="Handover details" value={report.handoverDetails} /> : null}
            </View>
          );
        })}

        {!loading && !error && canRevise && (
          <View style={styles.revisionCard}>
            <Text style={styles.helper}>Corrections are saved as a new audited report submission; this submitted record remains unchanged.</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('IncidentReportScreen', {
                alertId: caseId,
                resident: { photoUrl: incident.residentPhotoUrl, name: incident.residentName, id: incident.residentId },
                initialReport: reports[0],
              })}
              style={styles.retryButton}
              accessibilityRole="button"
            >
              <Text style={styles.retryText}>Submit a revised report</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Detail({ label, value }) {
  return (
    <View style={styles.detail}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value || 'Not recorded'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: 32 },
  caseCard: { backgroundColor: colors.primarySoft, borderRadius: 14, padding: spacing.card, marginBottom: 14 },
  caseReference: { color: colors.primary, fontSize: typography.body, fontFamily: 'Poppins_600SemiBold' },
  residentName: { color: colors.textPrimary, fontSize: typography.body, fontFamily: 'Poppins_500Medium', marginTop: 4 },
  helper: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: 'Poppins_400Regular', marginTop: 6 },
  reportCard: { backgroundColor: colors.surface, borderRadius: 14, padding: spacing.card, marginBottom: 14 },
  revisionCard: { backgroundColor: colors.primarySoft, borderRadius: 14, padding: spacing.card, gap: 12 },
  reportHeading: { gap: 9, marginBottom: 7 },
  reportTitle: { color: colors.textPrimary, fontSize: typography.section, fontFamily: 'Poppins_600SemiBold' },
  status: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 20, paddingHorizontal: 11, paddingVertical: 7 },
  reviewed: { backgroundColor: colors.successSoft },
  pending: { backgroundColor: colors.warningSoft },
  statusText: { fontSize: typography.caption, fontFamily: 'Poppins_600SemiBold' },
  reviewedText: { color: colors.successInk },
  pendingText: { color: colors.warningInk },
  detail: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 10 },
  label: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: 'Poppins_500Medium', marginBottom: 3 },
  value: { color: colors.textPrimary, fontSize: typography.body, fontFamily: 'Poppins_400Regular' },
  stateCard: { alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: 14, padding: spacing.card },
  stateText: { color: colors.textSecondary, fontSize: typography.body, fontFamily: 'Poppins_400Regular', textAlign: 'center' },
  retryButton: { minHeight: 44, minWidth: 100, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 18 },
  retryText: { color: colors.onPrimary, fontSize: typography.body, fontFamily: 'Poppins_600SemiBold' },
});
