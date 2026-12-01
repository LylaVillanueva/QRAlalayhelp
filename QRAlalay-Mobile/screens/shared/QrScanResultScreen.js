import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import { colors, spacing, typography } from '../../constants/theme';
import { api } from '../../services/api';

export default function QrScanResultScreen({ route, navigation, session }) {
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
        if (!token) throw new Error('This QR code is not recognized.');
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
        if (current) setError(requestError?.message || 'This QR code is not available.');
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
      Alert.alert('Assistance request unavailable', 'This older QR code cannot start a public assistance request. Contact the barangay directly.');
      return;
    }
    navigation.push('BystanderLanding', { token });
  }

  return <SafeAreaView style={styles.container}>
    <ScrollView contentContainerStyle={styles.content}>
      <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button">
        <Text style={styles.backText}>‹ Back to scanner</Text>
      </TouchableOpacity>
      <View style={styles.iconCircle}><FontAwesome5 name="qrcode" size={26} color={colors.primary} /></View>
      <Text style={styles.title}>QR code scanned</Text>
      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.body}>Checking this QR code…</Text></View> : null}
      {!loading && error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {!loading && !error && <>
        <Text style={styles.body}>Active resident card{publicResident?.barangayName ? ` · ${publicResident.barangayName}` : ''}</Text>
        {publicResident?.displayName ? <Text style={styles.name}>{publicResident.displayName}</Text> : null}
        <Text style={styles.note}>Scanning does not create an assistance case. Choose an action below.</Text>
        {residentId ? <TouchableOpacity style={styles.primaryButton} onPress={openProfile} accessibilityRole="button">
          <Text style={styles.primaryText}>View authorized resident profile</Text>
        </TouchableOpacity> : null}
        {token ? <TouchableOpacity style={styles.secondaryButton} onPress={requestAssistance} accessibilityRole="button">
          <Text style={styles.secondaryText}>Request Assistance</Text>
        </TouchableOpacity> : null}
      </>}
      <TouchableOpacity style={styles.secondaryButton} onPress={() => navigation.navigate('ScannerScreen')} accessibilityRole="button">
        <Text style={styles.secondaryText}>Scan Another QR</Text>
      </TouchableOpacity>
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing.screen, alignItems: 'stretch', justifyContent: 'center' },
  back: { minHeight: 44, justifyContent: 'center' },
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
