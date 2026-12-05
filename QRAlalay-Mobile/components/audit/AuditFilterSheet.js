// Branded filter sheet for the Activity Log: date range, who did it (role
// and specific person), activity types (several at once, zero counts kept
// visible) and order. Changes apply only when the user taps the main button.
import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import Text from '../AppText';
import TextInput from '../AppTextInput';
import BottomSheet, { SheetChip, SheetSection } from '../dialogs/BottomSheet';
import { DialogButton } from '../dialogs/DialogFrame';
import { AUDIT_ROLES } from '../../constants/auditTypes';
import { colors, font, radius, typography } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { DEFAULT_AUDIT_FILTERS, actorOptions, categoryCounts, dateRangeFor, filterAuditEntries } from '../../utils/auditLog';

const PRESETS = [
  { key: 'today', labelKey: 'auditToday' }, { key: 'last7', labelKey: 'auditLast7' },
  { key: 'last30', labelKey: 'auditLast30' }, { key: 'all', labelKey: 'auditAllTime' }, { key: 'custom', labelKey: 'auditCustom' },
];

const toggle = (list, key) => (list.includes(key) ? list.filter((item) => item !== key) : [...list, key]);

export default function AuditFilterSheet({ visible, filters, entries, loadedRangeKey, onApply, onClose }) {
  const { t } = useAccessibilitySettings();
  const [draft, setDraft] = useState(filters);
  useEffect(() => { if (visible) setDraft(filters); }, [visible, filters]);

  const range = dateRangeFor(draft.preset, draft.custom);
  const customInvalid = draft.preset === 'custom' && range.invalid;
  // Counts are exact only for the range already loaded; a new range is
  // counted after it loads.
  const sameRange = rangeKey(draft) === loadedRangeKey;
  const beforeCategory = useMemo(() => filterAuditEntries(entries, { ...draft, categories: [] }, t), [entries, draft, t]);
  const counts = useMemo(() => categoryCounts(beforeCategory), [beforeCategory]);
  const matching = useMemo(() => filterAuditEntries(entries, draft, t).length, [entries, draft, t]);
  const people = useMemo(() => actorOptions(entries), [entries]);

  const set = (patch) => setDraft((current) => ({ ...current, ...patch }));
  const applyLabel = customInvalid ? t('auditCheckDates') : sameRange ? t('auditShowRecords', { count: matching }) : t('auditShowResults');

  return (
    <BottomSheet visible={visible} title={t('auditFilterTitle')} onClose={onClose}
      footer={<>
        <TouchableOpacity onPress={() => setDraft({ ...DEFAULT_AUDIT_FILTERS, query: filters.query })} style={styles.reset}
          accessibilityRole="button"><Text style={styles.resetText}>{t('auditResetAll')}</Text></TouchableOpacity>
        <View style={styles.applyWrap}>
          <DialogButton label={applyLabel} disabled={customInvalid} onPress={() => onApply(draft)} />
        </View>
      </>}>
      <SheetSection title={t('auditDate')}>
        <View style={styles.wrap}>
          {PRESETS.map((preset) => <SheetChip key={preset.key} label={t(preset.labelKey)} selected={draft.preset === preset.key}
            onPress={() => set({ preset: preset.key })} />)}
        </View>
        {draft.preset === 'custom' ? (
          <View>
            <View style={styles.dates}>
              <DateField label={t('auditFrom')} value={draft.custom.from} onChange={(from) => set({ custom: { ...draft.custom, from } })} />
              <DateField label={t('auditTo')} value={draft.custom.to} onChange={(to) => set({ custom: { ...draft.custom, to } })} />
            </View>
            <Text style={[styles.hint, customInvalid && styles.error]}>{t('auditDateFormatHint')}</Text>
          </View>
        ) : null}
      </SheetSection>

      <SheetSection title={t('auditDoneBy')}>
        <View style={styles.wrap}>
          <SheetChip label={t('auditEveryone')} selected={!draft.roles.length} onPress={() => set({ roles: [] })} />
          {AUDIT_ROLES.map((role) => <SheetChip key={role.key} label={t(role.labelKey)} selected={draft.roles.includes(role.key)}
            onPress={() => set({ roles: toggle(draft.roles, role.key) })} />)}
        </View>
        {people.length ? (
          <View style={styles.wrap}>
            <SheetChip label={t('auditAnyPerson')} selected={!draft.actorId} onPress={() => set({ actorId: null })} />
            {people.map((person) => <SheetChip key={person.id} label={person.name || t('auditUnnamed')} selected={draft.actorId === person.id}
              onPress={() => set({ actorId: draft.actorId === person.id ? null : person.id })} />)}
          </View>
        ) : null}
      </SheetSection>

      <SheetSection title={t('auditActivityType')} hint={t('auditChooseAny')}>
        <View style={styles.wrap}>
          {counts.map((category) => {
            const selected = draft.categories.includes(category.key);
            const label = sameRange ? `${t(category.labelKey)} · ${category.count}` : t(category.labelKey);
            return <SheetChip key={category.key} label={label} tone={category.tone} selected={selected} muted={sameRange && category.count === 0}
              accessibilityLabel={sameRange ? t('auditCategoryCountA11y', { label: t(category.labelKey), count: category.count }) : t(category.labelKey)}
              onPress={() => set({ categories: toggle(draft.categories, category.key) })} />;
          })}
        </View>
      </SheetSection>

      <SheetSection title={t('auditOrder')}>
        <View style={styles.segment} accessibilityRole="radiogroup">
          {[false, true].map((oldest) => {
            const selected = draft.oldestFirst === oldest;
            return <TouchableOpacity key={String(oldest)} onPress={() => set({ oldestFirst: oldest })} accessibilityRole="radio"
              accessibilityState={{ checked: selected }} style={[styles.segmentItem, selected && styles.segmentItemOn]}>
              <Text style={[styles.segmentText, selected && styles.segmentTextOn]}>{oldest ? t('auditOldestFirst') : t('auditNewestFirst')}</Text>
            </TouchableOpacity>;
          })}
        </View>
      </SheetSection>
    </BottomSheet>
  );
}

export function rangeKey(filters) {
  return filters.preset === 'custom' ? `custom:${filters.custom.from}:${filters.custom.to}` : filters.preset;
}

function DateField({ label, value, onChange }) {
  return <View style={styles.dateField}>
    <Text style={styles.dateLabel}>{label}</Text>
    <TextInput value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" placeholderTextColor={colors.textMuted}
      keyboardType="numbers-and-punctuation" maxLength={10} autoCorrect={false} accessibilityLabel={`${label}, YYYY-MM-DD`} style={styles.dateInput} />
  </View>;
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dates: { flexDirection: 'row', gap: 10, marginTop: 8 },
  dateField: { flex: 1, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 6 },
  dateLabel: { fontSize: typography.caption - 2, fontFamily: font.regular, color: colors.textSecondary },
  dateInput: { fontSize: typography.detail, fontFamily: font.medium, color: colors.textPrimary, paddingVertical: 2, minHeight: 32 },
  hint: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary, marginTop: 6 },
  error: { color: colors.alertInk },
  segment: { flexDirection: 'row', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 4 },
  segmentItem: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segmentItemOn: { backgroundColor: colors.primarySoft },
  segmentText: { fontSize: typography.caption, fontFamily: font.medium, color: colors.textSecondary },
  segmentTextOn: { color: colors.primary, fontFamily: font.semibold },
  reset: { minHeight: 52, justifyContent: 'center', paddingHorizontal: 6 },
  resetText: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.primary },
  applyWrap: { flex: 1 },
});
