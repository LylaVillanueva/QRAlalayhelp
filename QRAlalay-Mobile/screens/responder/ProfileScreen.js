import { typography, spacing, colors, font } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import useResidentProfile from "../../hooks/useResidentProfile";
import ScreenState from "../../components/ScreenState";
import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/ResponderTabButtons";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { Card, EmptyState, ListRow, SectionHeader, stageTone } from "../../components/CaseParts";
import { observationLabel, relationshipLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { incidentLocationSummary } from '../../utils/models';

export default function ProfileScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  // list_resident_case_history is authorized server-side: a responder receives
  // only the cases assigned to them, so the list is shown as returned.
  const { resident, alerts: scanHistory, loading, error } = useResidentProfile(route);

  if (loading || error || !resident) return <ScreenState loading={loading} error={error} onBack={() => navigation.goBack()} />;
  const caseSummary = (alert) => alert.status === 'closed' ? t('closedByOfficial')
    : t('guardianResponderSummary', { guardian: observationLabel(alert.guardianStatus, t), responder: observationLabel(alert.responderStatus, t) });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('residentProfile')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Card style={styles.identity}>
          <Avatar uri={resident.photoUrl} name={resident.name} style={styles.residentPhoto} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.name} accessibilityRole="header">{resident.name || t('resident')}</Text>
            <Text style={styles.meta}>{residentTypeLabel(resident.type, t) || t('notAvailable')}</Text>
            {resident.address ? <Text style={styles.meta}>{resident.address}</Text> : null}
          </View>
        </Card>

        <SectionHeader title={t('guardian')} />
        <Card style={styles.listCard}>
          {resident.guardianName ? <>
            <InfoRow label={t('name')} value={resident.guardianName} />
            <InfoRow label={t('relationship')} value={relationshipLabel(resident.relationship, t)} divider />
            <InfoRow label={t('contactNumber')} value={resident.guardianContact} divider />
          </> : <Text style={styles.empty}>{t('noVerifiedGuardian')}</Text>}
        </Card>

        <SectionHeader title={t('yourCasesForResident')} count={scanHistory.length || null} />
        {scanHistory.length === 0 ? (
          <EmptyState icon="history" title={t('noCasesYet')} />
        ) : (
          <Card style={styles.listCard}>
            {scanHistory.map((alert, index) => (
              <ListRow key={alert.id} first={index === 0} icon={alert.status === 'closed' ? 'check' : 'hands-helping'}
                iconTone={stageTone(alert.status)} title={`${stageLabel(alert.status, t)} · ${incidentLocationSummary(alert, t)}`}
                subtitle={caseSummary(alert)} trailing={alert.scannedAt}
                onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })} />
            ))}
          </Card>
        )}
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

function InfoRow({ label, value, divider }) {
  return (
    <View style={[styles.infoRow, divider && styles.divider]} accessible accessibilityLabel={`${label}: ${value || '—'}`}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '—'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  residentPhoto: { width: 88, height: 104, borderRadius: 14, backgroundColor: colors.primarySoft },
  name: { fontSize: typography.section, fontFamily: font.bold, color: colors.textPrimary, letterSpacing: -0.3, lineHeight: 28 },
  meta: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular },
  listCard: { paddingVertical: 4 },
  empty: { paddingVertical: 12, fontSize: typography.caption + 1, fontFamily: font.regular, color: colors.textSecondary },
  divider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 12, gap: 16, flexWrap: 'wrap' },
  infoLabel: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  infoValue: { flex: 1, minWidth: 140, textAlign: 'right', fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
});
