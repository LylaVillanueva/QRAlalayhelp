// Branded loading screen shown while the app restores the session and loads
// fonts. It must not depend on Poppins (it may not be loaded yet), so it uses
// the system font. Motion is gentle and stops when "reduce motion" is on.
import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Animated, Easing, AccessibilityInfo, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { BrandCurve } from './BrandHeader';
import { colors, brandDots } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

const CANVAS = '#F4F9FC'; // same light canvas as the welcome screen

export default function LoadingScreen() {
  const insets = useSafeAreaInsets();
  const { t } = useAccessibilitySettings();
  const [reduce, setReduce] = useState(false);
  const pulse = useRef(new Animated.Value(0)).current;
  const dots = useRef(brandDots.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => live && setReduce(!!v)).catch(() => {});
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (reduce) { pulse.setValue(0); dots.forEach((d) => d.setValue(0)); return undefined; }
    const useNativeDriver = Platform.OS !== 'web';
    const heart = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver }),
      Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver }),
    ]));
    const bounce = Animated.loop(Animated.stagger(140, dots.map((d) => Animated.sequence([
      Animated.timing(d, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver }),
      Animated.timing(d, { toValue: 0, duration: 280, easing: Easing.in(Easing.quad), useNativeDriver }),
    ]))));
    heart.start(); bounce.start();
    return () => { heart.stop(); bounce.stop(); };
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps

  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });

  return <View style={styles.container} accessible accessibilityRole="progressbar" accessibilityLabel={t('loadingQralalay')}>
    <StatusBar style="light" />
    <View style={[styles.band, { height: insets.top + 34 }]}><BrandCurve color={CANVAS} /></View>
    <View style={styles.center}>
      <Animated.Image source={require('../assets/qralalay-heart.png')} resizeMode="contain" accessible={false}
        style={[styles.heart, { transform: [{ scale }] }]} />
      <Text style={styles.wordmark}>QRAlalay</Text>
      <Text style={styles.tagline}>Teknolohiya na may malasakit.</Text>
      <View style={styles.dots}>
        {brandDots.map((color, i) => <Animated.View key={color} style={[styles.dot, { backgroundColor: color,
          transform: [{ translateY: dots[i].interpolate({ inputRange: [0, 1], outputRange: [0, -8] }) }] }]} />)}
      </View>
      <Text style={styles.status}>{t('loading')}</Text>
    </View>
    <View style={[styles.footer, { paddingBottom: insets.bottom + 18 }]}>
      <Text style={styles.footerText}>Barangay 206 · Tondo, Manila</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: CANVAS },
  band: { backgroundColor: colors.brand },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  heart: { width: 168, height: 168 },
  wordmark: { fontSize: 40, fontWeight: '800', color: colors.navy, letterSpacing: -1, marginTop: 8 },
  tagline: { fontSize: 17, fontWeight: '600', color: colors.primary, marginTop: 2, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 10, marginTop: 26, height: 20, alignItems: 'flex-end' },
  dot: { width: 12, height: 12, borderRadius: 6 },
  status: { fontSize: 15, color: colors.textSecondary, marginTop: 12 },
  footer: { alignItems: 'center' },
  footerText: { fontSize: 13, color: colors.textSecondary },
});
