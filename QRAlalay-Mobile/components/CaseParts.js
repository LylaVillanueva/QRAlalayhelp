// "Less text, more care" building blocks shared by the dashboards, request
// details, reports and inbox. Status is always a word next to a colour or
// icon, never colour alone; every tappable row is at least 48dp tall.
import React, { useState } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import Avatar from './Avatar';
import { brandTones, colors, font, radius, shadow, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { incidentLocationSummary } from '../utils/models';

export const TONES = {
  danger: { ink: colors.alertInk, bg: colors.alertSoft, dot: colors.alert },
  pending: { ink: colors.warningInk, bg: colors.warningSoft, dot: colors.warning },
  success: { ink: colors.successInk, bg: colors.successSoft, dot: colors.successBase },
  info: { ink: colors.primary, bg: colors.primarySoft, dot: colors.brand },
  neutral: { ink: colors.textSecondary, bg: '#EEF2F4', dot: colors.borderStrong },
};

// Case stage → tone. Uses the existing stage keys only.
export function stageTone(status) {
  if (status === 'closed') return 'success';
  if (status === 'pending') return 'pending';
  return 'danger'; // open (new request) and escalated need attention
}

// Safety observation → tone and short label.
export function observationTone(value) {
  if (value === 'Safe') return 'success';
  if (value === 'Not Safe') return 'danger';
  return 'neutral';
}

export function Chip({ label, tone = 'neutral', icon, style }) {
  const t = TONES[tone] || TONES.neutral;
  return <View style={[styles.chip, { backgroundColor: t.bg }, style]} accessible accessibilityLabel={label}>
    {icon ? <FontAwesome5 name={icon} size={12} color={t.ink} solid /> : <View style={[styles.dot, { backgroundColor: t.dot }]} />}
    <Text style={[styles.chipText, { color: t.ink }]}>{label}</Text>
  </View>;
}

export function Card({ children, style }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionHeader({ title, count, actionLabel, onAction }) {
  return <View style={styles.sectionRow}>
    <View style={styles.sectionTitleWrap}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      {count != null ? <View style={styles.count}><Text style={styles.countText}>{count}</Text></View> : null}
    </View>
    {actionLabel && onAction ? (
      <TouchableOpacity onPress={onAction} style={styles.sectionAction} accessibilityRole="button" accessibilityLabel={`${actionLabel}: ${title}`}>
        <Text style={styles.sectionActionText}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>;
}

// Compact, colourful summary: one pastel tile per real count, each with one
// icon, one large number and one short label. Tiles that lead somewhere are
// buttons. Three tiles stack icon / number / label; two sit side by side
// with the icon beside the number.
const TILE_TONES = { danger: brandTones.coral, pending: brandTones.yellow, info: brandTones.blue, success: brandTones.green };

export function StatStrip({ items }) {
  const wide = items.length <= 2;
  return <View style={styles.tiles}>
    {items.map((item) => {
      const tone = TILE_TONES[item.tone] || TILE_TONES.info;
      return <TouchableOpacity key={item.label} onPress={item.onPress} disabled={!item.onPress} activeOpacity={0.8}
        style={[styles.tile, wide && styles.tileWide, { backgroundColor: tone.soft }]}
        accessibilityRole={item.onPress ? 'button' : 'text'} accessibilityLabel={`${item.label}: ${item.count}`}>
        <View style={styles.tileIcon} accessible={false} importantForAccessibility="no-hide-descendants">
          <FontAwesome5 name={item.icon || 'circle'} size={16} color={tone.accent} solid />
        </View>
        <View style={wide ? styles.tileTextWide : null}>
          <Text style={styles.tileCount}>{item.count}</Text>
          <Text style={[styles.tileLabel, { color: tone.ink }]}>{item.label}</Text>
        </View>
      </TouchableOpacity>;
    })}
  </View>;
}

export function EmptyState({ icon = 'bell', title, body, style }) {
  return <View style={[styles.card, styles.empty, style]}>
    <FontAwesome5 name={icon} size={22} color={colors.primary} />
    <View style={{ flex: 1 }}>
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
    </View>
  </View>;
}

// Icon + text line (location, note). Text wraps; never truncated.
export function InfoLine({ icon, children, muted, accessibilityLabel }) {
  return <View style={styles.infoLine} accessible accessibilityLabel={accessibilityLabel}>
    <FontAwesome5 name={icon} size={15} color={muted ? colors.textSecondary : colors.primary} style={styles.infoIcon} solid />
    <Text style={[styles.infoText, muted && { color: colors.textSecondary }]}>{children}</Text>
  </View>;
}

export function ActionButton({ label, onPress, variant = 'primary', icon, disabled, style, accessibilityLabel, compact }) {
  const v = VARIANTS[variant] || VARIANTS.primary;
  return <TouchableOpacity onPress={onPress} disabled={disabled} activeOpacity={0.85}
    style={[styles.button, compact && styles.buttonCompact, { backgroundColor: v.bg }, v.border && { borderWidth: 1.5, borderColor: v.border }, disabled && styles.disabled, style]}
    accessibilityRole="button" accessibilityLabel={accessibilityLabel || label} accessibilityState={{ disabled: !!disabled }}>
    {icon ? <FontAwesome5 name={icon} size={compact ? 13 : 16} color={v.ink} solid /> : null}
    <Text style={[styles.buttonText, compact && styles.buttonTextCompact, { color: v.ink }]}>{label}</Text>
  </TouchableOpacity>;
}

const VARIANTS = {
  primary: { bg: colors.primary, ink: colors.onPrimary },
  secondary: { bg: colors.primarySoft, ink: colors.primary },
  danger: { bg: colors.alertInk, ink: colors.onPrimary },
  dangerOutline: { bg: colors.surface, ink: colors.alertInk, border: colors.alertBorder },
  success: { bg: colors.successSoft, ink: colors.successInk },
  dangerSoft: { bg: colors.alertSoft, ink: colors.alertInk },
};

// A section that opens on tap. No animation, so nothing moves unexpectedly.
export function Collapsible({ title, meta, defaultOpen = false, children, first }) {
  const [open, setOpen] = useState(defaultOpen);
  return <View style={!first && styles.collapsibleDivider}>
    <TouchableOpacity style={styles.collapsibleHead} onPress={() => setOpen((value) => !value)}
      accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={`${title}${meta != null ? `, ${meta}` : ''}`}>
      <Text style={styles.collapsibleTitle}>{title}</Text>
      {meta != null ? <Text style={styles.collapsibleMeta}>{meta}</Text> : null}
      <FontAwesome5 name={open ? 'chevron-up' : 'chevron-down'} size={13} color={colors.textSecondary} />
    </TouchableOpacity>
    {open ? <View style={styles.collapsibleBody}>{children}</View> : null}
  </View>;
}

export function Timeline({ items }) {
  const { t } = useAccessibilitySettings();
  if (!items.length) return <Text style={styles.emptyBody}>{t('noRecordedActivity')}</Text>;
  return <View>
    {items.map((item, index) => {
      const t = TONES[item.tone] || TONES.info;
      const last = index === items.length - 1;
      return <View key={item.id || index} style={styles.tlRow} accessible accessibilityLabel={`${item.title}${item.subtitle ? `, ${item.subtitle}` : ''}, ${item.time}`}>
        <View style={styles.tlRail}>
          <View style={[styles.tlDot, { backgroundColor: t.dot }]} />
          {!last ? <View style={styles.tlLine} /> : null}
        </View>
        <View style={styles.tlBody}>
          <Text style={styles.tlTitle}>{item.title}</Text>
          {item.subtitle ? <Text style={styles.tlSub}>{item.subtitle}</Text> : null}
        </View>
        <Text style={styles.tlTime}>{item.time}</Text>
      </View>;
    })}
  </View>;
}

// Compact assistance card used on the official dashboard and request lists:
// who, where, what stage, when, and the next action. `note` is one short
// line saying what happens next.
export function CaseCard({ alert, stageLabel, onPress, actionLabel, onAction, actionVariant = 'secondary', note }) {
  const { t } = useAccessibilitySettings();
  const location = incidentLocationSummary(alert, t);
  const hasLocation = !!alert.location || !!alert.locationHasCoordinates;
  return <TouchableOpacity style={[styles.card, styles.caseCard]} onPress={onPress} activeOpacity={0.85}
    accessibilityRole="button" accessibilityLabel={[alert.residentName, stageLabel, hasLocation ? location : t('locationNotShared'), alert.scannedAt, note].filter(Boolean).join(', ')}>
    <View style={styles.caseTop}>
      <Avatar uri={alert.residentPhotoUrl} name={alert.residentName} style={styles.caseAvatar} />
      <View style={{ flex: 1 }}>
        <Text style={styles.caseName}>{alert.residentName}</Text>
        {hasLocation ? <InfoLine icon="map-marker-alt" muted>{location}</InfoLine> : null}
      </View>
    </View>
    {note ? <Text style={styles.caseNote}>{note}</Text> : null}
    <View style={styles.caseBottom}>
      <Chip label={stageLabel} tone={stageTone(alert.status)} />
      <Text style={styles.caseTime}>{alert.scannedAt}</Text>
      <View style={{ flex: 1 }} />
      {actionLabel ? <ActionButton label={actionLabel} onPress={onAction || onPress} variant={actionVariant} compact /> : null}
    </View>
  </TouchableOpacity>;
}

// A tappable list row (history, activity, residents).
export function ListRow({ icon, iconTone = 'info', avatar, title, subtitle, trailing, onPress, first }) {
  const t = TONES[iconTone] || TONES.info;
  const Wrapper = onPress ? TouchableOpacity : View;
  return <Wrapper style={[styles.listRow, !first && styles.listDivider]} onPress={onPress} activeOpacity={0.8}
    accessibilityRole={onPress ? 'button' : undefined} accessible accessibilityLabel={[title, subtitle, trailing].filter(Boolean).join(', ')}>
    {avatar || (icon ? <View style={[styles.listIcon, { backgroundColor: t.bg }]}><FontAwesome5 name={icon} size={14} color={t.ink} solid /></View> : null)}
    <View style={{ flex: 1 }}>
      <Text style={styles.listTitle}>{title}</Text>
      {subtitle ? <Text style={styles.listSub}>{subtitle}</Text> : null}
    </View>
    {trailing ? <Text style={styles.listTrailing}>{trailing}</Text> : null}
    {onPress ? <FontAwesome5 name="chevron-right" size={12} color={colors.textMuted} /> : null}
  </Wrapper>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, ...shadow.card },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  chipText: { fontSize: typography.caption - 1, fontFamily: font.semibold },
  dot: { width: 8, height: 8, borderRadius: 4 },

  sectionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', marginTop: 20, marginBottom: 8, columnGap: 12 },
  sectionTitleWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  sectionTitle: { fontSize: typography.body, fontFamily: font.bold, color: colors.textPrimary, letterSpacing: -0.2 },
  count: { minWidth: 26, height: 24, borderRadius: 12, paddingHorizontal: 8, backgroundColor: '#EEF2F4', alignItems: 'center', justifyContent: 'center' },
  countText: { fontSize: typography.caption - 1, fontFamily: font.semibold, color: colors.textSecondary },
  sectionAction: { minHeight: 48, justifyContent: 'center', paddingLeft: 8 },
  sectionActionText: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.primary },

  tiles: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  tile: { flex: 1, borderRadius: 18, paddingVertical: 10, paddingHorizontal: 12, minHeight: 64 },
  tileWide: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tileTextWide: { flex: 1 },
  tileIcon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  tileCount: { fontSize: 26, lineHeight: 32, fontFamily: font.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'], marginTop: 2 },
  tileLabel: { fontSize: typography.caption - 1, lineHeight: 18, fontFamily: font.semibold },

  empty: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  emptyTitle: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  emptyBody: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary, marginTop: 2 },

  infoLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 4 },
  infoIcon: { marginTop: 3, width: 16, textAlign: 'center' },
  infoText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },

  button: { minHeight: 52, borderRadius: radius.md + 2, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonCompact: { minHeight: 48, paddingHorizontal: 14 },
  buttonText: { fontSize: typography.detail, fontFamily: font.semibold, textAlign: 'center' },
  buttonTextCompact: { fontSize: typography.caption },
  disabled: { opacity: 0.5 },

  collapsibleDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  collapsibleHead: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  collapsibleTitle: { flex: 1, fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  collapsibleMeta: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  collapsibleBody: { paddingBottom: 12 },

  tlRow: { flexDirection: 'row', gap: 12 },
  tlRail: { width: 12, alignItems: 'center' },
  tlDot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  tlLine: { flex: 1, width: 2, backgroundColor: colors.border, marginVertical: 2 },
  tlBody: { flex: 1, paddingBottom: 12 },
  tlTitle: { fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
  tlSub: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  tlTime: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },

  caseCard: { padding: 14, gap: 10, marginBottom: 10 },
  caseTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  caseAvatar: { width: 48, height: 48 },
  caseName: { fontSize: typography.body - 1, lineHeight: 23, fontFamily: font.semibold, color: colors.textPrimary },
  caseBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  caseNote: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium, color: colors.textPrimary },
  caseTime: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },

  listRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  listDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  listIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  listTitle: { fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
  listSub: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  listTrailing: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
});
