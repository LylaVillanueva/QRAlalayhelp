// Required resident photo: take one with the camera or upload from the
// gallery, see a clear preview, then retake or replace it. Used by resident
// registration and by the edit screen for residents who have no photo yet.
//
// `value` is the newly picked photo (base64 JPEG from utils/photos.js);
// `existingUri` is a photo already on file (signed private URL).
// When `onConsentChange` is given, a newly picked photo also needs the
// official to confirm the resident or guardian agreed to it. This is
// checked on the device only; the backend does not record it yet.
import React, { useState } from 'react';
import { View, Image, TouchableOpacity, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { pickPhoto } from '../utils/photos';
import { colors, font, radius, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';
import { AppAlert } from '../services/dialog';

export default function ResidentPhotoField({ value, existingUri, onChange, error, disabled, residentName, consent, onConsentChange, consentSource, onConsentSourceChange, consentMethod, onConsentMethodChange }) {
  const { t } = useAccessibilitySettings();
  const [busy, setBusy] = useState(false);
  const previewUri = value ? `data:image/jpeg;base64,${value}` : existingUri || null;
  const consentReady = !!consent && !!consentSource && !!consentMethod;

  async function choose(source) {
    if (busy || disabled) return;
    if (onConsentChange && !consentReady) {
      AppAlert.warning(t('residentPhoto'), t('photoConsentNeeded'));
      return;
    }
    setBusy(true);
    try {
      const image = await pickPhoto(Platform.OS === 'web' ? 'library' : source, t);
      if (image) onChange(image);
    } catch (err) {
      AppAlert.error(t('photoNotAdded'), err?.message || t('pleaseTryAgain'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label} nativeID="residentPhotoLabel">
        {t('residentPhoto')}<Text style={styles.required}>*</Text>
      </Text>

      <View style={styles.row}>
        <View style={[styles.frame, !previewUri && styles.frameEmpty, error && !previewUri && styles.frameError]}>
          {busy ? (
            <ActivityIndicator color={colors.primary} />
          ) : previewUri ? (
            <Image source={{ uri: previewUri }} style={styles.preview} resizeMode="cover"
              accessible accessibilityRole="image" accessibilityLabel={residentName ? t('photoOfName', { name: residentName }) : t('residentPhoto')} />
          ) : (
            <View style={styles.empty} accessible accessibilityLabel={t('noPhotoYet')}>
              <FontAwesome5 name="user" size={34} color={colors.textMuted} solid />
              <Text style={styles.emptyText}>{t('noPhotoYet')}</Text>
            </View>
          )}
        </View>

        <View style={styles.actions}>
          <TouchableOpacity style={[styles.button, styles.primary, (busy || disabled || (onConsentChange && !consentReady)) && styles.dim]} onPress={() => choose('camera')}
            disabled={busy || disabled || (onConsentChange && !consentReady)} accessibilityRole="button"
            accessibilityLabel={previewUri ? t('retakePhoto') : t('takePhoto')}>
            <FontAwesome5 name="camera" size={16} color={colors.onPrimary} />
            <Text style={styles.primaryText}>{previewUri ? t('retake') : t('takePhoto')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.button, styles.ghost, (busy || disabled || (onConsentChange && !consentReady)) && styles.dim]} onPress={() => choose('library')}
            disabled={busy || disabled || (onConsentChange && !consentReady)} accessibilityRole="button"
            accessibilityLabel={previewUri ? t('replaceFromGallery') : t('uploadFromGallery')}>
            <FontAwesome5 name="image" size={16} color={colors.primary} />
            <Text style={styles.ghostText}>{previewUri ? t('replace') : t('upload')}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {error ? (
        <View style={styles.errorRow} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <FontAwesome5 name="exclamation-circle" size={14} color={colors.alertInk} solid />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : (
        <View style={styles.noteRow}>
          <FontAwesome5 name="lock" size={12} color={colors.textSecondary} />
          <Text style={styles.note}>{t('photoPrivateNote')}</Text>
        </View>
      )}

      {onConsentChange ? (
        <View style={styles.consentSection}>
          {/* Consent and authority wording is intentionally kept in English until the
              corresponding Filipino notice has completed adviser review. */}
          <Text style={styles.consentNotice}>
            Before capture or upload, explain that this photo is stored privately for resident identification and assistance, is available only to authorized QRAlalay users, and is not shown on the public QR page.
          </Text>
          <Text style={styles.consentHeading}>Who gave consent?</Text>
          <View style={styles.choiceRow}>
            <TouchableOpacity style={[styles.choice, consentSource === 'resident' && styles.choiceSelected]} onPress={() => { onConsentSourceChange?.('resident'); onConsentChange(false); }} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: consentSource === 'resident' }}>
              <Text style={[styles.choiceText, consentSource === 'resident' && styles.choiceTextSelected]}>Resident</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.choice, consentSource === 'authorized_representative' && styles.choiceSelected]} onPress={() => { onConsentSourceChange?.('authorized_representative'); onConsentChange(false); }} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: consentSource === 'authorized_representative' }}>
              <Text style={[styles.choiceText, consentSource === 'authorized_representative' && styles.choiceTextSelected]}>Authorized representative</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.consentHeading}>How was consent confirmed?</Text>
          <View style={styles.choiceRow}>
            <TouchableOpacity style={[styles.choice, consentMethod === 'in_person_verbal' && styles.choiceSelected]} onPress={() => { onConsentMethodChange?.('in_person_verbal'); onConsentChange(false); }} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: consentMethod === 'in_person_verbal' }}>
              <Text style={[styles.choiceText, consentMethod === 'in_person_verbal' && styles.choiceTextSelected]}>In person, verbally</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.choice, consentMethod === 'written_consent' && styles.choiceSelected]} onPress={() => { onConsentMethodChange?.('written_consent'); onConsentChange(false); }} disabled={disabled} accessibilityRole="radio" accessibilityState={{ selected: consentMethod === 'written_consent' }}>
              <Text style={[styles.choiceText, consentMethod === 'written_consent' && styles.choiceTextSelected]}>Written consent reviewed</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.consentRow} onPress={() => onConsentChange(!consent)} disabled={disabled || !consentSource || !consentMethod}
            accessibilityRole="checkbox" accessibilityState={{ checked: !!consent, disabled: !!disabled || !consentSource || !consentMethod }}
            accessibilityLabel="I confirmed the selected consent source and method, including the representative's authority where applicable.">
            <View style={[styles.box, consent && styles.boxChecked]}>
              {consent ? <FontAwesome5 name="check" size={12} color={colors.onPrimary} solid /> : null}
            </View>
            <Text style={styles.consentText}>I confirmed the selected source and method, and verified the representative’s authority where applicable.</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

