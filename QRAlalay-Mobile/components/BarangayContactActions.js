import React from 'react';
import { Linking, StyleSheet, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import Text from './AppText';
import { buildBarangayContactUrl, normalizeBarangayContact } from '../utils/barangayContact';
import { colors, font, radius, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';

const METHOD_LABEL = { phone: 'contactPhone', email: 'contactEmail', facebook: 'contactFacebook', messenger: 'contactMessenger' };
const METHOD_ICON = { phone: 'phone-alt', email: 'envelope', facebook: 'facebook-f', messenger: 'facebook-messenger' };
const METHOD_ORDER = ['phone', 'email', 'facebook', 'messenger'];

export default function BarangayContactActions({ contacts = [], barangayInfo = null, heading = false, compact = false }) {
  const { t } = useAccessibilitySettings();
  const methods = contacts.map(normalizeBarangayContact).filter(Boolean)
    .sort((a, b) => METHOD_ORDER.indexOf(a.contactType) - METHOD_ORDER.indexOf(b.contactType));
  const zoneNumber = barangayInfo?.zoneNumber ?? barangayInfo?.barangayZoneNumber ?? barangayInfo?.zone_number;
  const districtNumber = barangayInfo?.districtNumber ?? barangayInfo?.barangayDistrictNumber ?? barangayInfo?.district_number;
  const locality = barangayInfo?.locality || barangayInfo?.barangayLocality || null;
  const locationSummary = [
    zoneNumber != null ? `${t('zone')} ${zoneNumber}` : null,
    districtNumber != null ? `${t('district')} ${districtNumber}` : null,
    locality,
  ].filter(Boolean).join(' · ');

  const showFailure = (label, value) => AppAlert.error(
    t('unableOpenContact'), t('unableOpenContactBody', { label, value }),
  );
  const open = async (contact, action) => {
    const url = buildBarangayContactUrl(contact.contactType, contact.value, action);
    if (!url) return showFailure(t(METHOD_LABEL[contact.contactType]), contact.value);
    try {
      if (/^(tel|sms|mailto):/.test(url) && !(await Linking.canOpenURL(url))) {
        return showFailure(t(METHOD_LABEL[contact.contactType]), contact.value);
      }
      await Linking.openURL(url);
    } catch { showFailure(t(METHOD_LABEL[contact.contactType]), contact.value); }
  };
  const copy = async (contact) => {
    try {
      const copied = await Clipboard.setStringAsync(contact.value);
      if (copied === false) return showFailure(t(METHOD_LABEL[contact.contactType]), contact.value);
      AppAlert.success(t('contactCopied'), t('contactCopiedBody', { label: t(METHOD_LABEL[contact.contactType]) }));
    } catch { showFailure(t(METHOD_LABEL[contact.contactType]), contact.value); }
  };

  return (
    <View style={[styles.list, compact && styles.listCompact]}>
      {heading ? <Text style={styles.heading} accessibilityRole="header">{t('contactInformation')}</Text> : null}
      {locationSummary ? <Text style={styles.location}>{locationSummary}</Text> : null}
      {!methods.length ? <Text style={styles.empty}>{t('noVerifiedContactMethods')}</Text> : methods.map((contact, index) => {
        const isBrand = ['facebook', 'messenger'].includes(contact.contactType);
        const actions = contact.contactType === 'phone'
          ? [['call', 'call'], ['sms', 'sendText'], ['copy', 'copy']]
          : contact.contactType === 'email'
            ? [['email', 'sendEmail'], ['copy', 'copy']]
            : contact.contactType === 'facebook'
              ? [['open', 'openFacebook'], ['copy', 'copy']]
              : [['message', 'sendMessage'], ['copy', 'copy']];
        return (
          <View key={contact.id || `${contact.contactType}-${contact.value}-${index}`} style={styles.row}>
            <FontAwesome5 name={METHOD_ICON[contact.contactType]} size={18} color={colors.primary} brand={isBrand} />
            <View style={styles.details}>
              <Text style={styles.label}>{t(METHOD_LABEL[contact.contactType])}{contact.label ? ` · ${contact.label}` : ''}</Text>
              <Text selectable style={styles.value}>{contact.value}</Text>
              {contact.availability ? <Text style={styles.availability}>{contact.availability}</Text> : null}
              <View style={styles.actions}>
                {actions.map(([action, label]) => (
                  <TouchableOpacity key={action} style={styles.action} onPress={() => action === 'copy' ? void copy(contact) : void open(contact, action)}
                    accessibilityRole="button" accessibilityLabel={`${t(label)} ${contact.value}`}>
                    <Text style={styles.actionText}>{t(label)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 4 },
  listCompact: { gap: 0, marginVertical: 4 },
  heading: { color: colors.textPrimary, fontSize: typography.body, fontFamily: font.semibold, marginBottom: 6 },
  location: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: Math.ceil(typography.caption * 1.45), marginBottom: 6 },
  empty: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: Math.ceil(typography.caption * 1.5) },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  details: { flex: 1, gap: 3 },
  label: { color: colors.textPrimary, fontSize: typography.caption, fontFamily: font.semibold },
  value: { color: colors.textPrimary, fontSize: typography.detail, fontFamily: font.medium },
  availability: { color: colors.textSecondary, fontSize: typography.caption },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  action: { minHeight: 40, minWidth: 60, justifyContent: 'center', paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.primarySoft },
  actionText: { color: colors.primary, fontSize: typography.caption, fontFamily: font.semibold },
});
