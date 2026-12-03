import { typography, spacing, colors, font, radius, shadow } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import React, { useState } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { ActionButton } from "../../components/CaseParts";
import { AppAlert } from '../../services/dialog';

// Plain observations a responder can make without a medical diagnosis. They
// are saved as English text (older reports are parsed back by that text),
// so only the displayed label is translated. Outcome values are the backend's.
const EMERGENCY_OPTIONS = ['Lost or wandering', 'Confused or disoriented', 'Fell', 'Visibly injured', 'Appeared unwell', 'Other'];
const CONDITION_OPTIONS = ['Calm and responsive', 'Upset or distressed', 'Visibly injured', 'Not responding', 'Other'];
const OPTION_KEYS = {
  'Lost or wandering': 'reasonLost', 'Confused or disoriented': 'reasonConfused', Fell: 'reasonFell',
  'Visibly injured': 'visiblyInjured', 'Appeared unwell': 'reasonUnwell', Other: 'other',
  'Calm and responsive': 'conditionCalm', 'Upset or distressed': 'conditionUpset', 'Not responding': 'conditionNotResponding',
};
const OUTCOME_OPTIONS = [
  ['reunited', 'outcomeReunited'],
  ['assisted_independently', 'outcomeAssisted'],
  ['referred', 'outcomeReferred'],
  ['transferred', 'outcomeTransferred'],
];

// One-choice chips, announced as radio buttons.
function OptionChips({ options, value, onChange, disabled, label }) {
  return <View style={styles.chipWrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
    {options.map(([optionValue, optionLabel]) => {
      const selected = value === optionValue;
      return <TouchableOpacity key={optionValue} disabled={disabled} onPress={() => onChange(optionValue)}
        style={[styles.chip, selected && styles.chipActive, disabled && styles.chipReadOnly]}
        accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: !!disabled }} accessibilityLabel={optionLabel}>
        {selected ? <FontAwesome5 name="check" size={11} color={colors.primary} solid /> : null}
        <Text style={[styles.chipLabel, selected && styles.chipLabelActive]}>{optionLabel}</Text>
      </TouchableOpacity>;
    })}
  </View>;
}

function initialReportFields(report) {
  if (!report) return { nature: null, natureOther: '', actions: '', condition: null, conditionOther: '', outcome: null, handover: '' };
  let actions = report.actionsTaken || '';
  let nature = null;
  let natureOther = '';
  const reason = actions.match(/^Reason for assistance:\s*([^\r\n]*)(?:\r?\n|$)/i);
  if (reason) {
    const savedReason = reason[1].trim();
    actions = actions.slice(reason[0].length).trim();
    if (EMERGENCY_OPTIONS.includes(savedReason)) nature = savedReason;
    else { nature = 'Other'; natureOther = savedReason; }
  }
  const savedCondition = report.residentCondition || '';
  const condition = CONDITION_OPTIONS.includes(savedCondition) ? savedCondition : savedCondition ? 'Other' : null;
  return {
    nature, natureOther, actions,
    condition, conditionOther: condition === 'Other' ? savedCondition : '',
    outcome: report.outcome || null, handover: report.handoverDetails || '',
  };
}

