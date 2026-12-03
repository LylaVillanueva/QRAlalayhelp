import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from '../../components/AppText';
import { spacing, typography, colors, font, radius } from '../../constants/theme';
import { sessionStorage } from '../../services/sessionStorage';
import { readLastVerifiedContacts } from '../../services/barangayContactCache';
import BrandHeader from '../../components/BrandHeader';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { translate } from '../../constants/translations';
import { AppAlert } from '../../services/dialog';

async function callNumber(phone, label, t = (key, params) => translate('en', key, params)) {
  try {
    const clean = String(phone || '').replace(/[^+\d]/g, '');
    const url = `tel:${clean}`;
    if (clean && await Linking.canOpenURL(url)) await Linking.openURL(url);
    else AppAlert.error(t('unableToCall'), t('deviceCannotCall', { label }));
  } catch { AppAlert.error(t('unableToCall'), t('dialManually')); }
}

export default function PublicEmergencyHelpScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const [saved, setSaved] = useState({ contacts: [], barangayName: null, cachedAt: null });
  useEffect(() => { let current = true; readLastVerifiedContacts(sessionStorage).then((value) => { if (current) setSaved(value); }); return () => { current = false; }; }, []);

  const askToCall = (phone, label) => AppAlert.alert(
    t('callLabelQuestion', { label }),
    t('aboutToCallNumber', { phone }),
    [{ text: t('cancel'), style: 'cancel' }, { text: t('call'), onPress: () => callNumber(phone, label, t) }],
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('emergencyHelpTitle')} onBack={navigation?.canGoBack() ? () => navigation.goBack() : undefined} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.subheading}>{t('publicHelpIntro')}</Text>

        {saved.contacts.map((contact) => <TouchableOpacity
          key={contact.id}
          style={styles.barangayCard}
          onPress={() => askToCall(contact.phone, `${contact.label}${saved.barangayName ? ` · ${saved.barangayName}` : ''}`)}
          accessibilityRole="button"
          accessibilityLabel={t('callSavedContact', { label: contact.label, phone: contact.phone })}
        >
          <FontAwesome5 name="phone-alt" size={20} color={colors.primary} />
          <View style={styles.cardBody}>
            <Text style={styles.cardTitle}>{t('callBarangay')}</Text>
            <Text style={styles.cardSubtitle}>{contact.label} · {contact.phone}</Text>
            {saved.barangayName ? <Text style={styles.cardSubtitle}>{saved.barangayName}</Text> : null}
          </View>
          <FontAwesome5 name="chevron-right" size={13} color={colors.primary} />
        </TouchableOpacity>)}

        {saved.contacts.length > 0 && <Text style={styles.note}>{saved.cachedAt
          ? t('lastSavedNumberOn', { date: new Date(saved.cachedAt).toLocaleDateString() })
          : t('lastSavedNumber')}</Text>}
        {saved.contacts.length === 0 && <Text style={styles.note}>{t('noSavedNumber')}</Text>}

        <TouchableOpacity style={styles.nationalCard} onPress={() => askToCall('911', '911')} accessibilityRole="button" accessibilityLabel={t('call911')}>
          <FontAwesome5 name="ambulance" size={20} color={colors.primary} />
          <View style={styles.cardBody}>
            <Text style={styles.cardTitle}>{t('call911')}</Text>
            <Text style={styles.cardSubtitle}>{t('nationalEmergency')}</Text>
          </View>
          <FontAwesome5 name="chevron-right" size={13} color={colors.primary} />
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content: { flexGrow: 1, padding: spacing.screen },
  back: { minHeight: 48, justifyContent: 'center' },
  backText: { color: colors.primary, fontSize: typography.body },
  heading: { color: colors.text, fontSize: typography.title, fontFamily: font.semibold, marginTop: 6 },
  subheading: { color: colors.textSecondary, fontSize: typography.detail, lineHeight: Math.ceil(typography.detail * 1.5), marginTop: 6, marginBottom: 22 },
  barangayCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder, borderWidth: 0, borderRadius: radius.md, padding: spacing.card, marginBottom: 12, minHeight: 82 },
  nationalCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primarySoft, borderColor: colors.primaryBorder, borderWidth: 0, borderRadius: radius.md, padding: spacing.card, marginBottom: 12, minHeight: 82 },
  cardBody: { flex: 1, marginHorizontal: 12 },
  cardTitle: { color: colors.text, fontSize: typography.body, fontFamily: font.semibold },
  cardSubtitle: { color: colors.textSecondary, fontSize: typography.caption, marginTop: 3 },
  note: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: Math.ceil(typography.caption * 1.5), marginBottom: 18 },
});
