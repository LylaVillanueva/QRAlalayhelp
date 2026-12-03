import { typography, spacing, colors, font } from '../../constants/theme';
import { changePhoto } from '../../utils/photos';
import Avatar from "../../components/Avatar";
import useResidentProfile from "../../hooks/useResidentProfile";
import ScreenState from "../../components/ScreenState";
import React from 'react';
import { View, StyleSheet, ScrollView, Alert } from 'react-native';
import Text from "../../components/AppText";
import { FontAwesome5 } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import TabBar from "../../components/tabs/GuardianTabButtons";
import { Card, Chip, EmptyState, ListRow, SectionHeader, stageTone } from "../../components/CaseParts";
import { relationshipLabel, residentTypeLabel, stageLabel } from '../../utils/labels';

export default function ProfileScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  // Loaded from the backend on every focus; only verified wards are returned.
  const { resident, setResident, alerts: wardAlerts, loading, error, refresh } = useResidentProfile(route);
  const { setResidentPhoto } = useAppData();

  if (loading || error || !resident) {
    return <ScreenState loading={loading} error={error || (!resident ? t('residentNotFound') : null)} onRetry={refresh} onBack={() => navigation.goBack()} />;
  }
  const activeAlert = wardAlerts.find((alert) => alert.status !== 'closed');

  // A verified guardian can replace the photo (never remove it: resident
  // photos are required), after confirming consent.
  const pickResidentPhoto = () => changePhoto({
    t,
    title: t('photoOfName', { name: resident.name }),
    hasPhoto: !!resident.photoUrl,
    allowRemove: false,
    save: async (image) => {
      const result = await setResidentPhoto(resident.id, image);
      setResident((current) => ({ ...current, photoUrl: result?.photo_url || null }));
    },
  });
  const changeResidentPhoto = () => Alert.alert(t('residentPhoto'), t('photoConsentAsk'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('yesTheyAgreed'), onPress: pickResidentPhoto },
  ]);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('residentProfile')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Card style={styles.identity}>
          <Avatar uri={resident.photoUrl} name={resident.name} style={styles.residentPhoto} onChangePress={changeResidentPhoto} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.name} accessibilityRole="header">{resident.name}</Text>
            <Text style={styles.meta}>{residentTypeLabel(resident.type, t)}</Text>
            {/* No chip without a request: no open request does not mean the resident is safe. */}
            {activeAlert ? <Chip label={stageLabel(activeAlert.status, t)} tone={stageTone(activeAlert.status)} /> : null}
          </View>
        </Card>

        <SectionHeader title={t('personalDetails')} />
        <Card style={styles.listCard}>
          <InfoRow label={t('fullName')} value={resident.name} />
          <InfoRow label={t('birthday')} value={resident.birthDate} divider />
          <InfoRow label={t('homeAddress')} value={resident.address} divider />
        </Card>

        <SectionHeader title={t('guardian')} />
        <Card style={styles.listCard}>
          <InfoRow label={t('name')} value={resident.guardianName} />
          <InfoRow label={t('relationship')} value={relationshipLabel(resident.relationship, t)} divider />
          <InfoRow label={t('contactNumber')} value={resident.guardianContact} divider />
        </Card>

        <SectionHeader title={t('assistanceHistory')} count={wardAlerts.length || null} />
        {wardAlerts.length === 0 ? (
          <EmptyState icon="history" title={t('noAssistanceYet')} />
        ) : (
          <Card style={styles.listCard}>
            {wardAlerts.map((alert, index) => (
              <ListRow key={alert.id} first={index === 0} icon={alert.status === 'closed' ? 'check' : 'hands-helping'}
                iconTone={stageTone(alert.status)} title={stageLabel(alert.status, t)}
                subtitle={alert.location || t('locationUnavailable')} trailing={alert.scannedAt}
                onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })} />
            ))}
          </Card>
        )}

        <View style={styles.note}>
          <FontAwesome5 name="lock" size={13} color={colors.textSecondary} />
          <Text style={styles.noteText}>{t('guardianEditNote')}</Text>
        </View>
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
  divider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 12, gap: 16, flexWrap: 'wrap' },
  infoLabel: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  infoValue: { flex: 1, minWidth: 140, textAlign: 'right', fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 20, paddingHorizontal: 4 },
  noteText: { flex: 1, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary },
});
