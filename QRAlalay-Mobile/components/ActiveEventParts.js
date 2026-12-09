// Shared Digital Bayanihan building blocks for the Active Event / Request
// Details screens across Barangay Official, Barangay Responder, and Guardian.
// Keeps visual hierarchy, spacing, typography, accessibility semantics, and
// touch targets (>= 48dp) consistent without introducing decorative clutter.
import React, { useState } from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import Avatar from './Avatar';
import { ActionButton, Card, Chip, TONES } from './CaseParts';
import { colors, font, radius, shadow, spacing, typography } from '../constants/theme';
import { AppAlert } from '../services/dialog';

const LONG_NOTE_THRESHOLD = 140;

// Pure age helper used only when an authorized birthDate is already present on
// the resident record returned by the backend. Never fabricates values.
export function computeAge(birthDate, now = new Date()) {
  if (typeof birthDate !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(birthDate.trim())) return null;
  const [year, month, day] = birthDate.trim().slice(0, 10).split('-').map(Number);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let age = now.getFullYear() - year;
  const monthDiff = (now.getMonth() + 1) - month;
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < day)) age -= 1;
  if (age < 0 || age > 125) return null;
  return age;
}

export function confirmAndCallPhone({ phone, label, t }) {
  const clean = String(phone || '').replace(/[^+\d]/g, '');
  if (!clean) return;
  AppAlert.alert(
    t('callLabelQuestion', { label }),
    t('aboutToCallNumber', { phone }),
    [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('call'),
        onPress: async () => {
          const url = `tel:${clean}`;
          try {
            const supported = await Linking.canOpenURL(url);
            if (supported) await Linking.openURL(url);
            else AppAlert.error(t('unableToCall'), t('deviceCannotCall', { label }));
          } catch {
            AppAlert.error(t('unableToCall'), t('dialManually'));
          }
        },
      },
    ],
  );
}

export function EventSectionLabel({ title, trailing }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      {trailing ? <Text style={styles.sectionTrailing}>{trailing}</Text> : null}
    </View>
  );
}

// Compact Recipient Summary: photo, name, category (+ authorized age), request
// timestamp, one integrated Case Status chip, and View profile link.
export function RecipientSummary({ alert, age, categoryLabel, statusLabel, statusTone = 'neutral', onViewProfile, t }) {
  const metaParts = [categoryLabel, age != null ? t('ageYearsShort', { age }) : null].filter(Boolean);
  return (
    <Card style={styles.summaryCard}>
      <View style={styles.summaryTop}>
        <Avatar uri={alert.residentPhotoUrl} name={alert.residentName} style={styles.avatar} />
        <View style={styles.summaryCopy}>
          <View style={styles.summaryTitleRow}>
            <Text style={styles.residentName} accessibilityRole="header">{alert.residentName}</Text>
            <Chip label={statusLabel} tone={statusTone} />
          </View>
          {metaParts.length > 0 ? <Text style={styles.metaText}>{metaParts.join(' · ')}</Text> : null}
          {alert.scannedAt ? (
            <View style={styles.timeRow}>
              <FontAwesome5 name="clock" size={11} color={colors.textSecondary} />
              <Text style={styles.timeText}>{t('requestedAtTime', { time: alert.scannedAt })}</Text>
            </View>
          ) : null}
        </View>
      </View>
      {onViewProfile ? (
        <TouchableOpacity
          style={styles.profileLink}
          onPress={onViewProfile}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={t('residentInfoFor', { name: alert.residentName })}
        >
          <FontAwesome5 name="id-card" size={14} color={colors.primary} />
          <Text style={styles.profileLinkText}>{t('viewProfile')}</Text>
          <View style={{ flex: 1 }} />
          <FontAwesome5 name="chevron-right" size={12} color={colors.primary} />
        </TouchableOpacity>
      ) : null}
    </Card>
  );
}

