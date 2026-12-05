import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import { colors, spacing, typography } from '../../constants/theme';
import { api } from '../../services/api';
import BrandHeader from '../../components/BrandHeader';
import { ActionButton } from '../../components/CaseParts';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';

export default function QrScanResultScreen({ route, navigation, session }) {
  const { t } = useAccessibilitySettings();
  const token = route.params?.token;
  const legacyResidentId = route.params?.residentId;
  const role = session?.user?.role;
  const [loading, setLoading] = useState(true);
  const [residentId, setResidentId] = useState(null);
  const [publicResident, setPublicResident] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    let current = true;
    (async () => {
      try {
        if (legacyResidentId) {
          const resident = await api.getResident(legacyResidentId);
          if (current) { setResidentId(resident?.id || legacyResidentId); setPublicResident({ displayName: resident?.fullName || resident?.name }); }
          return;
        }
        if (!token) throw new Error(t('qrNotRecognized'));
        const publicView = await api.getPublicQrView(token);
        if (current) setPublicResident(publicView);
        try {
          const resolved = await api.resolveResidentQr(token);
          if (current) setResidentId(resolved.residentId);
        } catch (resolveError) {
          if (resolveError?.status === 401) throw resolveError;
          // Valid cards remain usable for the public assistance workflow. The
          // backend withholds resident identity unless the caller is in scope.
        }
      } catch (requestError) {
        if (current) setError(requestError?.message || t('qrNotAvailable'));
      } finally { if (current) setLoading(false); }
    })();
    return () => { current = false; };
  }, [token, legacyResidentId]);

  function openProfile() {
    if (!residentId) return;
    navigation.navigate('ProfileScreen', { residentId });
  }

  function requestAssistance() {
    if (!token) {
      AppAlert.error(t('qrRequestUnavailable'), t('qrRequestUnavailableBody'));
      return;
    }
    navigation.push('BystanderLanding', { token });
  }

  return <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
    <BrandHeader title={t('qrScanned')} onBack={() => navigation.goBack()} />
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.iconCircle}><FontAwesome5 name="qrcode" size={26} color={colors.primary} /></View>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.body}>{t('checkingQr')}</Text></View> : null}
      {!loading && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {!loading && !error && <>
        <Text style={styles.body}>{t('activeResidentCard')}{publicResident?.barangayName ? ` · ${publicResident.barangayName}` : ''}</Text>
        {publicResident?.displayName ? <Text style={styles.name}>{publicResident.displayName}</Text> : null}
        <Text style={styles.note}>{t('scanNoCaseNote')}</Text>
        <View style={styles.actions}>
          {token ? <ActionButton label={t('requestAssistanceButton')} icon="hands-helping" variant="danger" onPress={requestAssistance} /> : null}
          {residentId ? <ActionButton label={t('viewResidentProfile')} icon="id-card" onPress={openProfile} /> : null}
        </View>
      </>}
      <ActionButton label={t('scanAnother')} icon="qrcode" variant="secondary" style={styles.scanAgain}
        onPress={() => navigation.navigate('ScannerScreen')} />
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  actions: { gap: 10 },
  scanAgain: { marginTop: 10 },
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing.screen, alignItems: 'stretch', justifyContent: 'center' },
  back: { minHeight: 48, justifyContent: 'center' },
  backText: { color: colors.primary, fontSize: typography.body, fontFamily: 'Poppins_500Medium' },
  iconCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginVertical: 14 },
  title: { fontSize: typography.title, fontFamily: 'Poppins_700Bold', color: colors.textPrimary, textAlign: 'center', marginBottom: 10 },
  name: { fontSize: typography.section, fontFamily: 'Poppins_600SemiBold', color: colors.textPrimary, textAlign: 'center', marginTop: 8 },
  body: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, textAlign: 'center', lineHeight: 26 },
  note: { fontSize: typography.detail, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, textAlign: 'center', marginVertical: 20, lineHeight: 22 },
  loading: { alignItems: 'center', gap: 12, marginVertical: 28 },
  error: { color: colors.alertInk, backgroundColor: colors.alertSoft, padding: 14, borderRadius: 10, fontSize: typography.body, marginVertical: 16 },
  primaryButton: { minHeight: 52, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', padding: 14, marginBottom: 10 },
  primaryText: { color: colors.onPrimary, fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
  secondaryButton: { minHeight: 52, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', padding: 14, marginTop: 10 },
  secondaryText: { color: colors.primary, fontSize: typography.body, fontFamily: 'Poppins_600SemiBold', textAlign: 'center' },
});
