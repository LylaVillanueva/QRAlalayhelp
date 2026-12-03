import { typography, spacing, colors, font, radius } from "../../constants/theme";
import React, { useState, useEffect } from 'react';
import { View, Image, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from "../../components/AppText";
import CommunityIllustration from "../../components/CommunityIllustration";
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useIsFocused } from '@react-navigation/native';
import { BrandCurve } from '../../components/BrandHeader';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearSession } from '../../services/api';
import LoginPortal from './LogIn';
import PermissionScreen, { PERMISSIONS_ACCEPTED_KEY } from './PermissionScreen';
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";

export default function StartScreen({ setSession }) {
  const { t } = useAccessibilitySettings();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const [view, setView] = useState('start'); // 'start' | 'login' | 'permission'
  const [permissionsAccepted, setPermissionsAccepted] = useState(false);
  const [pendingSession, setPendingSession] = useState(null);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(PERMISSIONS_ACCEPTED_KEY)
      .then((value) => { if (active) setPermissionsAccepted(value === 'true'); })
      .catch(() => {});
    return () => { active = false; };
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
    return (
      <PermissionScreen
        onAgree={handlePermissionsAgreed}
        onBack={() => {
          setPendingSession(null);
          clearSession().catch(() => {});
          setView('login');
        }}
      />
    );
  }

  if (view === 'login') {
    // Continue only opens the sign-in screen; no code is requested here.
    return <LoginPortal setSession={handleLoginSuccess} onBack={() => setView('start')} />;
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right']}>
      {focused && <StatusBar style="light" />}
      <View style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} bounces={false}>
          <View style={[styles.topBand, { height: insets.top + 34 }]}>
            <BrandCurve color="#F4F9FC" />
          </View>

          <View style={{ flex: 0.6 }} />
          <View style={styles.hero}>
            <View>
              <Image source={require('../../assets/qralalay-heart.png')} style={styles.heart} resizeMode="contain"
                accessibilityIgnoresInvertColors accessibilityLabel={t('qralalayLogo')} />
              <Svg width={44} height={36} viewBox="0 0 44 36" style={styles.sparkle} accessible={false}>
                <Path d="M6 30 14 18M20 26 24 10M30 30 40 20" stroke={colors.warning} strokeWidth={4} strokeLinecap="round" />
              </Svg>
            </View>
            <Text style={styles.wordmark} accessibilityRole="header">QRAlalay</Text>
            <Text style={styles.welcome} lang="fil">Maligayang Pagdating!</Text>
            <Text style={styles.lead} lang="fil">Sama-sama para sa mas ligtas,{'\n'}mas maalagang komunidad.</Text>
            <Svg width={120} height={12} viewBox="0 0 120 12" accessible={false} style={{ marginTop: 8 }}>
              <Path d="M4 8C34 2 82 2 116 7" stroke={colors.warning} strokeWidth={4} strokeLinecap="round" fill="none" />
            </Svg>
          </View>

          {/* Takes up the spare height so the card and waves sit at the bottom. */}
          <View style={{ flex: 1, minHeight: 12 }} />
          <CommunityIllustration width="100%" height={180} style={styles.illustration} />

          <View style={styles.sheet}>
            <TouchableOpacity style={styles.continue} onPress={() => setView('login')} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={t('continueToSignIn')}>
              <Text style={styles.continueText}>{t('continue')}</Text>
              <FontAwesome5 name="arrow-right" size={18} color={colors.onPrimary} />
            </TouchableOpacity>
          </View>

          <Svg width="100%" height={44 + insets.bottom} viewBox="0 0 400 60" preserveAspectRatio="none" style={styles.bottomWave} accessible={false}>
            <Path d="M0 26C80 6 150 40 230 26S340 8 400 22V60H0Z" fill={colors.warning} opacity={0.85} />
            <Path d="M0 38C90 20 170 52 260 38S360 24 400 34V60H0Z" fill={colors.brand} />
          </Svg>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F4F9FC' },
  content: { flexGrow: 1 },
  topBand: { backgroundColor: colors.brand },
  hero: { alignItems: 'center', paddingHorizontal: spacing.screen, paddingTop: 4 },
  heart: { width: 168, height: 168 },
  sparkle: { position: 'absolute', right: -30, bottom: -6 },
  wordmark: { fontFamily: font.bold, fontSize: 42, lineHeight: 50, color: colors.navy, letterSpacing: -1.2, marginTop: 2 },
  welcome: { fontFamily: font.bold, fontSize: typography.section + 2, color: colors.navy, letterSpacing: -0.4, marginTop: 6, textAlign: 'center' },
  lead: { fontFamily: font.regular, fontSize: typography.detail + 1, lineHeight: 25, color: colors.textPrimary, textAlign: 'center', marginTop: 4 },
  illustration: { marginTop: 4, marginBottom: -14 },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: spacing.screen - 4, paddingTop: 22, paddingBottom: 18,
    shadowColor: colors.shadow, shadowOffset: { width: 0, height: -2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 3 },
  continue: { marginTop: 0, minHeight: 60, borderRadius: 30, backgroundColor: colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14 },
  continueText: { fontFamily: font.bold, fontSize: typography.body + 2, color: colors.onPrimary },
  bottomWave: { marginTop: -2, backgroundColor: colors.surface },
});
