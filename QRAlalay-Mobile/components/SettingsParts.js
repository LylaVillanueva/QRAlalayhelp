// Shared pieces of the three Settings screens: who is signed in, the
// accessibility/about groups every role has, and the log-out button.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';
import Avatar from './Avatar';
import { Card, ActionButton, Chip } from './CaseParts';
import { Section, Divider, LinkRow } from './ui';
import { colors, font, typography } from '../constants/theme';
import { useAccessibilitySettings, FONT_SCALES, FONT_FAMILIES, LANGUAGES } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';

export function AccountHeader({ name, roleLabel, barangayName, photoUrl, onChangePhoto }) {
  return <Card style={styles.header}>
    <Avatar uri={photoUrl} name={name} style={styles.photo} onChangePress={onChangePhoto} />
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={styles.name} accessibilityRole="header">{name}</Text>
      <Chip label={roleLabel} tone="info" />
      {barangayName ? <Text style={styles.meta}>{barangayName}</Text> : null}
    </View>
  </Card>;
}

export function AccessibilityGroup({ navigation }) {
  const { fontScaleKey, fontFamilyKey, languageKey, t } = useAccessibilitySettings();
  const option = (list, key) => {
    const item = list.find((entry) => entry.key === key);
    return item ? t(item.labelKey) : undefined;
  };
  return <Section compact title={t('accessibility')}>
    <LinkRow compact icon="language" label={t('language')} value={option(LANGUAGES, languageKey)} onPress={() => navigation.navigate('AccessibilityOptions', { type: 'language' })} />
    <Divider />
    <LinkRow compact icon="font" label={t('font')} value={option(FONT_FAMILIES, fontFamilyKey)} onPress={() => navigation.navigate('AccessibilityOptions', { type: 'fontFamily' })} />
    <Divider />
    <LinkRow compact icon="text-height" label={t('fontSize')} value={option(FONT_SCALES, fontScaleKey)} onPress={() => navigation.navigate('AccessibilityOptions', { type: 'fontSize' })} />
  </Section>;
}

export function AboutGroup({ navigation }) {
  const { t } = useAccessibilitySettings();
  return <Section compact title={t('about')}>
    <LinkRow compact icon="check-circle" label={t('appVersion')} value="1.0" />
    <Divider />
    <LinkRow compact icon="info-circle" label={t('aboutQrAlalay')} onPress={() => navigation.navigate('Legal', { type: 'about' })} />
    <Divider />
    <LinkRow compact icon="file-contract" label={t('termsOfService')} onPress={() => navigation.navigate('Legal', { type: 'terms' })} />
    <Divider />
    <LinkRow compact icon="user-shield" label={t('privacyPolicy')} onPress={() => navigation.navigate('Legal', { type: 'privacy' })} />
  </Section>;
}

export function LogOutButton({ setSession }) {
  const { t } = useAccessibilitySettings();
  const confirm = () => AppAlert.alert(t('logOutTitle'), t('logOutBody'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('logOut'), style: 'destructive', onPress: () => setSession?.(null) },
  ]);
  return <ActionButton label={t('logOut')} icon="sign-out-alt" variant="dangerOutline" onPress={confirm} style={styles.logout} />;
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4 },
  photo: { width: 72, height: 72 },
  name: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  meta: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  logout: { marginTop: 24 },
});
