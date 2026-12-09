// Export choices for the Activity Log: PDF or CSV, and either the filtered
// results on screen or every record the official may see. The record count
// shown is the exact number that will be exported.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../AppText';
import BottomSheet from '../dialogs/BottomSheet';
import { DialogButton } from '../dialogs/DialogFrame';
import { brandTones, colors, font, typography } from '../../constants/theme';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';

export default function AuditExportSheet({ visible, filteredCount, filterSummary, all, onLoadAll, exporting, onExport, onClose }) {
  const { t } = useAccessibilitySettings();
  const [format, setFormat] = useState('pdf');
  const [scope, setScope] = useState('filtered');
  useEffect(() => { if (visible) { setScope('filtered'); } }, [visible]);
  useEffect(() => { if (visible && scope === 'all' && all.status === 'idle') onLoadAll(); }, [visible, scope, all.status, onLoadAll]);

  const allReady = all.status === 'ready';
  const canExport = !exporting && (scope === 'filtered' || allReady);
  const allHint = all.status === 'loading' ? t('auditCounting') : all.status === 'error' ? t('auditCountFailed')
    : allReady ? t('auditRecordsCount', { count: all.entries.length }) : t('auditEverythingYouCanSee');

  return (
    <BottomSheet visible={visible} title={t('auditExportSheetTitle')} onClose={onClose} locked={exporting}
      footer={<View style={styles.footerCol}>
        <DialogButton label={exporting ? t('auditPreparing') : format === 'pdf' ? t('auditCreatePdf') : t('auditCreateCsv')}
          busy={exporting} disabled={!canExport} onPress={() => onExport({ format, scope })} />
        <Text style={styles.footerHint}>{t('auditShareHint')}</Text>
      </View>}>
      <View>
        <Text style={styles.label} accessibilityRole="header">{t('auditFormat')}</Text>
        <View style={styles.formats} accessibilityRole="radiogroup">
          <FormatCard selected={format === 'pdf'} onPress={() => setFormat('pdf')} icon="file-alt" tone={brandTones.blue}
            title="PDF" body={t('auditPdfHint')} />
          <FormatCard selected={format === 'csv'} onPress={() => setFormat('csv')} icon="table" tone={brandTones.green}
            title="CSV" body={t('auditCsvHint')} />
        </View>
      </View>
      <View>
        <Text style={styles.label} accessibilityRole="header">{t('auditInclude')}</Text>
        <View style={styles.scopeCard} accessibilityRole="radiogroup">
          <ScopeRow selected={scope === 'filtered'} onPress={() => setScope('filtered')} title={t('auditFilteredResults')}
            hint={`${t('auditRecordsCount', { count: filteredCount })} · ${filterSummary}`} />
          <View style={styles.divider} />
          <ScopeRow selected={scope === 'all'} onPress={() => setScope('all')} title={t('auditAllActivity')} hint={allHint}
            busy={scope === 'all' && all.status === 'loading'} />
          {scope === 'all' && all.status === 'error' ? (
            <TouchableOpacity onPress={onLoadAll} style={styles.retry} accessibilityRole="button">
              <Text style={styles.retryText}>{t('tryAgain')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      <View style={styles.notice} accessible accessibilityLabel={`${t('auditConfidentialTitle')}. ${t('auditConfidentialBody')}`}>
        <FontAwesome5 name="lock" size={18} color={colors.warningInk} />
        <Text style={styles.noticeText}><Text style={styles.noticeBold}>{t('auditConfidentialTitle')}</Text> {t('auditConfidentialBody')}</Text>
      </View>
    </BottomSheet>
  );
}

function FormatCard({ selected, onPress, icon, tone, title, body }) {
  return <TouchableOpacity onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${title}, ${body}`}
    style={[styles.format, selected && { borderColor: colors.brand, backgroundColor: brandTones.blue.soft }]} activeOpacity={0.85}>
    <View style={[styles.formatIcon, { backgroundColor: selected ? colors.surface : tone.soft }]}>
      <FontAwesome5 name={icon} size={18} color={tone.accent} />
    </View>
    <Text style={styles.formatTitle}>{title}</Text>
    <Text style={styles.formatBody}>{body}</Text>
  </TouchableOpacity>;
}

function ScopeRow({ selected, onPress, title, hint, busy }) {
  return <TouchableOpacity onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={`${title}, ${hint}`}
    style={styles.scopeRow} activeOpacity={0.85}>
    <View style={[styles.radio, selected && styles.radioOn]} />
    <View style={styles.scopeText}>
      <Text style={styles.scopeTitle}>{title}</Text>
      <Text style={styles.scopeHint}>{hint}</Text>
    </View>
    {busy ? <ActivityIndicator color={colors.primary} /> : null}
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  label: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 8 },
  formats: { flexDirection: 'row', gap: 10 },
  format: { flex: 1, padding: 14, borderRadius: 18, borderWidth: 2, borderColor: 'transparent', backgroundColor: colors.surface },
  formatIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  formatTitle: { fontSize: typography.detail, fontFamily: font.bold, color: colors.textPrimary },
  formatBody: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  scopeCard: { backgroundColor: colors.surface, borderRadius: 18, overflow: 'hidden' },
  scopeRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.borderStrong },
  radioOn: { borderWidth: 7, borderColor: colors.brand },
  scopeText: { flex: 1 },
  scopeTitle: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },
  scopeHint: { fontSize: typography.caption - 1, fontFamily: font.regular, color: colors.textSecondary },
  divider: { height: 1, backgroundColor: colors.border, marginHorizontal: 16 },
  retry: { alignSelf: 'flex-start', marginLeft: 50, marginBottom: 10, minHeight: 40, justifyContent: 'center' },
  retryText: { color: colors.primary, fontFamily: font.semibold, fontSize: typography.caption },
  notice: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', backgroundColor: colors.warningSoft, borderRadius: 16, padding: 14 },
  noticeText: { flex: 1, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.warningInk },
  noticeBold: { fontFamily: font.bold, color: colors.warningInk },
  footerCol: { flex: 1, gap: 6 },
  footerHint: { fontSize: typography.caption - 2, fontFamily: font.regular, color: colors.textSecondary, textAlign: 'center' },
});
