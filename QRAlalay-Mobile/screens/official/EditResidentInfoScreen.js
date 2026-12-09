import { typography, spacing, colors, font, radius } from '../../constants/theme';
import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import { api } from '../../services/api';
import BrandHeader from '../../components/BrandHeader';
import ResidentPhotoField from '../../components/ResidentPhotoField';
import { ActionButton } from '../../components/CaseParts';
import ScreenState from '../../components/ScreenState';
import { photoErrorKey } from '../../constants/residentPhoto';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../../services/dialog';
import { CARE_CATEGORIES } from '../../utils/labels';

function isValidIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export default function EditResidentScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const resident = route.params?.resident;

  const [draft, setDraft] = useState({
    name: resident?.name || '',
    birthDate: resident?.birthDate || '',
    address: resident?.address || '',
    type: resident?.type || '',
  });
  const [saving, setSaving] = useState(false);
  // New photo (base64 JPEG). Residents registered before photos were required
  // must get one before their details can be saved.
  const [photo, setPhoto] = useState(null);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [photoConsentSource, setPhotoConsentSource] = useState('');
  const [photoConsentMethod, setPhotoConsentMethod] = useState('');
  const [photoError, setPhotoError] = useState(null);
  const [photoSaved, setPhotoSaved] = useState(false);

  if (!resident) {
    return <ScreenState error={t('residentNotFound')} onBack={() => navigation.goBack()} />;
  }

  const set = (key, value) => setDraft((current) => ({ ...current, [key]: value }));

  async function handleSave() {
    if (saving) return;
    if (!resident.photoUrl && !photo) {
      setPhotoError(t('photoRequired'));
      AppAlert.warning(t('residentPhoto'), t('photoRequired'));
      return;
    }
    if (photo && !photoSaved && (!photoConsent || !photoConsentSource || !photoConsentMethod)) {
      setPhotoError(t('photoConsentNeeded'));
      AppAlert.warning(t('residentPhoto'), t('photoConsentNeeded'));
      return;
    }
    if (!draft.name?.trim()) { AppAlert.warning(t('fullNameRequired')); return; }
    const trimmedBirthDate = draft.birthDate.trim();
    if (trimmedBirthDate && !isValidIsoDate(trimmedBirthDate)) {
      AppAlert.warning(t('invalidDate'), t('invalidDateBody')); return;
    }

    setSaving(true);
    try {
      if (photo && !photoSaved) {
        // Upload and confirm the photo first: the backend refuses detail edits
        // for an active resident with no photo on file.
        const result = await api.setResidentPhoto(resident.id, photo, {
          source: photoConsentSource,
          method: photoConsentMethod,
          authorityConfirmed: true,
        });
        if (!result?.photo_url) throw new Error(t('photoNotStored'));
        setPhotoSaved(true);
      }
      await api.updateResident(resident.id, {
        fullName: draft.name.trim(),
        homeAddress: draft.address,
        ...(draft.type && draft.type !== resident.type ? { residentType: draft.type } : {}),
        ...(trimmedBirthDate !== (resident.birthDate || '') ? { dateOfBirth: trimmedBirthDate || null } : {}),
      });
      // ProfileScreen reloads from the backend when it regains focus.
      AppAlert.success(t('residentUpdated'), t('residentUpdatedBody'));
      navigation.goBack();
    } catch (err) {
      AppAlert.error(t('couldNotSaveResident'), err.code === 'BACKEND_UPDATE_PENDING'
        ? t('editBackendPendingBody')
        : photoErrorKey(err.code) ? t(photoErrorKey(err.code)) : err.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('editResident')} subtitle={resident.name} onBack={() => navigation.goBack()} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <ResidentPhotoField value={photo} existingUri={resident.photoUrl} residentName={resident.name} error={photoError} disabled={saving}
            consent={photoConsent} onConsentChange={(value) => { setPhotoConsent(value); if (value) setPhotoError(null); }}
            consentSource={photoConsentSource} onConsentSourceChange={(value) => { setPhotoConsentSource(value); setPhotoConsent(false); }}
            consentMethod={photoConsentMethod} onConsentMethodChange={(value) => { setPhotoConsentMethod(value); setPhotoConsent(false); }}
            onChange={(image) => { setPhoto(image); setPhotoSaved(false); setPhotoError(null); }} />
          <Field label={t('fullName')} required value={draft.name} onChangeText={(v) => set('name', v)} autoCapitalize="words" />
          <Field label={t('birthday')} value={draft.birthDate} onChangeText={(v) => set('birthDate', v)} placeholder={t('datePlaceholder')} keyboardType="numbers-and-punctuation" />
          <Field label={t('homeAddress')} value={draft.address} onChangeText={(v) => set('address', v)} multiline />
          <View style={styles.fieldWrap}>
            <Text style={styles.fieldLabel} accessibilityRole="header">{t('residentType')}</Text>
            <View style={styles.categoryRow} accessibilityRole="radiogroup">
              {CARE_CATEGORIES.map((category) => {
                const selected = draft.type === category.value;
                return <TouchableOpacity key={category.value} onPress={() => set('type', category.value)} disabled={saving}
                  accessibilityRole="radio" accessibilityState={{ checked: selected }} style={[styles.categoryChip, selected && styles.categoryChipOn]}>
                  <Text style={[styles.categoryText, selected && styles.categoryTextOn]}>{t(category.key)}</Text>
                </TouchableOpacity>;
              })}
            </View>
          </View>

          {resident.guardianName ? (
            <View style={styles.readOnly} accessible accessibilityLabel={`${t('guardian')}: ${resident.guardianName}${resident.guardianContact ? `, ${resident.guardianContact}` : ''}`}>
              <Text style={styles.readOnlyLabel}>{t('guardian')}</Text>
              <Text style={styles.readOnlyValue}>{resident.guardianName}{resident.guardianContact ? ` · ${resident.guardianContact}` : ''}</Text>
              <Text style={styles.readOnlyHint}>{t('guardianChangeHint')}</Text>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.bottomBar}>
        <ActionButton label={saving ? t('saving') : t('saveChanges')} icon="check" onPress={handleSave} disabled={saving} />
        <ActionButton label={t('cancel')} variant="secondary" onPress={() => navigation.goBack()} disabled={saving} />
      </View>
    </SafeAreaView>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType, required, multiline, autoCapitalize }) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>
        {label}{required && <Text style={styles.required}>*</Text>}
      </Text>
      <TextInput
        style={[styles.input, multiline && styles.multiline]}
        value={value || ''}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        keyboardType={keyboardType}
        multiline={multiline}
        autoCapitalize={autoCapitalize}
        accessibilityLabel={label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen, paddingTop: 8, paddingBottom: 24 },
  fieldWrap: { marginBottom: spacing.field },
  fieldLabel: { fontSize: typography.body, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 10 },
  required: { color: colors.alertInk },
  input: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, backgroundColor: colors.surfaceSunken, fontFamily: font.regular, fontSize: typography.body, minHeight: spacing.control, color: colors.textPrimary },
  multiline: { paddingTop: 14, minHeight: 88, textAlignVertical: 'top' },
  readOnly: { borderRadius: radius.md, backgroundColor: colors.surface, padding: 14, gap: 2 },
  readOnlyLabel: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  readOnlyValue: { fontSize: typography.detail, fontFamily: font.medium, color: colors.textPrimary },
  readOnlyHint: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, marginTop: 4 },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryChip: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong,
    backgroundColor: colors.surface, justifyContent: 'center' },
  categoryChipOn: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  categoryText: { fontSize: typography.caption, fontFamily: font.medium, color: colors.textPrimary },
  categoryTextOn: { color: colors.primary, fontFamily: font.semibold },
  bottomBar: { paddingHorizontal: spacing.screen, paddingTop: 12, paddingBottom: 16, gap: 8, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
});
