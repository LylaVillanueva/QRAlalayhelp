import { typography, spacing, colors, font, brandDots } from "../../constants/theme";
import React, { useState, useEffect, useRef } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView, Animated, Easing, AccessibilityInfo } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from "../../components/AppText";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { BrandCurve } from '../../components/BrandHeader';
import AsyncStorage from '@react-native-async-storage/async-storage';
import LoginPortal from './LogIn';
import PermissionScreen, { PERMISSIONS_ACCEPTED_KEY } from './PermissionScreen';
import { PROJECT_IDENTITY } from "../../constants/legalContent";

const WHITE = colors.surface;

// Follows the system "reduce motion" setting. Animations start straight away
// (content is never held back waiting for this check) and jump to their final
// state as soon as reduce motion is reported on.
function useReduceMotion() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((value) => live && setReduce(!!value)).catch(() => live && setReduce(false));
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value) => setReduce(!!value));
    return () => { live = false; sub?.remove?.(); };
  }, []);
  return reduce;
}

// Fades and lifts its children in. Purely visual: nothing waits on it.
function Entrance({ delay = 0, distance = 14, reduce, style, children }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { v.stopAnimation(); v.setValue(1); return; }
    Animated.timing(v, { toValue: 1, duration: 420, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  const translateY = v.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] });
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

function AnimatedHeart({ reduce }) {
  const intro = useRef(new Animated.Value(0)).current;
  const float = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduce) { intro.stopAnimation(); float.stopAnimation(); intro.setValue(1); float.setValue(0); return; }
    Animated.timing(intro, { toValue: 1, duration: 560, easing: Easing.out(Easing.back(1.4)), useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(float, { toValue: 0, duration: 2200, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  const scale = intro.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1] });
  const translateY = float.interpolate({ inputRange: [0, 1], outputRange: [0, -7] });
  return <Animated.Image source={require('../../assets/qralalay-heart.png')} resizeMode="contain"
    style={[styles.heart, { opacity: intro, transform: [{ translateY }, { scale }] }]}
    accessibilityIgnoresInvertColors accessibilityLabel="QRAlalay logo" />;
}

function StaggeredDots({ reduce }) {
  const values = useRef(brandDots.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (reduce) { values.forEach((v) => { v.stopAnimation(); v.setValue(1); }); return; }
    Animated.stagger(110, values.map((v) => Animated.spring(v, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }))).start();
  }, [reduce]); // eslint-disable-line react-hooks/exhaustive-deps
  return <View style={styles.dots} accessible={false} importantForAccessibility="no-hide-descendants">
    {brandDots.map((color, i) => <Animated.View key={color}
      style={[styles.dot, { backgroundColor: color, opacity: values[i], transform: [{ scale: values[i] }] }]} />)}
  </View>;
}

// A short fade-and-slide when the sign-in screen replaces the welcome screen.
function SlideIn({ reduce, children }) {
  const v = useRef(new Animated.Value(reduce ? 1 : 0)).current;
  useEffect(() => {
    if (reduce) { v.setValue(1); return; }
    Animated.timing(v, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const translateX = v.interpolate({ inputRange: [0, 1], outputRange: [28, 0] });
  return <Animated.View style={{ flex: 1, backgroundColor: WHITE, opacity: v, transform: [{ translateX }] }}>{children}</Animated.View>;
}

export default function StartScreen({ setSession }) {
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const reduce = useReduceMotion();
  const [view, setView] = useState('start'); // 'start' | 'login' | 'permission'
  const [permissionsAccepted, setPermissionsAccepted] = useState(false);
  const [pendingSession, setPendingSession] = useState(null);

  useEffect(() => {
    AsyncStorage.getItem(PERMISSIONS_ACCEPTED_KEY).then((value) => {
      setPermissionsAccepted(value === 'true');
    });
  }, []);

  // Called by LoginPortal once the OTP is verified. Permissions are only
  // asked for once, on first login — after that, sessions go straight in.
  function handleLoginSuccess(result) {
    if (permissionsAccepted) {
      setSession(result);
      return;
    }
    setPendingSession(result);
    setView('permission');
  }

  function handlePermissionsAgreed() {
    setPermissionsAccepted(true);
    setSession(pendingSession);
  }

  if (view === 'permission') {
    return <PermissionScreen onAgree={handlePermissionsAgreed} onBack={() => setView('login')} />;
  }

  // Continue only opens the sign-in screen; no code is requested until the
  // user enters an email there.
  if (view === 'login') {
    return <SlideIn reduce={!!reduce}><LoginPortal setSession={handleLoginSuccess} onBack={() => setView('start')} /></SlideIn>;
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      {focused && <StatusBar style="light" />}
      <ScrollView contentContainerStyle={styles.content} bounces={false}>
        <View style={[styles.topBand, { height: insets.top + 30 }]}>
          <BrandCurve height={28} color={WHITE} />
        </View>

        <View style={styles.hero}>
          <AnimatedHeart reduce={reduce} />
          <Entrance reduce={reduce} delay={180} style={styles.center}>
            <Text style={styles.wordmark} accessibilityRole="header">QRAlalay</Text>
            <Text style={styles.tagline} lang="fil">Teknolohiya na may malasakit.</Text>
          </Entrance>
          <StaggeredDots reduce={reduce} />
          <Entrance reduce={reduce} delay={420} style={styles.center}>
            <Text style={styles.lead}>Community care, within reach.</Text>
          </Entrance>
        </View>

        <Entrance reduce={reduce} delay={560} distance={20} style={styles.actions}>
          <TouchableOpacity style={styles.continue} onPress={() => setView('login')} activeOpacity={0.85}
            accessibilityRole="button" accessibilityLabel="Continue to sign in">
            <Text style={styles.continueText}>Continue</Text>
            <FontAwesome5 name="arrow-right" size={18} color={colors.onPrimary} />
          </TouchableOpacity>
          <Text style={styles.prototype}>{PROJECT_IDENTITY.systemClassification} · Barangay 206, Tondo, Manila</Text>
        </Entrance>

        <Svg width="100%" height={52 + insets.bottom} viewBox="0 0 400 60" preserveAspectRatio="none" accessible={false}>
          <Path d="M0 24C70 12 140 12 210 22S330 34 400 18V60H0Z" fill={colors.warning} opacity={0.85} />
          <Path d="M0 36C80 26 150 26 220 34S340 44 400 30V60H0Z" fill={colors.brand} />
        </Svg>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: WHITE },
  content: { flexGrow: 1 },
  topBand: { backgroundColor: colors.brand },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.screen, paddingVertical: 12 },
  center: { alignItems: 'center' },
  heart: { width: 228, height: 228 },
  wordmark: { fontFamily: font.bold, fontSize: 44, lineHeight: 54, color: colors.navy, letterSpacing: -1.2, marginTop: 4 },
  tagline: { fontFamily: font.semibold, fontSize: typography.body, color: colors.primary, marginTop: 2, textAlign: 'center' },
  dots: { flexDirection: 'row', gap: 10, marginTop: 18 },
  dot: { width: 12, height: 12, borderRadius: 6 },
  lead: { fontFamily: font.regular, fontSize: typography.body, lineHeight: 27, color: colors.textSecondary, textAlign: 'center', marginTop: 16 },
  actions: { paddingHorizontal: spacing.screen, paddingBottom: 18 },
  continue: { minHeight: 60, borderRadius: 30, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  continueText: { fontFamily: font.bold, fontSize: typography.body + 2, color: colors.onPrimary },
  prototype: { fontFamily: font.regular, fontSize: typography.caption - 1, color: colors.textSecondary, textAlign: 'center', marginTop: 14 },
});
