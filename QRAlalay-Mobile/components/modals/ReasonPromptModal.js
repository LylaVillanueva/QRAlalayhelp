// Small reusable "type a reason, then submit" dialog — used wherever an
// official/responder needs to record why they're marking a party
// unreachable. Alert.prompt isn't available on Android, so this is a
// minimal cross-platform stand-in.
import React, { useEffect, useState } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity } from 'react-native';
import Text from '../AppText';
import AppTextInput from '../AppTextInput';
import { colors, typography, spacing, radius, font } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

export default function ReasonPromptModal({ visible, title, placeholder, confirmLabel, submitting, onCancel, onSubmit }) {
  const { t } = useAccessibilitySettings();
  const [reason, setReason] = useState('');
  const canSubmit = reason.trim().length >= 3 && !submitting;

  useEffect(() => {
    if (!visible) setReason('');
  }, [visible]);

  const handleClose = () => {
    setReason('');
    onCancel();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <Text style={styles.hint}>{t('reasonMinLength')}</Text>
          <AppTextInput
            style={styles.input}
            placeholder={placeholder}
            accessibilityLabel={title}
            placeholderTextColor={colors.textPlaceholder}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={500}
          />
          <View style={styles.row}>
            <TouchableOpacity style={[styles.btn, styles.cancelBtn]} onPress={handleClose} disabled={submitting}
              accessibilityRole="button">
              <Text style={styles.cancelText}>{t('cancel')}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.btn, styles.confirmBtn, !canSubmit && styles.disabled]}
              disabled={!canSubmit}
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit }}
              onPress={() => onSubmit(reason.trim())}
            >
              <Text style={styles.confirmText}>{submitting ? t('submitting') : confirmLabel || t('submit')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 8 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing.screen },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.card },
  title: { fontSize: typography.body, fontFamily: font.semibold, marginBottom: 10, color: colors.textPrimary },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, padding: 10, minHeight: 80, textAlignVertical: 'top', fontSize: typography.detail, color: colors.textPrimary },
  row: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 14, gap: 10 },
  btn: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: radius.sm, minHeight: 48, justifyContent: 'center' },
  cancelBtn: { backgroundColor: colors.surfaceSunken },
  cancelText: { color: colors.textSecondary, fontFamily: font.medium, fontSize: typography.detail },
  confirmBtn: { backgroundColor: colors.primary },
  confirmText: { color: colors.onPrimary, fontFamily: font.medium, fontSize: typography.detail },
  disabled: { opacity: 0.5 },
});
