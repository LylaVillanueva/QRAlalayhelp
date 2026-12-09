// Search, filter and resident rows shared by the resident, assistance and
// history lists. Rows are at least 72dp tall, text wraps instead of being
// cut off, and status is always a word, never colour alone.
import React from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import TextInput from './AppTextInput';
import Avatar from './Avatar';
import { colors, font, radius, shadow, spacing, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export function SearchField({ value, onChangeText, placeholder }) {
  const { t } = useAccessibilitySettings();
  return <View style={styles.search}>
    <FontAwesome5 name="search" size={16} color={colors.textSecondary} />
    <TextInput style={styles.searchInput} value={value} onChangeText={onChangeText} placeholder={placeholder}
      placeholderTextColor={colors.textMuted} accessibilityLabel={placeholder} returnKeyType="search" autoCorrect={false} />
    {value ? (
      <TouchableOpacity onPress={() => onChangeText('')} style={styles.clear} accessibilityRole="button" accessibilityLabel={t('clearSearch')}>
        <FontAwesome5 name="times-circle" size={16} color={colors.textMuted} solid />
      </TouchableOpacity>
    ) : null}
  </View>;
}

// One row of selectable chips. Scrolls sideways when the labels are long
// (Filipino, large fonts) instead of squeezing them.
export function FilterChips({ items, value, onChange }) {
  return <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityRole="tablist">
    {items.map((item) => {
      const active = item.key === value;
      return <TouchableOpacity key={item.key} onPress={() => onChange(item.key)}
        style={[styles.chip, active && styles.chipActive]} accessibilityRole="tab" accessibilityState={{ selected: active }}
        accessibilityLabel={item.count != null ? `${item.label}, ${item.count}` : item.label}>
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
        {item.count != null ? <Text style={[styles.chipCount, active && styles.chipTextActive]}>{item.count}</Text> : null}
      </TouchableOpacity>;
    })}
  </ScrollView>;
}

export function ResidentRow({ resident, typeLabel, onPress, badge, accessibilityHint }) {
  return <TouchableOpacity style={styles.row} onPress={onPress} activeOpacity={0.85} accessibilityRole="button"
    accessibilityLabel={[resident.name, typeLabel, resident.address, badge?.props?.label].filter(Boolean).join(', ')}
    accessibilityHint={accessibilityHint}>
    <Avatar uri={resident.photoUrl} name={resident.name} style={styles.avatar} />
    <View style={styles.rowText}>
      <Text style={styles.name}>{resident.name}</Text>
      <Text style={styles.meta}>{typeLabel}</Text>
      {resident.address ? <Text style={styles.meta} numberOfLines={2}>{resident.address}</Text> : null}
      {badge ? <View style={styles.badge}>{badge}</View> : null}
    </View>
    <FontAwesome5 name="chevron-right" size={13} color={colors.textMuted} />
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: spacing.control, borderRadius: radius.lg, paddingLeft: 16, paddingRight: 4, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  searchInput: { flex: 1, minHeight: spacing.control, fontSize: typography.detail, fontFamily: font.regular, color: colors.textPrimary },
  clear: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  chips: { gap: 8, paddingVertical: 12 },
  chip: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textSecondary },
  chipTextActive: { color: colors.onPrimary },
  chipCount: { fontSize: typography.caption, fontFamily: font.semibold, color: colors.textSecondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, padding: 14, marginBottom: 10, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  avatar: { width: 52, height: 52 },
  rowText: { flex: 1 },
  name: { fontSize: typography.detail + 1, lineHeight: 23, fontFamily: font.semibold, color: colors.textPrimary },
  meta: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary },
  badge: { marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
});
