// Base dialog used by every popup in the app (IncidentLogModal, IssueCardModal,
// InfoModal). Replaces Alert.alert so popups look the same on all roles.
import React from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import Text from '../AppText';
import { colors, typography, spacing, radius, font } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

// actions: [{ label, onPress, variant: 'primary' | 'danger' | 'plain', disabled }]
export default function AppModal({ visible, title, onClose, children, actions }) {
  const { t } = useAccessibilitySettings();
  const buttons = actions && actions.length ? actions : [{ label: t('ok'), onPress: onClose, variant: 'plain' }];
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          {title ? <Text style={styles.title} accessibilityRole="header">{title}</Text> : null}
          <ScrollView style={styles.body} showsVerticalScrollIndicator={false}>{children}</ScrollView>
          <View style={styles.row}>
            {buttons.map((b) => (
              <TouchableOpacity
                key={b.label}
                style={[styles.btn, b.variant === 'primary' && styles.primaryBtn, b.variant === 'danger' && styles.dangerBtn, b.disabled && styles.disabled]}
                onPress={b.onPress}
                disabled={b.disabled}
                accessibilityRole="button"
              >
                <Text style={[styles.btnText, (b.variant === 'primary' || b.variant === 'danger') && styles.primaryText]}>{b.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: spacing.screen },
  card: { backgroundColor: colors.surface, borderRadius: radius.xl, padding: 20, maxHeight: '80%', borderTopWidth: 6, borderTopColor: colors.brand },
  title: { fontSize: typography.section, fontFamily: font.bold, color: colors.textPrimary, letterSpacing: -0.3, marginBottom: 10 },
  body: { flexGrow: 0 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 14, gap: 10 },
  btn: { paddingVertical: 10, paddingHorizontal: 18, borderRadius: radius.md, minHeight: 48, justifyContent: 'center' },
  btnText: { color: colors.primary, fontFamily: font.semibold, fontSize: typography.detail },
  primaryBtn: { backgroundColor: colors.primary },
  dangerBtn: { backgroundColor: colors.alertInk },
  primaryText: { color: colors.onPrimary },
  disabled: { opacity: 0.5 },
});