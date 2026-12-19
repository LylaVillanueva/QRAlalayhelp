// Branded bottom sheet: blue band with the signature wave, a close button,
// a scrolling body and a fixed footer for the main actions. Android back
// closes it (unless `locked` while work is in progress).
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Modal, ScrollView, StyleSheet, TouchableOpacity, View, findNodeHandle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../AppText';
import { colors, font, typography } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

export default function BottomSheet({ visible, title, onClose, children, footer, locked = false }) {
  const { t } = useAccessibilitySettings();
  const insets = useSafeAreaInsets();
  const titleRef = useRef(null);
  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 300);
    return () => clearTimeout(timer);
  }, [visible]);
  const close = () => { if (!locked) onClose(); };
  return (
    <Modal visible={!!visible} transparent animationType="slide" statusBarTranslucent onRequestClose={close}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.dismissArea} onPress={close} accessibilityRole="button" accessibilityLabel={t('close')} />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.band}>
            <View style={styles.handle} />
            <View style={styles.titleRow}>
              <Text ref={titleRef} style={styles.title} accessibilityRole="header">{title}</Text>
              <TouchableOpacity onPress={close} disabled={locked} style={styles.close} accessibilityRole="button" accessibilityLabel={t('close')}>
                <FontAwesome5 name="times" size={18} color={colors.onPrimary} />
              </TouchableOpacity>
            </View>
            <Svg width="100%" height={22} viewBox="0 0 400 44" preserveAspectRatio="none" style={styles.wave}
              accessible={false} importantForAccessibility="no-hide-descendants">
              <Path d="M0 14C60 6 120 6 190 16S320 30 400 12V44H0Z" fill="#7CC2E8" opacity={0.6} />
              <Path d="M0 24C70 14 130 14 200 24S330 36 400 22V44H0Z" fill={colors.background} />
            </Svg>
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {footer ? <View style={[styles.footer, { paddingBottom: 16 + insets.bottom }]}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

// Selectable pill used in the sheets. `tone` (a brandTones entry) colours
// the selected state; unselected pills are white.
export function SheetChip({ label, selected, onPress, tone, muted, accessibilityLabel }) {
  const selectedStyle = selected ? { backgroundColor: tone ? tone.soft : colors.brand, borderColor: tone ? tone.soft : colors.brand } : null;
  const textColor = selected ? (tone ? tone.ink : colors.onPrimary) : muted ? colors.textSecondary : colors.textPrimary;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.8} accessibilityRole="checkbox" accessibilityState={{ checked: !!selected }}
      accessibilityLabel={accessibilityLabel || label}
      style={[styles.chip, muted && !selected && styles.chipMuted, selectedStyle]}>
      {selected ? <FontAwesome5 name="check" size={11} color={textColor} style={styles.chipCheck} /> : null}
      <Text style={[styles.chipText, { color: textColor }, selected && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function SheetSection({ title, hint, children }) {
  return <View style={styles.section}>
    <View style={styles.sectionHead}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
    </View>
    {children}
  </View>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  dismissArea: { flex: 1 },
  sheet: { backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', maxHeight: '92%' },
  band: { backgroundColor: colors.brand, paddingTop: 10 },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.6)', alignSelf: 'center', marginBottom: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  title: { flex: 1, fontSize: typography.section - 2, fontFamily: font.bold, color: colors.onPrimary },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  wave: { marginTop: 4 },
  body: { flexGrow: 0 },
  bodyContent: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12, gap: 16 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 20, paddingTop: 12, backgroundColor: colors.surface,
    borderTopWidth: 1, borderTopColor: colors.border },
  section: { gap: 8 },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  sectionTitle: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  sectionHint: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
    flexDirection: 'row', alignItems: 'center' },
  chipMuted: { borderStyle: 'dashed', borderColor: colors.borderStrong },
  chipCheck: { marginRight: 6 },
  chipText: { fontSize: typography.caption, fontFamily: font.medium },
  chipTextSelected: { fontFamily: font.semibold },
});
