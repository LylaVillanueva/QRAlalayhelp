// Activity Log for officials. Loads every record for the chosen date range
// (page by page, never just the newest 200), filters the complete set on the
// phone, and exports exactly what is counted on screen.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import BrandHeader from '../../components/BrandHeader';
import TabBar from '../../components/tabs/OfficialTabButtons';
import IncidentLogModal from '../../components/modals/IncidentLogModal';
import AuditFilterSheet, { rangeKey } from '../../components/audit/AuditFilterSheet';
import AuditExportSheet from '../../components/audit/AuditExportSheet';
import { EmptyState } from '../../components/CaseParts';
import { SearchField } from '../../components/ListParts';
import { AUDIT_CATEGORY_BY_KEY, AUDIT_ROLES } from '../../constants/auditTypes';
import { colors, font, radius, spacing, typography } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { useAppData } from '../../contexts/AppDataContext';
import { api } from '../../services/api';
import { AppAlert } from '../../services/dialog';
import { cleanupAuditExports, shareAuditExport } from '../../services/auditExport';
import {
  DEFAULT_AUDIT_FILTERS, activeFilterCount, categoryLabel, dateRangeFor, entryActor, entryOutcome, entryRoleLabel, entryTitle,
  fetchAllAuditRows, filterAuditEntries, formatDate, formatTime, toAuditEntry,
} from '../../utils/auditLog';

const PRESET_LABEL_KEYS = { today: 'auditToday', last7: 'auditLast7', last30: 'auditLast30', all: 'auditAllTime', custom: 'auditCustom' };

async function loadEntries(range) {
  const rows = await fetchAllAuditRows((page) => api.listAuditHistoryPage(page), { from: range.from, to: range.to });
  return rows.map(toAuditEntry);
}

