// The one QRAlalay dialog look: a coloured band with the signature wave, a
// round illustration, a short title and message, and full-width actions.
// Used by DialogHost (AppAlert), AppModal, ReasonPromptModal and the export
// and filter sheets' confirmations.
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView,
  StyleSheet, TouchableOpacity, View, findNodeHandle } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Text from '../AppText';
import DialogIllustration, { TONE_COLORS } from './DialogIllustration';
import { colors, font, typography } from '../../constants/theme';

const LIGHT_WAVE = 'M0 14C60 6 120 6 190 16S320 30 400 12V44H0Z';
const MAIN_WAVE = 'M0 24C70 14 130 14 200 24S330 36 400 22V44H0Z';

// actions: [{ label, onPress, variant: 'primary' | 'danger' | 'secondary' | 'text', disabled, busy }]
export default function DialogFrame({ visible, tone = 'info', title, message, children, actions = [],
  onRequestClose, alert = false, testID }) {
  const titleRef = useRef(null);
  const palette = TONE_COLORS[tone] || TONE_COLORS.info;

  // Move screen-reader focus to the title when the dialog opens.
  useEffect(() => {
    if (!visible) return undefined;
    const timer = setTimeout(() => {
      const node = titleRef.current ? findNodeHandle(titleRef.current) : null;
      if (node) AccessibilityInfo.setAccessibilityFocus(node);
    }, 250);
    return () => clearTimeout(timer);
  }, [visible, title]);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent
      onRequestClose={onRequestClose || (() => {})}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.card} accessibilityViewIsModal testID={testID}
          accessibilityRole={alert ? 'alert' : undefined}>
          <View style={[styles.band, { backgroundColor: palette.band }]}>
            <Svg width="100%" height={34} viewBox="0 0 400 44" preserveAspectRatio="none" style={styles.wave}
              accessible={false} importantForAccessibility="no-hide-descendants">
              <Path d={LIGHT_WAVE} fill={palette.wave} opacity={0.7} />
              <Path d={MAIN_WAVE} fill={colors.background} />
            </Svg>
          </View>
          <View style={[styles.badge, { backgroundColor: palette.soft }]} accessible={false} importantForAccessibility="no-hide-descendants">
            {tone === 'progress'
              ? <ActivityIndicator size="large" color={palette.accent} />
              : <DialogIllustration tone={tone} />}
          </View>
          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            {title ? <Text ref={titleRef} style={styles.title} accessibilityRole="header">{title}</Text> : null}
            {message ? <Text style={styles.message}>{message}</Text> : null}
            {children}
          </ScrollView>
          {actions.length ? (
            <View style={styles.actions}>
              {actions.map((action, index) => <DialogButton key={`${action.label}-${index}`} {...action} />)}
            </View>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function DialogButton({ label, onPress, variant = 'primary', disabled, busy, accessibilityLabel }) {
  const filled = variant === 'primary' || variant === 'danger';
  const inactive = disabled || busy;
  return (
    <TouchableOpacity onPress={onPress} disabled={inactive} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel={accessibilityLabel || label}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      style={[styles.button, variant === 'primary' && styles.primary, variant === 'danger' && styles.danger,
        variant === 'secondary' && styles.secondary, variant === 'text' && styles.textButton, inactive && styles.inactive]}>
      {busy ? <ActivityIndicator color={filled ? colors.onPrimary : colors.primary} style={styles.spinner} /> : null}
      <Text style={[styles.buttonText, filled ? styles.filledText : styles.plainText]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: { width: '100%', maxWidth: 440, maxHeight: '92%', backgroundColor: colors.background, borderRadius: 28, overflow: 'hidden' },
  band: { height: 88, justifyContent: 'flex-end' },
  wave: { position: 'absolute', left: 0, right: 0, bottom: -1 },
  badge: { width: 92, height: 92, borderRadius: 46, borderWidth: 5, borderColor: colors.background, alignSelf: 'center',
    marginTop: -58, alignItems: 'center', justifyContent: 'center' },
  body: { flexGrow: 0 },
  bodyContent: { paddingHorizontal: 24, paddingTop: 10, paddingBottom: 4, alignItems: 'stretch' },
  title: { fontSize: typography.section, lineHeight: 30, fontFamily: font.bold, color: colors.textPrimary, textAlign: 'center' },
  message: { fontSize: typography.detail, lineHeight: 24, fontFamily: font.regular, color: colors.textSecondary,
    textAlign: 'center', marginTop: 6 },
  actions: { paddingHorizontal: 24, paddingTop: 14, paddingBottom: 22, gap: 8 },
  button: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', paddingHorizontal: 16 },
  primary: { backgroundColor: colors.primary },
  danger: { backgroundColor: colors.alertInk },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primaryBorder },
  textButton: { minHeight: 48 },
  inactive: { opacity: 0.5 },
  spinner: { marginRight: 8 },
  buttonText: { fontSize: typography.detail, fontFamily: font.semibold, textAlign: 'center' },
  filledText: { color: colors.onPrimary },
  plainText: { color: colors.primary },
});
