// "Type a reason, then submit" dialog, used wherever an official or
// responder must record why (unreachable, reassignment, decline, unlink).
// Alert.prompt isn't available on Android, so this is the cross-platform
// stand-in, drawn with the shared QRAlalay DialogFrame.
import React, { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import Text from '../AppText';
import AppTextInput from '../AppTextInput';
import DialogFrame from '../dialogs/DialogFrame';
import { colors, typography, radius, font } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

export default function ReasonPromptModal({ visible, title, placeholder, confirmLabel, submitting, onCancel, onSubmit, destructive = false, description = null }) {
  const { t } = useAccessibilitySettings();
  const [reason, setReason] = useState('');
  const canSubmit = reason.trim().length >= 3 && !submitting;

  useEffect(() => {
    if (!visible) setReason('');
  }, [visible]);

  const handleClose = () => {
    if (submitting) return;
    setReason('');
    onCancel();
  };

  return (
    <DialogFrame visible={!!visible} tone="input" title={title} onRequestClose={handleClose}
      actions={[
        { label: submitting ? t('submitting') : confirmLabel || t('submit'), variant: destructive ? 'danger' : 'primary',
          disabled: !canSubmit, busy: submitting, onPress: () => { if (canSubmit) onSubmit(reason.trim()); } },
        { label: t('cancel'), variant: 'text', disabled: submitting, onPress: handleClose },
      ]}>
      {description ? <Text style={styles.hint}>{description}</Text> : null}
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
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  hint: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, marginTop: 8, marginBottom: 8, textAlign: 'center' },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, padding: 12, minHeight: 96, textAlignVertical: 'top',
    fontSize: typography.detail, color: colors.textPrimary, backgroundColor: colors.surface },
});
