// Digital Bayanihan header: a compact Bayanihan Blue band whose lower edge
// flows into the warm page canvas, with a lighter secondary wave behind it
// (same curve as the website header and the email header).
//
// Two layouts:
//   <BrandHeader actions={[...]} />                    dashboards: logo + barangay
//   <BrandHeader title="Resident profile" onBack={fn} /> detail screens
//
// Render it outside the screen's SafeAreaView top edge: it pads itself for
// the status bar so the blue runs to the top of the screen.
import React from 'react';
import { View, StyleSheet, Image, TouchableOpacity } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { colors, brandDots, font, typography, spacing } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export const BARANGAY_LABEL = 'Barangay 206, Tondo, Manila';

export function BrandDots({ size = 10, gap = 6, style }) {
  return <View style={[{ flexDirection: 'row', gap }, style]} accessible={false} importantForAccessibility="no-hide-descendants">
    {brandDots.map((color) => <View key={color} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />)}
  </View>;
}

// The one shared Bayanihan wave. Drawn in a phone-proportioned viewBox (so
// stretching to any width barely distorts it) with smooth cubic Béziers that
// meet both screen edges almost flat: no sharp corners or cut-offs at the
// sides. The canvas-coloured fill overhangs 2px below the band so no seam or
// gap shows between the header and the page.
const LIGHT_WAVE = 'M0 14C60 6 120 6 190 16S320 30 400 12V44H0Z';
const MAIN_WAVE = 'M0 24C70 14 130 14 200 24S330 36 400 22V44H0Z';

// One wave height everywhere (welcome screen and every page header), so the
// curve and its light-blue strip look identical and never get squashed.
export const WAVE_HEIGHT = 30;

export function BrandCurve({ color: colorProp, height = WAVE_HEIGHT, wave = true }) {
  const color = colorProp || colors.background;
  // The Svg sits in a full-width wrapper with no padding: on Android a bare
  // width="100%" resolved against the header's padded width, which left the
  // wave short of the right edge (a blue notch showed at the top right).
  return <View style={[styles.curve, { height: height + 2 }]} pointerEvents="none" accessible={false}>
    <Svg width="100%" height="100%" viewBox="0 0 400 44" preserveAspectRatio="none">
      {wave && <Path d={LIGHT_WAVE} fill="#7CC2E8" opacity={0.6} />}
      <Path d={MAIN_WAVE} fill={color} />
    </Svg>
  </View>;
}

function HeaderAction({ icon, label, onPress, badge }) {
  return <TouchableOpacity style={styles.action} onPress={onPress} accessibilityRole="button"
    accessibilityLabel={badge ? `${label}, ${badge} open` : label} activeOpacity={0.75} hitSlop={4}>
    <FontAwesome5 name={icon} size={18} color={colors.primary} solid />
    {badge ? <View style={styles.badge}><Text style={styles.badgeText}>{badge > 9 ? '9+' : badge}</Text></View> : null}
  </TouchableOpacity>;
}

export default function BrandHeader({ title, subtitle, onBack, actions = [], canvas }) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const { t } = useAccessibilitySettings();
  return <View style={[styles.band, { paddingTop: insets.top + 8 }]}>
    {focused && <StatusBar style="light" />}
    <View style={styles.row}>
      {onBack ? (
        <TouchableOpacity onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel={t('goBack')} hitSlop={6}>
          <FontAwesome5 name="arrow-left" size={18} color={colors.onPrimary} />
        </TouchableOpacity>
      ) : (
        <Image source={require('../assets/qralalay-heart.png')} style={styles.logo} resizeMode="contain" accessible={false} />
      )}
      <View style={{ flex: 1 }}>
        {title ? (
          <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>{title}</Text>
        ) : (
          <Text style={styles.barangay} numberOfLines={1}>Barangay 206</Text>
        )}
        {subtitle || !title ? <Text style={styles.sub} numberOfLines={2}>{subtitle || 'Tondo, Manila · QRAlalay'}</Text> : null}
      </View>
      {actions.map((action) => <HeaderAction key={action.label} {...action} />)}
    </View>
    <BrandCurve color={canvas} />
  </View>;
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.brand, paddingHorizontal: spacing.screen - 6, paddingBottom: 34 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  logo: { width: 50, height: 50, marginLeft: -4 },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginLeft: -6 },
  barangay: { color: colors.onPrimary, fontFamily: font.semibold, fontSize: typography.detail },
  title: { color: colors.onPrimary, fontFamily: font.bold, fontSize: typography.body + 2, letterSpacing: -0.3 },
  sub: { color: '#DCEFFA', fontFamily: font.regular, fontSize: typography.caption },
  action: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.onPrimary, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: colors.alertInk, borderWidth: 2, borderColor: colors.brand, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.onPrimary, fontFamily: font.bold, fontSize: 11, lineHeight: 14 },
  curve: { position: 'absolute', left: 0, right: 0, bottom: -2 },
});