export default function IncidentReportScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const resident = route.params?.resident || { name: t('resident'), id: '' };
  const alertId = route.params?.alertId;
  const initialReport = route.params?.initialReport || null;
  const { alerts, addIncidentReport, account } = useAppData();
  const linkedAlert = alerts.find((item) => item.id === alertId);
  const initial = initialReportFields(initialReport);

  const [natureOfEmergency, setNatureOfEmergency] = useState(initial.nature);
  const [natureOtherText, setNatureOtherText] = useState(initial.natureOther);
  const [actionsTaken, setActionsTaken] = useState(initial.actions);
  const [residentCondition, setResidentCondition] = useState(initial.condition);
  const [conditionOtherText, setConditionOtherText] = useState(initial.conditionOther);
  const [outcome, setOutcome] = useState(initial.outcome);
  const [handoverDetails, setHandoverDetails] = useState(initial.handover);
  const [submitting, setSubmitting] = useState(false);

  const natureFinal = natureOfEmergency === 'Other' ? natureOtherText.trim() : natureOfEmergency;
  const conditionFinal = residentCondition === 'Other' ? conditionOtherText.trim() : residentCondition;

  // The server accepts reports only from the responder whose assignment is accepted.
  const readOnly = !linkedAlert || linkedAlert.responderId !== account.id || linkedAlert.assignment_status !== 'accepted'
    || ['closed', 'resolved', 'cancelled'].includes(linkedAlert.backendStatus);
  const needsHandover = ['reunited', 'referred', 'transferred'].includes(outcome);
  const revisedActions = `Reason for assistance: ${natureFinal}\n${actionsTaken.trim()}`.trim();
  const unchangedRevision = Boolean(initialReport)
    && revisedActions === (initialReport.actionsTaken || '').trim()
    && conditionFinal === initialReport.residentCondition
    && outcome === initialReport.outcome
    && (handoverDetails.trim() || null) === (initialReport.handoverDetails || null);
  const canSubmit = !readOnly && !!natureFinal && actionsTaken.trim() && !!conditionFinal && !!outcome
    && (!needsHandover || handoverDetails.trim().length >= 3) && !unchangedRevision;

  async function handleSubmit() {
    if (!canSubmit || submitting) return;
    if (!alertId || !linkedAlert) { AppAlert.warning(t('reportMissingCase'), t('reportMissingCaseBody')); return; }
    if (linkedAlert.responderId !== account.id) { AppAlert.warning(t('reportNotAssigned'), t('reportNotAssignedBody')); return; }
    const report = { natureOfEmergency: natureFinal, actionsTaken: actionsTaken.trim(), conditionOfResident: conditionFinal,
      outcome, handoverDetails: handoverDetails.trim() || null };
    if (Object.values(report).join(' ').length > 1900) { AppAlert.warning(t('reportTooLong'), t('reportTooLongBody')); return; }
    setSubmitting(true);
    try {
      await addIncidentReport(alertId, report);
      AppAlert.success(initialReport ? t('reportRevisedSubmitted') : t('reportSubmittedTitle'), t('reportSubmittedBody'));
      navigation.replace('AlertDetails', { alertId });
    }
    catch (err) { AppAlert.error(t('reportSubmitFailed'), err.message); }
    finally { setSubmitting(false); }
  }

  const choices = (list) => list.map((value) => [value, t(OPTION_KEYS[value])]);
  const required = <Text style={styles.required} accessibilityLabel={t('required')}> *</Text>;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('assistanceReport')} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={styles.residentCard}>
            <Avatar uri={resident.photoUrl} name={resident.name} style={styles.residentPhoto} />
            <View style={{ flex: 1 }}>
              <Text style={styles.residentName}>{resident.name}</Text>
              <Text style={styles.subheading}>{initialReport ? t('reportRevisionHint') : t('reportHint')}</Text>
            </View>
          </View>

          {linkedAlert?.incidentReport ? <Text style={styles.note}>{t('reportPrevious', { report: linkedAlert.incidentReport })}</Text> : null}
          {unchangedRevision && <Text style={styles.note}>{t('reportNoChanges')}</Text>}
          {readOnly && <Text style={styles.note}>{t('reportReadOnly')}</Text>}

          <Text style={styles.fieldLabel}>{t('reasonForAssistance')}{required}</Text>
          <OptionChips options={choices(EMERGENCY_OPTIONS)} value={natureOfEmergency} onChange={setNatureOfEmergency}
            disabled={readOnly} label={t('reasonForAssistance')} />
          {natureOfEmergency === 'Other' && (
            <TextInput style={styles.input} editable={!readOnly} placeholder={t('describeSituation')}
              accessibilityLabel={t('describeSituation')} placeholderTextColor={colors.textMuted}
              value={natureOtherText} onChangeText={setNatureOtherText} />
          )}

          <Text style={styles.fieldLabel}>{t('actionsTaken')}{required}</Text>
          <TextInput style={[styles.input, styles.textArea]} editable={!readOnly} placeholder={t('actionsTakenPlaceholder')}
            accessibilityLabel={t('actionsTaken')} placeholderTextColor={colors.textMuted}
            value={actionsTaken} onChangeText={setActionsTaken} multiline numberOfLines={4} />

          <Text style={styles.fieldLabel}>{t('observedCondition')}{required}</Text>
          <OptionChips options={choices(CONDITION_OPTIONS)} value={residentCondition} onChange={setResidentCondition}
            disabled={readOnly} label={t('observedCondition')} />
          {residentCondition === 'Other' && (
            <TextInput style={styles.input} editable={!readOnly} placeholder={t('describeCondition')}
              accessibilityLabel={t('describeCondition')} placeholderTextColor={colors.textMuted}
              value={conditionOtherText} onChangeText={setConditionOtherText} />
          )}

          <Text style={styles.fieldLabel}>{t('assistanceOutcome')}{required}</Text>
          <OptionChips options={OUTCOME_OPTIONS.map(([value, key]) => [value, t(key)])} value={outcome} onChange={setOutcome}
            disabled={readOnly} label={t('assistanceOutcome')} />
          {needsHandover && <>
            <Text style={styles.fieldLabel}>{t('handoverDetails')}{required}</Text>
            <TextInput style={[styles.input, styles.textArea]} editable={!readOnly} placeholder={t('handoverPlaceholder')}
              accessibilityLabel={t('handoverDetails')} placeholderTextColor={colors.textMuted}
              value={handoverDetails} onChangeText={setHandoverDetails} multiline numberOfLines={3} />
          </>}
        </ScrollView>

        <View style={styles.bottomBar}>
          <ActionButton label={submitting ? t('submitting') : initialReport ? t('submitRevisedReport') : t('submitReport')}
            icon="paper-plane" onPress={handleSubmit} disabled={!canSubmit || submitting} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24 },
  residentCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, marginBottom: 12, ...shadow.card },
  residentPhoto: { width: 52, height: 52 },
  residentName: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary },
  subheading: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  note: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, backgroundColor: colors.surface, borderRadius: radius.md, padding: 12, marginBottom: 8 },
  fieldLabel: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 8, marginTop: 14 },
  required: { color: colors.alertInk },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm, paddingHorizontal: 12, backgroundColor: colors.surface,
    fontFamily: font.regular, fontSize: typography.body, minHeight: spacing.control, marginTop: 4 },
  textArea: { minHeight: 100, textAlignVertical: 'top', paddingTop: 12, paddingBottom: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipReadOnly: { opacity: 0.6 },
  chipLabel: { fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textSecondary },
  chipLabelActive: { color: colors.primary, fontFamily: font.semibold },
  bottomBar: { paddingHorizontal: spacing.screen, paddingTop: 12, paddingBottom: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
});
