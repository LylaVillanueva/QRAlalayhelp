import { typography, spacing, colors, font, radius } from '../../constants/theme';
import { changePhoto } from '../../utils/photos';
import { useAppData } from "../../contexts/AppDataContext";
import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView, Modal, KeyboardAvoidingView, Platform } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import TabBar from "../../components/tabs/OfficialTabButtons";
import useNotificationPrefs from "../../hooks/useNotificationPrefs";
import { Section, Divider, ToggleRow, LinkRow, InfoRow } from "../../components/ui";
import { ActionButton, Chip } from "../../components/CaseParts";
import { AccountHeader, AccessibilityGroup, AboutGroup, LogOutButton } from "../../components/SettingsParts";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { AppAlert } from '../../services/dialog';
import { pushRegistrationStatusKey } from '../../utils/pushRegistrationStatus';

export default function SettingsScreen({ navigation, setSession }) {
  const { t } = useAccessibilitySettings();
  const { account, myPhotoUrl, setAccountPhoto, barangayContacts = [], saveBarangayContactMethod, verifyBarangayContact } = useAppData();
  const [contactModal, setContactModal] = useState(false);
  const [editingContact, setEditingContact] = useState(null);
  const [contactLabel, setContactLabel] = useState('');
  const [contactType, setContactType] = useState('phone');
  const [contactValue, setContactValue] = useState('');
  const [contactAvailability, setContactAvailability] = useState('');
  const [contactPrimary, setContactPrimary] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const changeMyPhoto = () => changePhoto({ t, title: t('yourPhoto'), hasPhoto: !!myPhotoUrl, save: (image) => setAccountPhoto(account.id, image) });
  const { prefs, setPushEnabled, pushSupported, pushRegistrationStatus } = useNotificationPrefs();
  const barangayLocation = barangayContacts.find((contact) => contact.locality) || {};
  const locationSummary = [
    barangayLocation.zoneNumber != null ? `${t('zone')} ${barangayLocation.zoneNumber}` : null,
    barangayLocation.districtNumber != null ? `${t('district')} ${barangayLocation.districtNumber}` : null,
    barangayLocation.locality,
  ].filter(Boolean).join(' · ');

  const editContact = (contact = null) => {
    setEditingContact(contact);
    setContactLabel(contact?.label || t('barangayHotline'));
    setContactType(contact?.contactType || 'phone');
    setContactValue(contact?.value || contact?.phone || '');
    setContactAvailability(contact?.availability || '');
    setContactPrimary(Boolean(contact?.isPrimary));
    setContactModal(true);
  };
  const saveContact = async () => {
    if (savingContact) return;
    const label = contactLabel.trim();
    let value = contactValue.trim();
    if (!label) {
      AppAlert.warning(t('missingLabel'), t('missingLabelBody'));
      return;
    }
    if (contactType === 'phone') {
      value = value.replace(/[^+\d]/g, '');
      if (/^09\d{9}$/.test(value)) value = `+63${value.slice(1)}`;
      else if (/^9\d{9}$/.test(value)) value = `+63${value}`;
      else if (/^639\d{9}$/.test(value)) value = `+${value}`;
    }
    const valid = contactType === 'phone'
      ? /^[+]?[0-9]{3,15}$/.test(value) && value.replace(/^\+/, '') !== '911'
      : contactType === 'email'
        ? /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)
        : contactType === 'facebook'
          ? /^https:\/\/(www\.)?(facebook\.com|fb\.com)\/\S+$/i.test(value)
          : contactType === 'messenger' && /^https:\/\/(www\.)?(m\.me|messenger\.com)\/\S+$/i.test(value);
    if (!valid) {
      AppAlert.warning(t('invalidContactValue'), t(contactType === 'phone' ? 'invalidPhoneBody' : 'invalidContactValueBody'));
      return;
    }
    setSavingContact(true);
    try {
      await saveBarangayContactMethod({
        id: editingContact?.id || null, label, contactType, value,
        availability: contactAvailability.trim() || null,
        isPrimary: contactType === 'phone' && contactPrimary,
      });
      setContactModal(false);
    } catch (error) { AppAlert.error(t('couldNotSaveContact'), error.message || t('checkDetailsTryAgain')); }
    finally { setSavingContact(false); }
  };
  const confirmContact = (contact) => AppAlert.alert(
    contact.isActive ? t('pauseContactTitle') : t('confirmContactTitle'),
    contact.isActive
      ? t('pauseContactBody', { label: contact.label })
      : t('confirmContactBody', { value: contact.value || contact.phone, barangay: account.barangayName || t('barangay') }),
    [
      { text: t('cancel'), style: 'cancel' },
      { text: contact.isActive ? t('pause') : t('confirmAndActivate'), style: contact.isActive ? 'destructive' : 'default', onPress: async () => {
        try { await verifyBarangayContact(contact.id, !contact.isActive); }
        catch (error) { AppAlert.error(t('couldNotUpdateContact'), error.message || t('pleaseTryAgain')); }
      } },
    ],
  );

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('settings')} />

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <AccountHeader name={account.fullName} roleLabel={t('roleOfficial')} barangayName={account.barangayName}
          photoUrl={myPhotoUrl} onChangePhoto={changeMyPhoto} />

        <Section compact title={t('accountInformation')}>
          <InfoRow compact label={t('name')} value={account.fullName} />
          <Divider />
          <InfoRow compact label={t('position')} value={account.position || t('notSet')} />
          <Divider />
          <InfoRow compact label={t('barangay')} value={account.barangayName} />
        </Section>

        <Section compact title={t('notifications')}>
          {pushSupported ? <>
            <ToggleRow compact label={t('pushNotifications')} value={prefs.pushEnabled} onChange={setPushEnabled} />
            {pushRegistrationStatus !== 'idle' ? <Text style={styles.pushStatus}>{t(pushRegistrationStatusKey(pushRegistrationStatus))}</Text> : null}
            <Divider />
          </> : null}
          <LinkRow compact icon="inbox" label={t('notificationInbox')} onPress={() => navigation.navigate('NotificationInbox')} />
        </Section>

        <Section compact title={t('userAccessManagement')}>
          <LinkRow compact icon="users-cog" label={t('manageUsers')} onPress={() => navigation.navigate('ManageUsers')} />
          <Divider />
          <LinkRow compact icon="clipboard-list" label={t('auditLog')} onPress={() => navigation.navigate('AuditLogScreen')} />
        </Section>

        {account.role === 'barangay_official' && <Section compact title={t('contactInformation')}>
          <Text style={styles.contactHint}>{t('contactNumbersHint')}</Text>
          {locationSummary ? <Text style={styles.contactLocation}>{locationSummary}</Text> : null}
          {barangayContacts.map((contact, index) => <View key={contact.id}>
            {index > 0 && <Divider />}
            <View style={styles.contactRow}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.contactName}>{contact.label}</Text>
                <Text style={styles.contactDetail}>{t(`contactType_${contact.contactType || 'phone'}`)} · {contact.value || contact.phone}{contact.availability ? ` · ${contact.availability}` : ''}</Text>
                <View style={styles.chipRow}>
                  <Chip label={contact.isActive && contact.verifiedAt ? t('activeConfirmed') : t('awaitingContactConfirmation')} tone={contact.isActive && contact.verifiedAt ? 'success' : 'neutral'} />
                  {contact.isPrimary ? <Chip label={t('primary')} tone="info" /> : null}
                </View>
              </View>
              <View style={styles.contactActions}>
                <ActionButton compact variant="secondary" label={t('edit')} accessibilityLabel={t('editName', { name: contact.label })} onPress={() => editContact(contact)} />
                <ActionButton compact variant={contact.isActive ? 'dangerSoft' : 'primary'} label={contact.isActive ? t('pause') : t('confirm')}
                  accessibilityLabel={contact.isActive ? t('pauseName', { name: contact.label }) : t('confirmName', { name: contact.label })} onPress={() => confirmContact(contact)} />
              </View>
            </View>
          </View>)}
          <TouchableOpacity style={styles.addContact} onPress={() => editContact()} accessibilityRole="button">
            <FontAwesome5 name="plus" size={13} color={colors.primary} />
            <Text style={styles.addContactText}>{t('addContact')}</Text>
          </TouchableOpacity>
        </Section>}

        <AccessibilityGroup navigation={navigation} />
        <AboutGroup navigation={navigation} />
        <LogOutButton setSession={setSession} />
      </ScrollView>
      <Modal visible={contactModal} transparent animationType="slide" onRequestClose={() => setContactModal(false)}>
        <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.contactModal}>
              <Text style={styles.modalTitle} accessibilityRole="header">{editingContact ? t('editContactTitle') : t('addContactTitle')}</Text>
              <Text style={styles.inputLabel}>{t('contactLabel')}</Text>
              <TextInput value={contactLabel} onChangeText={setContactLabel} maxLength={100} style={styles.input} accessibilityLabel={t('contactLabel')} />
              <Text style={styles.inputLabel}>{t('contactType')}</Text>
              <View style={styles.typeChoices} accessibilityRole="radiogroup" accessibilityLabel={t('contactType')}>
                {['phone', 'email', 'facebook', 'messenger'].map((type) => (
                  <TouchableOpacity key={type} style={[styles.typeChoice, contactType === type && styles.typeChoiceSelected]}
                    onPress={() => { setContactType(type); if (type !== 'phone') setContactPrimary(false); }}
                    accessibilityRole="radio" accessibilityState={{ selected: contactType === type }}>
                    <Text style={[styles.typeChoiceText, contactType === type && styles.typeChoiceTextSelected]}>{t(`contactType_${type}`)}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.inputLabel}>{t(contactType === 'phone' ? 'phoneNumber' : 'contactValue')}</Text>
              <TextInput value={contactValue} onChangeText={setContactValue}
                keyboardType={contactType === 'phone' ? 'phone-pad' : contactType === 'email' ? 'email-address' : 'url'}
                autoCapitalize="none" autoCorrect={false} maxLength={contactType === 'phone' ? 24 : 500} style={styles.input}
                accessibilityLabel={t(contactType === 'phone' ? 'phoneNumber' : 'contactValue')} />
              <Text style={styles.inputLabel}>{t('availabilityOptional')}</Text>
              <TextInput value={contactAvailability} onChangeText={setContactAvailability} maxLength={120} placeholder={t('availabilityPlaceholder')} style={styles.input} accessibilityLabel={t('availabilityOptional')} />
              {contactType === 'phone' && <TouchableOpacity style={styles.primaryToggle} onPress={() => setContactPrimary((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: contactPrimary }}>
                <FontAwesome5 name={contactPrimary ? 'check-square' : 'square'} size={18} color={colors.primary} />
                <Text style={styles.toggleText}>{t('setAsPrimary')}</Text>
              </TouchableOpacity>}
              <Text style={styles.contactHint}>{t('contactNeedsConfirmation')}</Text>
              <View style={styles.modalActions}>
                <ActionButton variant="secondary" label={t('cancel')} onPress={() => setContactModal(false)} disabled={savingContact} style={{ flex: 1 }} />
                <ActionButton label={savingContact ? t('saving') : t('save')} onPress={saveContact} disabled={savingContact} style={{ flex: 1 }} />
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30 },
  pushStatus: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 18, marginHorizontal: 8, marginBottom: 6 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  contactHint: { color: colors.textSecondary, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, marginVertical: 8, paddingHorizontal: 8 },
  contactLocation: { color: colors.textPrimary, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium, marginHorizontal: 8, marginBottom: 4 },
  contactRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 8, gap: 10, flexWrap: 'wrap' },
  contactName: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  contactDetail: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  contactActions: { gap: 6 },
  typeChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  typeChoice: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface },
  typeChoiceSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  typeChoiceText: { color: colors.textSecondary, fontSize: typography.caption, fontFamily: font.medium },
  typeChoiceTextSelected: { color: colors.primary, fontFamily: font.semibold },
  addContact: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 8 },
  addContactText: { fontSize: typography.caption + 1, color: colors.primary, fontFamily: font.semibold },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlay },
  modalScroll: { flexGrow: 1, justifyContent: 'center', padding: spacing.screen },
  contactModal: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.card + 4 },
  modalTitle: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 12 },
  inputLabel: { fontSize: typography.caption + 1, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.sm, paddingHorizontal: 12, minHeight: 52, marginBottom: 12, color: colors.textPrimary, fontFamily: font.regular, fontSize: typography.detail, backgroundColor: colors.surfaceSunken },
  primaryToggle: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  toggleText: { fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
});