// Calm semantic banner shown only for urgent attention states or concise
// closed/withdrawn summaries. Always combines icon + text (never color alone).
export function AttentionBanner({ tone = 'info', icon = 'info-circle', title, body }) {
  const paletteTone = TONES[tone] || TONES.info;
  return (
    <View style={[styles.banner, { backgroundColor: paletteTone.bg }]} accessibilityRole="alert">
      <FontAwesome5 name={icon} size={16} color={paletteTone.ink} solid style={styles.bannerIcon} />
      <View style={styles.bannerBodyWrap}>
        <Text style={[styles.bannerTitle, { color: paletteTone.ink }]}>{title}</Text>
        {body ? <Text style={styles.bannerBody}>{body}</Text> : null}
      </View>
    </View>
  );
}

// Compact Assistance Request info: bystander's note (expandable when long so
// essential content is never permanently truncated) and repeat-request count.
// Does NOT repeat Recipient identity, address, landmark, or event status.
export function AssistanceNoteSection({ note, reportCount = 1, t }) {
  const cleanNote = typeof note === 'string' ? note.trim() : '';
  const isLong = cleanNote.length > LONG_NOTE_THRESHOLD;
  const [expanded, setExpanded] = useState(false);

  return (
    <Card style={styles.noteCard}>
      <Text style={styles.cardHeading} accessibilityRole="header">{t('assistanceRequestInfo')}</Text>
      {cleanNote ? (
        <View style={styles.noteWrap}>
          <Text style={styles.noteQuote} numberOfLines={isLong && !expanded ? 3 : undefined}>
            “{cleanNote}”
          </Text>
          {isLong ? (
            <TouchableOpacity
              style={styles.expandLink}
              onPress={() => setExpanded((value) => !value)}
              accessibilityRole="button"
              accessibilityState={{ expanded }}
            >
              <Text style={styles.expandLinkText}>{expanded ? t('showLess') : t('readMore')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <Text style={styles.emptyMeta}>{t('noBystanderNote')}</Text>
      )}
      <View style={styles.requestMetaRow}>
        <FontAwesome5 name="qrcode" size={12} color={colors.textSecondary} />
        <Text style={styles.metaText}>{t('requestedHelpByQr')}</Text>
      </View>
      {reportCount > 1 ? (
        <View style={styles.requestMetaRow}>
          <FontAwesome5 name="layer-group" size={12} color={colors.warningInk} />
          <Text style={styles.repeatText}>{t('separateReportsCount', { count: reportCount })}</Text>
        </View>
      ) : null}
    </Card>
  );
}

// Compact row inside the unified Response Team card (avoids oversized nested
// profile cards while keeping each person's distinct role status crystal clear).
export function TeamMemberRow({
  icon,
  avatar,
  roleLabel,
  name,
  statusText,
  statusTone = 'neutral',
  note,
  actions = [],
  first = false,
}) {
  const tonePalette = TONES[statusTone] || TONES.neutral;
  const visibleActions = actions.filter(Boolean);
  return (
    <View style={[styles.teamRow, !first && styles.rowDivider]}>
      <View style={styles.teamMain} accessible accessibilityLabel={[roleLabel, name, statusText].filter(Boolean).join(', ')}>
        {avatar || (
          <View style={styles.teamIcon}>
            <FontAwesome5 name={icon} size={14} color={colors.primary} solid />
          </View>
        )}
        <View style={styles.teamCopy}>
          <Text style={styles.roleKicker}>{roleLabel}</Text>
          <Text style={styles.personName}>{name}</Text>
          {statusText ? (
            <View style={styles.inlineStatus}>
              <View style={[styles.statusDot, { backgroundColor: tonePalette.dot }]} />
              <Text style={[styles.statusText, { color: statusTone === 'neutral' ? colors.textSecondary : tonePalette.ink }]}>
                {statusText}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {note ? <Text style={styles.rowNote}>{note}</Text> : null}
      {visibleActions.length > 0 ? (
        <View style={styles.rowActions}>
          {visibleActions.map((action) => (
            <ActionButton
              key={action.label}
              label={action.label}
              icon={action.icon}
              variant={action.variant || 'secondary'}
              onPress={action.onPress}
              disabled={action.disabled}
              compact
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

// Clear observation row separating Safety Observation status from Case Status.
export function ObservationSummaryRow({ roleLabel, name, statusLabel, tone = 'neutral', detail, first = false }) {
  return (
    <View style={[styles.obsRow, !first && styles.rowDivider]} accessible accessibilityLabel={[roleLabel, name, statusLabel, detail].filter(Boolean).join(', ')}>
      <View style={styles.obsCopy}>
        <Text style={styles.obsLabel}>{roleLabel}</Text>
        {name ? <Text style={styles.metaText}>{name}</Text> : null}
        {detail ? <Text style={styles.metaText}>{detail}</Text> : null}
      </View>
      <Chip label={statusLabel} tone={tone} />
    </View>
  );
}

// Persistent bottom role-specific action bar placed outside the ScrollView so
// it never overlaps scrollable content and remains easy to reach one-handed.
export function PrimaryActionBar({ helperText, primary, secondary, children }) {
  if (!primary && !secondary && !children) return null;
  return (
    <View style={styles.actionBar}>
      {helperText ? <Text style={styles.actionHelper}>{helperText}</Text> : null}
      {children || (
        <View style={styles.actionBarRow}>
          {secondary ? (
            <ActionButton
              label={secondary.label}
              icon={secondary.icon}
              variant={secondary.variant || 'secondary'}
              onPress={secondary.onPress}
              disabled={secondary.disabled}
              style={primary ? styles.actionSecondary : { flex: 1 }}
            />
          ) : null}
          {primary ? (
            <ActionButton
              label={primary.label}
              icon={primary.icon}
              variant={primary.variant || 'primary'}
              onPress={primary.onPress}
              disabled={primary.disabled}
              style={secondary ? styles.actionPrimaryPaired : { flex: 1 }}
            />
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4, paddingHorizontal: 2 },
  sectionTitle: { fontSize: typography.caption, fontFamily: font.semibold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
  sectionTrailing: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },

  summaryCard: { padding: 14, gap: 10 },
  summaryTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatar: { width: 56, height: 56 },
  summaryCopy: { flex: 1, gap: 3 },
  summaryTitleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  residentName: { flexShrink: 1, fontSize: typography.body + 1, lineHeight: 24, fontFamily: font.semibold, color: colors.textPrimary },
  metaText: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary, flexShrink: 1 },
  timeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1 },
  timeText: { fontSize: typography.caption - 1, lineHeight: 18, fontFamily: font.regular, color: colors.textSecondary, flexShrink: 1 },
  profileLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  profileLinkText: { fontSize: typography.caption, fontFamily: font.semibold, color: colors.primary },

  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 12 },
  bannerIcon: { marginTop: 2 },
  bannerBodyWrap: { flex: 1, gap: 2 },
  bannerTitle: { fontSize: typography.detail, lineHeight: 22, fontFamily: font.semibold },
  bannerBody: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textPrimary },

  noteCard: { padding: 14, gap: 8 },
  cardHeading: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  noteWrap: { gap: 4 },
  noteQuote: { fontSize: typography.detail, lineHeight: 23, fontFamily: font.regular, color: colors.textPrimary },
  expandLink: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingRight: 12 },
  expandLinkText: { fontSize: typography.caption, fontFamily: font.semibold, color: colors.primary },
  emptyMeta: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary },
  requestMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  repeatText: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.medium, color: colors.warningInk, flexShrink: 1 },

  rowDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  teamRow: { paddingVertical: 10, gap: 8 },
  teamMain: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  teamIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  teamCopy: { flex: 1, gap: 2 },
  roleKicker: { fontSize: typography.caption - 2, fontFamily: font.semibold, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.3 },
  personName: { fontSize: typography.detail, lineHeight: 22, fontFamily: font.semibold, color: colors.textPrimary },
  inlineStatus: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontSize: typography.caption, lineHeight: 19, fontFamily: font.medium, flexShrink: 1 },
  rowNote: { fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textSecondary, marginLeft: 50 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: 50 },

  obsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 10, flexWrap: 'wrap' },
  obsCopy: { flex: 1, minWidth: 150, gap: 2 },
  obsLabel: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },

  actionBar: {
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
    paddingHorizontal: spacing.screen - 4,
    paddingVertical: 10,
    gap: 6,
    ...shadow.soft,
  },
  actionHelper: { fontSize: typography.caption - 1, lineHeight: 18, fontFamily: font.regular, color: colors.textSecondary, textAlign: 'center' },
  actionBarRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actionSecondary: { flex: 1 },
  actionPrimaryPaired: { flex: 1.5 },
});
