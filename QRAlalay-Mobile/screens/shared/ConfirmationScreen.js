import { colors, font, radius, shadow, spacing, typography } from "../../constants/theme";
import Avatar from "../../components/Avatar";
// Shared by guardian and responder. Each role's file supplies the role and
// the translation keys for its "Not Safe" notes.
import React, { useState } from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { ActionButton, TONES } from "../../components/CaseParts";
import { AppAlert } from '../../services/dialog';

const SAFE_NOTES = ['confirmSafeNote1', 'confirmSafeNote2', 'confirmSafeNote3'];

export default function ConfirmationScreen({ route, navigation, role, notSafeNotes }) {
  const { t } = useAccessibilitySettings();
  const status = route.params?.status || (route.params?.decision === 'safe' ? 'Safe' : route.params?.decision === 'not_safe' ? 'Not Safe' : null);
  const resident = route.params?.resident || { name: route.params?.residentName || t('resident'), id: '' };
  const alertId = route.params?.alertId || route.params?.incidentId;

  const [submitting, setSubmitting] = useState(false);
  const { alerts, updateAlertConfirmation } = useAppData();
  const alert = alerts.find((item) => item.id === alertId);
  const currentResident = alert ? { name: alert.residentName, id: alert.residentId, photoUrl: alert.residentPhotoUrl } : resident;

  const isSafe = status === 'Safe';
  const tone = TONES[isSafe ? 'success' : 'danger'];

  async function handleConfirm() {
    if (submitting) return;
    if (!alertId || !['Safe', 'Not Safe'].includes(status)) {
      AppAlert.warning(t('confirmMissingAlert'), t('confirmMissingAlertBody'));
      return;
    }
    setSubmitting(true);
    try {
      await updateAlertConfirmation(alertId, role, status);
      AppAlert.alert(isSafe ? t('confirmSafeRecorded') : t('confirmNotSafeRecorded'),
        isSafe ? t('confirmSafeRecordedBody') : t('confirmNotSafeRecordedBody'));
      navigation.replace('AlertDetails', { alertId });
    } catch (err) { AppAlert.error(t('confirmFailed'), err.message); }
    finally { setSubmitting(false); }
  }

  const notes = (isSafe ? SAFE_NOTES : notSafeNotes) || [];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('reportObservation')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <Avatar uri={currentResident.photoUrl} name={currentResident.name} style={styles.profilePhoto} />
        <Text style={styles.name}>{currentResident.name}</Text>
        <View style={[styles.question, { backgroundColor: tone.bg }]}>
          <FontAwesome5 name={isSafe ? 'check' : 'exclamation-triangle'} size={14} color={tone.ink} solid />
          <Text style={[styles.questionText, { color: tone.ink }]}>{isSafe ? t('confirmQuestionSafe') : t('confirmQuestionNotSafe')}</Text>
        </View>

        <View style={styles.notes}>
          {notes.map((key) => (
            <View key={key} style={styles.noteRow}>
              <FontAwesome5 name="info-circle" size={16} color={colors.textSecondary} style={styles.noteIcon} />
              <Text style={styles.noteText}>{t(key)}</Text>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.bottomBar}>
        <ActionButton label={submitting ? t('submitting') : isSafe ? t('reportSafe') : t('reportNotSafe')}
          variant={isSafe ? 'success' : 'dangerSoft'} icon={isSafe ? 'check' : 'exclamation-triangle'}
          disabled={submitting} onPress={handleConfirm} />
        <ActionButton label={t('cancel')} variant="secondary" disabled={submitting} onPress={() => navigation.goBack()} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, alignItems: 'center', padding: spacing.screen, gap: 12 },
  profilePhoto: { width: 112, height: 112, borderRadius: 56, marginTop: 8 },
  name: { fontSize: typography.section, fontFamily: font.semibold, color: colors.textPrimary, textAlign: 'center' },
  question: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
  questionText: { fontSize: typography.detail, fontFamily: font.semibold, flexShrink: 1 },
  notes: { width: '100%', borderRadius: radius.lg, padding: 16, gap: 10, backgroundColor: colors.surface, ...shadow.card },
  noteRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  noteIcon: { marginTop: 4 },
  noteText: { flex: 1, fontSize: typography.detail, fontFamily: font.regular, color: colors.textPrimary },
  bottomBar: { paddingHorizontal: spacing.screen, paddingBottom: 16, paddingTop: 12, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
});
