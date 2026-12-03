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
import { View, Image, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Platform } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { pickPhoto } from '../utils/photos';
import { colors, font, radius, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export default function ResidentPhotoField({ value, existingUri, onChange, error, disabled, residentName, consent, onConsentChange }) {
  const { t } = useAccessibilitySettings();
  const [busy, setBusy] = useState(false);
  const previewUri = value ? `data:image/jpeg;base64,${value}` : existingUri || null;

  async function choose(source) {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const image = await pickPhoto(Platform.OS === 'web' ? 'library' : source, t);
      if (image) onChange(image);
    } catch (err) {
      Alert.alert(t('photoNotAdded'), err?.message || t('pleaseTryAgain'));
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
          <TouchableOpacity style={[styles.button, styles.primary, (busy || disabled) && styles.dim]} onPress={() => choose('camera')}
            disabled={busy || disabled} accessibilityRole="button"
            accessibilityLabel={previewUri ? t('retakePhoto') : t('takePhoto')}>
            <FontAwesome5 name="camera" size={16} color={colors.onPrimary} />
            <Text style={styles.primaryText}>{previewUri ? t('retake') : t('takePhoto')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.button, styles.ghost, (busy || disabled) && styles.dim]} onPress={() => choose('library')}
            disabled={busy || disabled} accessibilityRole="button"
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

      {value && onConsentChange ? (
        <TouchableOpacity style={styles.consentRow} onPress={() => onConsentChange(!consent)} disabled={disabled}
          accessibilityRole="checkbox" accessibilityState={{ checked: !!consent, disabled: !!disabled }}
          accessibilityLabel={t('photoConsent')}>
          <View style={[styles.box, consent && styles.boxChecked]}>
            {consent ? <FontAwesome5 name="check" size={12} color={colors.onPrimary} solid /> : null}
          </View>
          <Text style={styles.consentText}>{t('photoConsent')}</Text>
        </TouchableOpacity>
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
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  boxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  consentText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium, color: colors.textPrimary },
  note: { flex: 1, color: colors.textSecondary, fontFamily: font.regular, fontSize: typography.caption },
});