export default function AuditLogScreen({ navigation }) {
  const { t, languageKey } = useAccessibilitySettings();
  const { account } = useAppData();
  const locale = languageKey === 'fil' ? 'fil-PH' : 'en-PH';
  const [filters, setFilters] = useState(DEFAULT_AUDIT_FILTERS);
  const [data, setData] = useState({ status: 'loading', entries: [], key: null, error: null });
  const [all, setAll] = useState({ status: 'idle', entries: [] });
  const [sheet, setSheet] = useState(null); // 'filters' | 'export' | null
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState(null);
  const loadId = useRef(0);

  useEffect(() => { cleanupAuditExports(); }, []);

  const currentKey = rangeKey(filters);
  const load = useCallback(async () => {
    const id = ++loadId.current;
    setData((current) => ({ ...current, status: 'loading', error: null }));
    try {
      const entries = await loadEntries(dateRangeFor(filters.preset, filters.custom));
      if (id === loadId.current) setData({ status: 'ready', entries, key: currentKey, error: null });
    } catch (error) {
      if (id === loadId.current) setData({ status: 'error', entries: [], key: null, error: error?.message || t('pleaseTryAgain') });
    }
  }, [currentKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  const visible = useMemo(() => (data.status === 'ready' ? filterAuditEntries(data.entries, filters, t) : []), [data, filters, t]);
  const filterCount = activeFilterCount(filters);

  const rangeLabel = (f = filters) => (f.preset === 'custom' ? `${f.custom.from} – ${f.custom.to}` : t(PRESET_LABEL_KEYS[f.preset]));
  const filterSummary = useMemo(() => {
    const parts = [rangeLabel()];
    if (filters.categories.length) parts.push(filters.categories.map((key) => categoryLabel(key, t)).join(', '));
    if (filters.roles.length) parts.push(filters.roles.map((key) => t(AUDIT_ROLES.find((role) => role.key === key)?.labelKey || 'auditRoleSystem')).join(', '));
    if (filters.actorId) parts.push(data.entries.find((entry) => entry.actorId === filters.actorId)?.actorName || t('auditUnnamed'));
    if (filters.query.trim()) parts.push(`“${filters.query.trim()}”`);
    parts.push(filters.oldestFirst ? t('auditOldestFirst') : t('auditNewestFirst'));
    return parts.join(' · ');
  }, [filters, data.entries, t]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadAll = useCallback(async () => {
    setAll({ status: 'loading', entries: [] });
    try {
      const entries = await loadEntries({ from: null, to: null });
      setAll({ status: 'ready', entries: entries.sort((a, b) => b.createdAt - a.createdAt || String(b.id).localeCompare(String(a.id))) });
    } catch {
      setAll({ status: 'error', entries: [] });
    }
  }, []);

  const runExport = async ({ format, scope }) => {
    if (exporting) return;
    const entries = scope === 'all' ? all.entries : visible;
    if (scope === 'all' && all.status !== 'ready') return;
    setExporting(true);
    const closeProgress = AppAlert.progress(t('auditPreparing'), t('auditPreparingBody', { count: entries.length }));
    try {
      await shareAuditExport({
        format, entries, t,
        meta: {
          locale, generatedAt: Date.now(), barangayName: account?.barangayName || 'Barangay 206',
          generatedBy: account?.fullName || account?.name || t('roleOfficial'), generatedByRole: t('roleOfficial'),
          rangeLabel: scope === 'all' ? t('auditAllTime') : rangeLabel(),
          filtersLabel: scope === 'all' ? t('auditNoFilters') : filterSummary,
        },
      });
      closeProgress();
      setSheet(null);
    } catch (error) {
      closeProgress();
      AppAlert.error(t('auditExportFailed'), `${t('auditExportFailedBody')}${error?.message ? `\n\n${error.message}` : ''}`);
    } finally {
      setExporting(false);
    }
  };

  const renderItem = ({ item, index }) => {
    const category = AUDIT_CATEGORY_BY_KEY[item.category] || AUDIT_CATEGORY_BY_KEY.system;
    const day = formatDate(item.createdAt, locale);
    const showDay = index === 0 || formatDate(visible[index - 1].createdAt, locale) !== day;
    const title = entryTitle(item, t);
    return <View>
      {showDay ? <Text style={styles.day} accessibilityRole="header">{day}</Text> : null}
      <TouchableOpacity style={styles.card} onPress={() => setSelected(item)} activeOpacity={0.85} accessibilityRole="button"
        accessibilityLabel={[categoryLabel(item.category, t), title, item.subject, entryActor(item, t), formatTime(item.createdAt, locale)].filter(Boolean).join(', ')}>
        <View style={[styles.icon, { backgroundColor: category.tone.soft }]}>
          <FontAwesome5 name={category.icon} size={18} color={category.tone.accent} solid />
        </View>
        <View style={styles.cardText}>
          <View style={styles.cardTop}>
            <Text style={[styles.cat, { color: category.tone.ink }]}>{categoryLabel(item.category, t)}</Text>
            <Text style={styles.time}>{formatTime(item.createdAt, locale)}</Text>
          </View>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.meta}>{[item.subject, `${entryActor(item, t)}${item.actorName ? `, ${entryRoleLabel(item, t)}` : ''}`].filter(Boolean).join(' · ')}</Text>
        </View>
      </TouchableOpacity>
    </View>;
  };

  const chips = [rangeLabel(), ...filters.categories.map((key) => categoryLabel(key, t)),
    ...filters.roles.map((key) => t(AUDIT_ROLES.find((role) => role.key === key)?.labelKey || 'auditRoleSystem'))];

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('activityLog')} subtitle={t('activityLogSubtitle')}
        onBack={() => (navigation.canGoBack() ? navigation.goBack() : navigation.navigate('AlertScreen'))}
        actions={[{ icon: 'download', label: t('auditExport'), onPress: () => setSheet('export') }]} />
      <View style={styles.controls}>
        <View style={styles.searchRow}>
          <View style={styles.searchWrap}>
            <SearchField value={filters.query} onChangeText={(query) => setFilters((f) => ({ ...f, query }))} placeholder={t('searchActivity')} />
          </View>
          <TouchableOpacity style={styles.filterButton} onPress={() => setSheet('filters')} accessibilityRole="button"
            accessibilityLabel={filterCount ? t('auditFiltersActiveA11y', { count: filterCount }) : t('auditFilterTitle')}>
            <FontAwesome5 name="sliders-h" size={18} color={colors.onPrimary} />
            {filterCount ? <View style={styles.badge}><Text style={styles.badgeText}>{filterCount}</Text></View> : null}
          </TouchableOpacity>
        </View>
        <View style={styles.chipRow}>
          {chips.map((label, index) => <View key={`${label}-${index}`} style={[styles.chip, index === 0 && styles.chipRange]}>
            <Text style={[styles.chipText, index === 0 && styles.chipRangeText]}>{label}</Text>
          </View>)}
          {filterCount || filters.query ? (
            <TouchableOpacity onPress={() => setFilters(DEFAULT_AUDIT_FILTERS)} accessibilityRole="button" style={styles.resetLink}>
              <Text style={styles.resetText}>{t('auditReset')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {data.status === 'ready' ? (
          <View style={styles.countRow} accessibilityLiveRegion="polite">
            <Text style={styles.count}>{t('auditMatchingCount', { count: visible.length })}</Text>
            <Text style={styles.count}>{filters.oldestFirst ? t('auditOldestFirst') : t('auditNewestFirst')}</Text>
          </View>
        ) : null}
      </View>

      {data.status === 'loading' ? (
        <View style={styles.center}><ActivityIndicator color={colors.primary} size="large" /><Text style={styles.count}>{t('auditLoading')}</Text></View>
      ) : data.status === 'error' ? (
        <View style={styles.listPad}>
          <EmptyState icon="exclamation-circle" title={t('auditLoadFailed')} body={data.error} />
          <TouchableOpacity onPress={load} style={styles.retry} accessibilityRole="button"><Text style={styles.retryText}>{t('tryAgain')}</Text></TouchableOpacity>
        </View>
      ) : (
        <FlatList data={visible} keyExtractor={(item) => String(item.id)} renderItem={renderItem}
          contentContainerStyle={styles.listPad} initialNumToRender={20} windowSize={10}
          ListEmptyComponent={<EmptyState icon="clipboard-list" title={t('noActivityFound')} body={t('noActivityFoundBody')} />} />
      )}

      <AuditFilterSheet visible={sheet === 'filters'} filters={filters} entries={data.entries} loadedRangeKey={data.key}
        onClose={() => setSheet(null)} onApply={(next) => { setFilters(next); setSheet(null); }} />
      <AuditExportSheet visible={sheet === 'export'} filteredCount={visible.length} filterSummary={filterSummary}
        all={all} onLoadAll={loadAll} exporting={exporting} onExport={runExport} onClose={() => setSheet(null)} />
      <IncidentLogModal visible={!!selected} log={selected ? {
        title: entryTitle(selected, t), date: formatDate(selected.createdAt, locale), time: formatTime(selected.createdAt, locale),
        actor: entryActor(selected, t), actorRole: entryRoleLabel(selected, t), subject: selected.subject || '—', detail: entryOutcome(selected, t),
      } : null} onClose={() => setSelected(null)} />
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  controls: { paddingHorizontal: spacing.screen - 4, paddingTop: 4 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchWrap: { flex: 1 },
  filterButton: { width: 54, height: 54, borderRadius: 14, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -6, right: -6, minWidth: 22, height: 22, borderRadius: 11, backgroundColor: colors.warning,
    borderWidth: 2, borderColor: colors.background, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  badgeText: { fontSize: 11, fontFamily: font.bold, color: colors.navy },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10, alignItems: 'center' },
  chip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipRange: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft },
  chipText: { fontSize: typography.caption - 1, fontFamily: font.medium, color: colors.textPrimary },
  chipRangeText: { color: colors.primary, fontFamily: font.semibold },
  resetLink: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 4 },
  resetText: { fontSize: typography.caption - 1, fontFamily: font.semibold, color: colors.primary, textDecorationLine: 'underline' },
  countRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 8, marginHorizontal: 2 },
  count: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  listPad: { paddingHorizontal: spacing.screen - 4, paddingTop: 10, paddingBottom: 20 },
  day: { fontSize: typography.caption, fontFamily: font.semibold, color: colors.textSecondary, marginTop: 6, marginBottom: 8, marginLeft: 2 },
  card: { flexDirection: 'row', gap: 12, backgroundColor: colors.surface, borderRadius: 18, padding: 14, marginBottom: 10 },
  icon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, minWidth: 0 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  cat: { flexShrink: 1, fontSize: typography.caption - 2, fontFamily: font.semibold },
  time: { fontSize: typography.caption - 2, fontFamily: font.regular, color: colors.textSecondary },
  title: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  meta: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  retry: { alignSelf: 'center', minHeight: 48, justifyContent: 'center', paddingHorizontal: 20, marginTop: 8, borderRadius: radius.md, backgroundColor: colors.primary },
  retryText: { color: colors.onPrimary, fontFamily: font.semibold, fontSize: typography.detail },
});
