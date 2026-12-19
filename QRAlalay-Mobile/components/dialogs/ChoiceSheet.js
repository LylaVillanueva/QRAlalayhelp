// AppAlert dialogs with layout: 'sheet' (services/dialog.js), drawn as the
// branded BottomSheet: one rounded row per option with its icon, then Cancel.
// The close button, the backdrop and Android back all act as Cancel.
import React from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import BottomSheet from './BottomSheet';
import Text from '../AppText';
import { colors, font, typography } from '../../constants/theme';
import { sheetChoices } from '../../services/dialog';

export default function ChoiceSheet({ dialog, onPress, onDismiss, cancelLabel }) {
  const insets = useSafeAreaInsets();
  const { options, cancel } = sheetChoices(dialog.buttons);
  return (
    <BottomSheet visible title={dialog.title} onClose={onDismiss}>
      {dialog.message ? <Text style={styles.message}>{dialog.message}</Text> : null}
      <View style={styles.options}>
        {options.map(({ button, danger }, index) => (
          <TouchableOpacity key={`${button.text}-${index}`} onPress={() => onPress(button)} activeOpacity={0.8}
            accessibilityRole="button" accessibilityLabel={button.text}
            style={[styles.option, danger && styles.optionDanger]}>
            {button.icon ? (
              <View style={[styles.icon, danger && styles.iconDanger]} accessible={false} importantForAccessibility="no-hide-descendants">
                <FontAwesome5 name={button.icon} size={17} color={danger ? colors.alertInk : colors.primary} solid />
              </View>
            ) : null}
            <Text style={[styles.label, danger && styles.labelDanger]}>{button.text}</Text>
            {danger ? null : <FontAwesome5 name="chevron-right" size={12} color={colors.textMuted} style={styles.chevron} />}
          </TouchableOpacity>
        ))}
      </View>
      {cancel ? (
        <TouchableOpacity onPress={() => onPress(cancel)} activeOpacity={0.7} accessibilityRole="button"
          accessibilityLabel={cancel.text || cancelLabel} style={[styles.cancel, { marginBottom: insets.bottom }]}>
          <Text style={styles.cancelText}>{cancel.text || cancelLabel}</Text>
        </TouchableOpacity>
      ) : <View style={{ height: insets.bottom }} />}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  message: { fontSize: typography.detail, lineHeight: 24, fontFamily: font.regular, color: colors.textSecondary },
  options: { gap: 10 },
  option: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 8, paddingHorizontal: 14,
    backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  optionDanger: { borderColor: colors.alertBorder },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  iconDanger: { backgroundColor: colors.alertSoft },
  label: { flex: 1, fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  labelDanger: { color: colors.alertInk },
  chevron: { marginLeft: 4 },
  cancel: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginTop: -4 },
  cancelText: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.primary },
});
