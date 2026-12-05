// Dashboard building block shared by the official, guardian and responder
// home screens: a greeting that sits below the compact header.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import Text from './AppText';
import CommunityIllustration from './CommunityIllustration';
import { colors, font, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export function Greeting({ name, role }) {
  const { t } = useAccessibilitySettings();
  const first = String(name || '').trim().split(/\s+/)[0] || t('neighbor');
  return <View style={styles.greeting}>
    <View style={{ flex: 1 }}>
      <Text style={styles.hello} accessibilityRole="header">{t('greeting', { name: first })}</Text>
      {role ? <Text style={styles.role}>{role}</Text> : null}
    </View>
    <CommunityIllustration width={92} height={52} />
  </View>;
}

const styles = StyleSheet.create({
  greeting: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  hello: { fontFamily: font.bold, fontSize: typography.section, color: colors.textPrimary, letterSpacing: -0.3, lineHeight: 30 },
  role: { fontFamily: font.regular, fontSize: typography.caption, color: colors.textSecondary, marginTop: 2 },
});
