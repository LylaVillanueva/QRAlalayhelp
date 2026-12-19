// Wraps the "Report Safe / Report Not Safe" buttons. Once an observation is
// recorded the big buttons are replaced by a short confirmation and a small
// "Change" button, so an accidental tap or a changed situation can still be
// corrected (the existing buttons and confirmation step are reused as-is).
import React, { useEffect, useState } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { colors, font, typography, radius } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { observationLabel } from '../utils/labels';

export default function ObservationActions({ reported, children }) {
  const { t } = useAccessibilitySettings();
  const recorded = reported === 'Safe' || reported === 'Not Safe';
  const [changing, setChanging] = useState(false);
  useEffect(() => { setChanging(false); }, [reported]);

  if (!recorded) return children;
  if (changing) {
    return <View>
      {children}
      <TouchableOpacity style={styles.keep} onPress={() => setChanging(false)} accessibilityRole="button" hitSlop={6}>
        <Text style={styles.keepText}>{t('keepReport', { status: observationLabel(reported, t) })}</Text>
      </TouchableOpacity>
    </View>;
  }
  const safe = reported === 'Safe';
  const label = observationLabel(reported, t);
  return <View style={[styles.row, safe ? styles.safeBg : styles.notSafeBg]} accessibilityLiveRegion="polite">
    <FontAwesome5 name={safe ? 'check-circle' : 'exclamation-circle'} size={18} color={safe ? colors.successInk : colors.alertInk} solid />
    <Text style={[styles.label, { color: safe ? colors.successInk : colors.alertInk }]}>{t('youReported', { status: label })}</Text>
    <TouchableOpacity style={styles.change} onPress={() => setChanging(true)} accessibilityRole="button"
      accessibilityLabel={t('changeYourReport', { status: label })} hitSlop={6} activeOpacity={0.75}>
      <FontAwesome5 name="pen" size={11} color={colors.primary} />
      <Text style={styles.changeText}>{t('change')}</Text>
    </TouchableOpacity>
  </View>;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: radius.md, paddingVertical: 8, paddingLeft: 12, paddingRight: 6, marginTop: 10 },
  safeBg: { backgroundColor: colors.successSoft },
  notSafeBg: { backgroundColor: colors.alertSoft },
  label: { flex: 1, fontFamily: font.semibold, fontSize: typography.detail },
  change: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 14, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 0, borderColor: colors.primaryBorder },
  changeText: { fontFamily: font.semibold, fontSize: typography.caption, color: colors.primary },
  keep: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, marginTop: 4 },
  keepText: { fontFamily: font.medium, fontSize: typography.caption + 1, color: colors.textSecondary },
});
