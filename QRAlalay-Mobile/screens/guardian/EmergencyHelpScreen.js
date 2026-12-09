import { typography, spacing, colors, font, radius, shadow } from '../../constants/theme';
import { useAppData } from "../../contexts/AppDataContext";
import React, { useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Linking, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import GuardianTabBar from "../../components/tabs/GuardianTabButtons";
import BrandHeader from "../../components/BrandHeader";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { translate } from '../../constants/translations';
import { AppAlert } from '../../services/dialog';
import BarangayContactActions from '../../components/BarangayContactActions';

const EMERGENCY_PHONE = '911';

const english = (key, params) => translate('en', key, params);

async function callNumber(number, label, t = english) {
  const clean = String(number || '').replace(/[^+\d]/g, '');
  if (!clean) {
    AppAlert.warning(t('noVerifiedNumberTitle'), t('noVerifiedNumberBody'));
    return;
  }

  const url = `tel:${clean}`;
  try {
    const supported = await Linking.canOpenURL(url);
    if (supported) {
      await Linking.openURL(url);
    } else {
      AppAlert.error(t('unableToCall'), t('deviceCannotCall', { label }));
    }
  } catch { AppAlert.error(t('unableToCall'), t('dialManually')); }
}

export default function EmergencyHelpScreen({ navigation, route }) {
  const { t } = useAccessibilitySettings();
  const { account, barangayContacts = [] } = useAppData();
  const barangay = account.barangayName || t('yourBarangay');
  const verifiedContacts = barangayContacts.filter((contact) => contact.isActive && contact.verifiedAt);
  const barangayContact = verifiedContacts.find((contact) => contact.contactType === 'phone' && contact.isPrimary)
    || verifiedContacts.find((contact) => contact.contactType === 'phone' || contact.phone)
    || null;
  const confirmCall = (type) => {
    const is911 = type === '911';
    const number = is911 ? EMERGENCY_PHONE : barangayContact?.phone || '';
    if (!is911 && !number) {
      AppAlert.warning(t('noVerifiedNumberTitle'), t('noVerifiedNumberBody'));
      return;
    }
    const title = is911 ? t('call911Title') : t('callBarangayTitle');
    const message = is911 ? t('call911Body') : t('callBarangayBody', { barangay });
    const label = is911 ? '911' : barangay;

    AppAlert.alert(title, message, [
      { text: t('cancel'), style: 'cancel' },
      { text: is911 ? t('call911') : t('call'), style: 'destructive', onPress: () => callNumber(number, label, t) },
    ]);
  };

  // Opened from the dashboard's call buttons: go straight to the confirm step.
  const requestedCall = route?.params?.call;
  useEffect(() => {
    if (requestedCall === '911' || requestedCall === 'barangay') {
      navigation.setParams({ call: undefined });
      confirmCall(requestedCall);
    }
  }, [requestedCall]);

  const cachedContact = verifiedContacts.find((contact) => contact.isCached);
  const savedOn = cachedContact?.isCached
    ? (cachedContact.cachedAt ? new Date(cachedContact.cachedAt).toLocaleDateString([], { month: 'short', day: 'numeric' }) : t('anEarlierSync'))
    : null;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('getHelpNow')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.tile}>
          <Text style={styles.cardTitle}>{barangay}</Text>
          <BarangayContactActions contacts={verifiedContacts} barangayInfo={verifiedContacts[0]} heading />
          {savedOn ? (
            <View style={styles.cachedRow} accessible accessibilityLabel={`${t('savedOn', { date: savedOn })}. ${t('offlineCopy')}.`}>
              <View style={styles.cachedChip}>
                <FontAwesome5 name="clock" size={12} color={colors.warningInk} />
                <Text style={styles.cachedChipText}>{t('savedOn', { date: savedOn })}</Text>
              </View>
              <Text style={styles.cachedText}>{t('offlineCopy')}</Text>
            </View>
          ) : null}
          {!barangayContact ? <Text style={styles.missing}>{t('askBarangayAddNumber')}</Text> : null}
        </View>

        <View style={styles.tile}>
          <View style={styles.tileTop}>
            <View style={styles.iconCircle}><FontAwesome5 name="ambulance" size={20} color={colors.alertInk} /></View>
            <View style={styles.cardText}>
              <Text style={styles.cardTitle}>911</Text>
              <Text style={styles.cardSubtitle}>{t('nationalEmergency')}</Text>
            </View>
            <Text style={styles.number}>{EMERGENCY_PHONE}</Text>
          </View>
          <TouchableOpacity style={[styles.callButton, styles.callOutline]} onPress={() => confirmCall('911')} activeOpacity={0.85}
            accessibilityRole="button" accessibilityLabel={t('call911')}>
            <FontAwesome5 name="phone-alt" size={16} color={colors.alertInk} />
            <Text style={styles.callOutlineText}>{t('call911')}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.noteBox}>
          <FontAwesome5 name="info-circle" size={16} color={colors.primary} />
          <Text style={styles.noteText}>{t('callDirectNote')}</Text>
        </View>
      </ScrollView>
      <GuardianTabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24, gap: 14 },
  tile: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 16, gap: 12, ...shadow.card },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  iconCircle: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.alertSoft },
  cardText: { flex: 1, minWidth: 120 },
  cardTitle: { fontSize: typography.body + 1, fontFamily: font.bold, color: colors.textPrimary },
  cardSubtitle: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  number: { fontSize: typography.body - 1, fontFamily: font.semibold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
  cachedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  cachedChip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.warningSoft, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4 },
  cachedChipText: { fontSize: typography.caption - 1, fontFamily: font.semibold, color: colors.warningInk },
  cachedText: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  callButton: { minHeight: 56, borderRadius: radius.md + 2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  callPrimary: { backgroundColor: colors.alertInk },
  callPrimaryText: { fontSize: typography.body - 1, fontFamily: font.semibold, color: colors.onPrimary },
  callOutline: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.alertBorder },
  callOutlineText: { fontSize: typography.body - 1, fontFamily: font.semibold, color: colors.alertInk },
  missing: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  noteBox: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 4 },
  noteText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, color: colors.textPrimary, fontFamily: font.regular },
});