const SIDE = 116;
const styles = StyleSheet.create({
  wrap: { marginBottom: 24 },
  label: { fontSize: typography.body, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 10 },
  required: { color: colors.alertInk },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, flexWrap: 'wrap' },
  frame: { width: SIDE, height: SIDE, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  frameEmpty: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.borderStrong, backgroundColor: colors.surfaceSunken },
  frameError: { borderColor: colors.alertInk },
  preview: { width: SIDE, height: SIDE },
  empty: { alignItems: 'center', gap: 6 },
  emptyText: { fontSize: typography.caption, fontFamily: font.medium, color: colors.textSecondary },
  actions: { flex: 1, minWidth: 150, gap: 10 },
  button: { minHeight: 48, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  primary: { backgroundColor: colors.primary },
  ghost: { backgroundColor: colors.primarySoft },
  dim: { opacity: 0.6 },
  primaryText: { color: colors.onPrimary, fontFamily: font.semibold, fontSize: typography.detail },
  ghostText: { color: colors.primary, fontFamily: font.semibold, fontSize: typography.detail },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  errorText: { flex: 1, color: colors.alertInk, fontFamily: font.medium, fontSize: typography.caption },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, marginTop: 8 },
  consentSection: { marginTop: 14, padding: 14, borderRadius: radius.md, backgroundColor: colors.surfaceSunken, gap: 8 },
  consentNotice: { color: colors.textSecondary, fontFamily: font.regular, fontSize: typography.caption, lineHeight: 20 },
  consentHeading: { color: colors.textPrimary, fontFamily: font.semibold, fontSize: typography.caption, marginTop: 4 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 42, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.borderStrong, justifyContent: 'center', backgroundColor: colors.surface },
  choiceSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  choiceText: { color: colors.textSecondary, fontFamily: font.medium, fontSize: typography.caption },
  choiceTextSelected: { color: colors.primary },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  boxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  consentText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium, color: colors.textPrimary },
  note: { flex: 1, color: colors.textSecondary, fontFamily: font.regular, fontSize: typography.caption },
});
