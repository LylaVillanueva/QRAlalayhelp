// Optional profile photo for a new staff or guardian account (Add User):
// take a photo or choose one, preview it, replace or remove it, and confirm
// the person agreed. The photo is uploaded only after the account exists.
import React, { useState } from 'react';
import { Image, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from './AppText';
import { pickPhoto } from '../utils/photos';
import { AppAlert } from '../services/dialog';
import { brandTones, colors, font, radius, typography } from '../constants/theme';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export default function AccountPhotoField({ value, onChange, consent, onConsentChange, disabled }) {
  const { t } = useAccessibilitySettings();
  const [busy, setBusy] = useState(false);
  const choose = async (source) => {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const image = await pickPhoto(Platform.OS === 'web' ? 'library' : source, t);
      if (image) { onChange(image); onConsentChange(false); }
    } catch (error) {
      AppAlert.error(t('photoNotAdded'), error?.message || t('pleaseTryAgain'));
    } finally {
      setBusy(false);
    }
  };
  const uri = value ? `data:image/jpeg;base64,${value}` : null;
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.previewWrap} accessible accessibilityRole="image"
          accessibilityLabel={uri ? t('accountPhotoChosen') : t('accountPhotoNone')}>
          {uri ? <Image source={{ uri }} style={styles.preview} /> : (
            <View style={[styles.preview, styles.placeholder]}>
              <FontAwesome5 name="user" size={30} color={colors.brand} solid />
            </View>
          )}
          <View style={styles.plus}><FontAwesome5 name={uri ? 'check' : 'plus'} size={12} color={colors.navy} /></View>
        </View>
        <View style={styles.actions}>
          <Text style={styles.title}>{t('accountPhoto')} <Text style={styles.optional}>· {t('optional')}</Text></Text>
          {Platform.OS !== 'web' ? (
            <TouchableOpacity style={[styles.button, styles.primary]} onPress={() => choose('camera')} disabled={busy || disabled}
              accessibilityRole="button" accessibilityState={{ disabled: busy || disabled }}>
              <FontAwesome5 name="camera" size={14} color={colors.onPrimary} />
              <Text style={styles.primaryText}>{uri ? t('retakePhoto') : t('takePhoto')}</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity style={[styles.button, styles.secondary]} onPress={() => choose('library')} disabled={busy || disabled}
            accessibilityRole="button" accessibilityState={{ disabled: busy || disabled }}>
            <FontAwesome5 name="images" size={14} color={colors.primary} />
            <Text style={styles.secondaryText}>{uri ? t('replaceFromGallery') : t('chooseFromGallery')}</Text>
          </TouchableOpacity>
          {uri ? (
            <TouchableOpacity onPress={() => { onChange(null); onConsentChange(false); }} disabled={disabled} style={styles.remove} accessibilityRole="button">
              <Text style={styles.removeText}>{t('removePhoto')}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
      {uri ? (
        <TouchableOpacity style={styles.consent} onPress={() => onConsentChange(!consent)} disabled={disabled}
          accessibilityRole="checkbox" accessibilityState={{ checked: !!consent }}>
          <View style={[styles.box, consent && styles.boxOn]}>{consent ? <FontAwesome5 name="check" size={11} color={colors.onPrimary} /> : null}</View>
          <Text style={styles.consentText}>{t('accountPhotoConsent')}</Text>
        </TouchableOpacity>
      ) : null}
      <View style={styles.note}>
        <FontAwesome5 name="lock" size={12} color={colors.textSecondary} style={styles.noteIcon} />
        <Text style={styles.noteText}>{t('accountPhotoPrivacy')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 14, marginBottom: 20, gap: 12 },
  row: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  previewWrap: { width: 92, height: 92 },
  preview: { width: 92, height: 92, borderRadius: 46 },
  placeholder: { backgroundColor: brandTones.blue.soft, borderWidth: 3, borderStyle: 'dashed', borderColor: brandTones.blue.wave, alignItems: 'center', justifyContent: 'center' },
  plus: { position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: colors.warning, borderWidth: 3, borderColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  actions: { flex: 1, gap: 8 },
  title: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.textPrimary },
  optional: { fontFamily: font.regular, color: colors.textSecondary },
  button: { minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 10 },
  primary: { backgroundColor: colors.brand },
  secondary: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.primaryBorder },
  primaryText: { color: colors.onPrimary, fontFamily: font.semibold, fontSize: typography.caption },
  secondaryText: { color: colors.primary, fontFamily: font.semibold, fontSize: typography.caption },
  remove: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start' },
  removeText: { color: colors.alertInk, fontFamily: font.semibold, fontSize: typography.caption - 1 },
  consent: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', minHeight: 44 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  consentText: { flex: 1, fontSize: typography.caption, lineHeight: 20, fontFamily: font.regular, color: colors.textPrimary },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  noteIcon: { marginTop: 4 },
  noteText: { flex: 1, fontSize: typography.caption - 1, lineHeight: 19, fontFamily: font.regular, color: colors.textSecondary },
});
