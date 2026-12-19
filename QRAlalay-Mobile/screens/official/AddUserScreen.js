import { typography, spacing, colors } from '../../constants/theme';
import React, { useRef, useState } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import { Dropdown } from 'react-native-element-dropdown';
import { useAppData } from "../../contexts/AppDataContext";
import { Field } from "../../components/ui";
import AccountPhotoField from "../../components/AccountPhotoField";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';
import { accountErrorMessage } from '../../utils/accountErrors';

const ROLES = [
  { labelKey: 'roleGuardian', value: 'Guardian' },
  { labelKey: 'roleResponder', value: 'Barangay Responder' },
  { labelKey: 'roleOfficial', value: 'Barangay Official' },
];

const POSITIONS = [
  { labelKey: 'barangayCaptain', value: 'Barangay Captain' },
  { labelKey: 'barangaySecretary', value: 'Barangay Secretary' },
  { labelKey: 'barangayKagawad', value: 'Barangay Kagawad' },
];

export default function AddUser({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { addUser, account, setAccountPhoto } = useAppData();
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    firstName: '', lastName: '', phone: '', email: '', role: route.params?.role || 'Guardian', position: 'Barangay Secretary',
    barangay: account.barangayName || '', address: '',
  });
  const [photo, setPhoto] = useState(null);
  const [photoConsent, setPhotoConsent] = useState(false);
  // Once the account exists it is never created again: later taps only retry
  // the photo upload for this same account (no second invitation).
  const [created, setCreated] = useState(null); // { id, name, inviteMessage }
  const inFlight = useRef(false);

  const update = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const fullName = [form.firstName.trim(), form.lastName.trim()].filter(Boolean).join(' ');

  const finish = (account, photoSaved) => AppAlert.success(t('userCreated'),
    `${account.inviteMessage}${photoSaved ? ` ${t('accountPhotoSaved')}` : ''}`,
    [{ text: t('ok'), onPress: () => navigation.goBack() }]);

  async function uploadPhoto(target) {
    const closeProgress = AppAlert.progress(t('uploadingPhoto'), t('uploadingPhotoBody', { name: target.name }));
    try {
      await setAccountPhoto(target.id, photo);
      closeProgress();
      finish(target, true);
    } catch (err) {
      closeProgress();
      AppAlert.error(t('accountPhotoFailedTitle'), `${t('accountPhotoFailedBody', { name: target.name })}${err?.message ? `\n\n${err.message}` : ''}`, [
        { text: t('skipPhoto'), style: 'cancel', onPress: () => finish(target, false) },
        { text: t('tryAgain'), onPress: () => runSubmit(target) },
      ]);
    }
  }

  async function runSubmit(existing = created) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    try {
      if (existing) { await uploadPhoto(existing); return; }
      const result = await addUser({
        name: fullName,
        phone: form.phone ? `+63${form.phone}` : '',
        email: form.email.trim(),
        role: form.role,
        position: form.role === 'Barangay Official' ? form.position : '',
        barangay: form.barangay,
        address: form.address.trim(),
        status: 'Active',
      });
      const inviteMessage = `${result?.invitationSent === false
        ? t('pendingProfileInvitationMissing', { name: fullName })
        : t('inviteRequestAcceptedNotice', { email: form.email.trim(), name: fullName })}${form.role === 'Guardian' ? ` ${t('linkGuardianAfterCreate')}` : ''}`;
      const target = { id: result?.id, name: fullName, inviteMessage };
      if (!photo) { finish(target, false); return; }
      if (!target.id) {
        AppAlert.error(t('accountPhotoFailedTitle'), t('accountPhotoNoIdBody', { name: fullName }),
          [{ text: t('ok'), onPress: () => navigation.goBack() }]);
        return;
      }
      setCreated(target);
      await uploadPhoto(target);
    } catch (err) {
      AppAlert.error(t('couldNotCreateUser'), accountErrorMessage(err, t));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  function handleCreate() {
    if (submitting || inFlight.current) return;
    if (created) {
      if (!photo) { finish(created, false); return; }
      if (!photoConsent) { AppAlert.warning(t('accountPhoto'), t('accountPhotoConsentNeeded')); return; }
      runSubmit(created);
      return;
    }
    // Sign-in is by email code (phone sign-in is not configured), so the
    // email is required and the mobile number is optional contact detail.
    if (!form.firstName.trim() || !form.lastName.trim() || !form.email.trim()) {
      AppAlert.warning(t('missingInformation'), t('userNameEmailRequired'));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      AppAlert.warning(t('invalidEmail'), t('invalidEmailBody'));
      return;
    }
    if (form.phone && !/^9\d{9}$/.test(form.phone)) {
      AppAlert.warning(t('invalidPhone'), t('invalidPhoneBody'));
      return;
    }
    if (photo && !photoConsent) {
      AppAlert.warning(t('accountPhoto'), t('accountPhotoConsentNeeded'));
      return;
    }
    runSubmit(null);
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.content}>
        <Text style={styles.back} onPress={() => navigation.goBack()}>{t('back')}</Text>
        <Text style={styles.heading}>{t('addUserAccount')}</Text>
        <Text style={styles.subheading}>{t('personalInfoStep')}</Text>
        <View style={styles.progressRow}>
          <View style={[styles.progressBar, styles.progressBarActive]} />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {created ? (
          <View style={styles.createdBanner} accessible accessibilityRole="text">
            <Text style={styles.createdText}>{t('accountCreatedPhotoPending', { name: created.name })}</Text>
          </View>
        ) : null}
        <AccountPhotoField value={photo} onChange={setPhoto} consent={photoConsent} onConsentChange={setPhotoConsent} disabled={submitting} />
        <View pointerEvents={created ? 'none' : 'auto'} style={created ? styles.locked : null}>
        <Field label={t('enterFirstName')} required value={form.firstName} onChangeText={(v) => update('firstName', v)} />
        <Field label={t('enterLastName')} required value={form.lastName} onChangeText={(v) => update('lastName', v)} />
        <Field label={t('emailAddress')} required value={form.email} onChangeText={(v) => update('email', v)} placeholder="name@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" />
        <Text style={styles.fieldLabel}>{t('optionalPhoneNumber')}</Text>
        <View style={styles.phoneRow}>
            <View style={styles.countryCode}><Text style={styles.countryCodeText}>+63</Text></View>
            <TextInput style={styles.phoneInput} placeholder="9XX-XXX-XXXX" keyboardType="number-pad" maxLength={10} value={form.phone} onChangeText={(v) => update('phone', v.replace(/[^0-9]/g, ''))} />
        </View>

        <View style={styles.fieldWrap}>
          <Text style={styles.fieldLabel}>{t('selectUserRole')}<Text style={styles.required}>*</Text></Text>
          <Dropdown
            style={styles.pickerWrap}
            placeholderStyle={styles.dropdownPlaceholder}
            selectedTextStyle={styles.dropdownText}
            itemTextStyle={styles.dropdownText}
            fontFamily="Poppins_400Regular"
            data={ROLES.map((item) => ({ ...item, label: t(item.labelKey) }))}
            labelField="label"
            valueField="value"
            placeholder={t('selectType')}
            value={form.role}
            onChange={(item) => update('role', item.value)}
            iconColor={colors.textSecondary}
          />
        </View>

        {form.role === 'Barangay Official' && (
          <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t('position')}</Text>
            <Dropdown
              style={styles.pickerWrap}
              placeholderStyle={styles.dropdownPlaceholder}
              selectedTextStyle={styles.dropdownText}
              itemTextStyle={styles.dropdownText}
              fontFamily="Poppins_400Regular"
              data={POSITIONS.map((item) => ({ ...item, label: t(item.labelKey) }))}
              labelField="label"
              valueField="value"
              placeholder={t('selectPosition')}
              value={form.position}
              onChange={(item) => update('position', item.value)}
              iconColor={colors.textSecondary}
            />
          </View>
        )}


        <View style={styles.fieldWrap}>
          <Text style={styles.fieldLabel}>{t('barangay')}</Text>
          <View style={styles.readOnlyField}>
            <Text style={styles.readOnlyFieldText}>{form.barangay}</Text>
          </View>
        </View>

        </View>

        <TouchableOpacity style={[styles.button, styles.shadow]} disabled={submitting} onPress={handleCreate}
          accessibilityRole="button" accessibilityState={{ disabled: submitting, busy: submitting }}>
          <Text style={styles.buttonText}>{submitting ? (created ? t('uploadingPhoto') : t('creating'))
            : created ? t('retryPhotoUpload') : t('createUser')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.cancelButton} disabled={submitting} onPress={() => (created ? finish(created, false) : navigation.goBack())} accessibilityRole="button">
          <Text style={styles.cancelText}>{created ? t('finishWithoutPhoto') : t('cancel')}</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: 0, paddingTop: 4 },
  scrollContent: { padding: spacing.screen, paddingTop: 0, paddingBottom: 30 },
  back: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.primary, marginBottom: 4, minHeight: 48, paddingVertical: 4, marginTop: 0 },
  heading: { fontSize: typography.title, fontFamily: 'Poppins_600SemiBold', marginBottom: 4 },
  subheading: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, marginBottom: 8 },
  progressRow: { flexDirection: 'row', marginBottom: 24 },
  progressBar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border, marginRight: 6 },
  progressBarActive: { backgroundColor: colors.primary },
  fieldWrap: { marginBottom: spacing.field },
  fieldLabel: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, marginBottom: 10 },
  required: { color: colors.alertInk },
  pickerWrap: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, backgroundColor: colors.surfaceSunken, justifyContent: 'center', height: spacing.control },
  dropdownPlaceholder: { fontFamily: 'Poppins_400Regular', fontSize: typography.body, color: colors.textMuted },
  dropdownText: { fontFamily: 'Poppins_400Regular', fontSize: typography.body, color: colors.textPrimary },
  readOnlyField: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, backgroundColor: colors.border, justifyContent: 'center', height: spacing.control },
  readOnlyFieldText: { fontFamily: 'Poppins_400Regular', fontSize: typography.body, color: colors.textPrimary },
  phoneRow: { flexDirection: 'row', marginBottom: spacing.field  },
  countryCode: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 14, justifyContent: 'center', marginRight: 8, backgroundColor: colors.surfaceSunken },
  countryCodeText: { fontSize: typography.body, fontWeight: '600' },
  phoneInput: { flex: 1, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, backgroundColor: colors.surfaceSunken, fontSize: typography.body, fontFamily: 'Poppins_400Regular', minHeight: spacing.control },  
  shadow: { shadowColor: colors.shadow, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0, shadowRadius: 4, elevation: 0 },
  button: { borderRadius: 10, backgroundColor: colors.primarySoft, paddingVertical: 16, alignItems: 'center', marginTop: 10, marginBottom: 8, minHeight: spacing.control, justifyContent: 'center' },
  buttonText: { color: colors.primary, fontSize: typography.body, fontFamily: 'Poppins_500Medium' },
  cancelButton: { borderWidth: 0, borderColor: colors.border, borderRadius: 10, paddingVertical: 16, alignItems: 'center', marginTop: 10, minHeight: spacing.control, justifyContent: 'center', backgroundColor: colors.primarySoft },
  createdBanner: { backgroundColor: colors.successSoft, borderRadius: 14, padding: 12, marginBottom: 14 },
  createdText: { color: colors.successInk, fontFamily: 'Poppins_500Medium', fontSize: typography.caption },
  locked: { opacity: 0.6 },
  cancelText: { color: colors.primary, fontSize: typography.body, fontFamily: 'Poppins_500Medium' },
});
