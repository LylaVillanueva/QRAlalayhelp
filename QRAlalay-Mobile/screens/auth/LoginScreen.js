import { typography, spacing, colors, font, radius } from "../../constants/theme";
import React, { useState, useRef, useEffect } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView, Platform, KeyboardAvoidingView, Keyboard, ActivityIndicator, Image } from 'react-native';
import BrandHeader, { BrandDots } from '../../components/BrandHeader';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, applyTokens, getDeviceId } from "../../services/api";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { AppAlert } from '../../services/dialog';
import { safeAuthErrorMessage } from '../../utils/networkErrors';

// Phone OTP needs a configured SMS provider in Supabase Auth. Until one is
// set up, only email sign-in is offered.
const PHONE_SIGN_IN_ENABLED = false;

export default function LoginPortal({ setSession, onBack, initialEmail = '', autoSend = false }) {
  const { t } = useAccessibilitySettings();
  const [method, setMethod] = useState('email'); // 'email' | 'phone'
  const [email, setEmail] = useState(initialEmail);
  const [phone, setPhone] = useState(''); // local digits only, e.g. "9171234567"
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const otpRefs = useRef([]);
  const preparedOtp = useRef(false);
  // When the welcome screen already collected the email, never ask for it
  // again: show a "sending" state, then the code entry. The email form only
  // appears if sending fails or the user taps "Change email".
  const [showEmailForm, setShowEmailForm] = useState(!(autoSend && initialEmail));
  const scrollRef = useRef(null);

  // Keep the focused field and the primary button visible above the keyboard.
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => scrollRef.current?.scrollToEnd({ animated: true }));
    return () => sub.remove();
  }, []);

  // -------------------------------------------------------------------------
  // Normalization — always produce a stable identifier string.
  // Email: trim + lowercase so "user@example.test " matches "user@example.test".
  // Phone: strip non-digits, drop a leading 0, then prefix +63.
  // -------------------------------------------------------------------------
  function normalizeIdentifier() {
    if (method === 'email') return email.trim().toLowerCase();
    const digits = phone.trim().replace(/[^0-9]/g, '');
    const local = digits.startsWith('0') ? digits.slice(1) : digits;
    return `+63${local}`;
  }

  function isValidIdentifier(id) {
    if (method === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id);
    return /^\+639\d{9}$/.test(id);
  }

  async function handleContinue() {
    if (loading) return;

    const id = normalizeIdentifier();

    if (!isValidIdentifier(id)) {
      setShowEmailForm(true);
      AppAlert.warning(
        method === 'email' ? t('invalidEmail') : t('invalidPhone'),
        method === 'email' ? t('invalidEmailBody') : t('invalidPhoneBody')
      );
      return;
    }

    // Request a one-time code for the account managed by the backend.
    setLoading(true);
    try {
      await api.sendOtp({ channel: method, identifier: id });
      preparedOtp.current = true;
      setOtp(['', '', '', '', '', '']);
      setOtpSent(true);
      AppAlert.email(
        t('checkYourEmail'),
        t('checkYourEmailBody')
      );
    } catch (err) {
      setShowEmailForm(true);
      AppAlert.error(t('unableSendCode'), safeAuthErrorMessage(err, t));
    } finally {
      setLoading(false);
    }
  }

  function handleOtpChange(value, index) {
    const clean = String(value || '').replace(/[^0-9]/g, '');
    if (clean.length > 1) {
      const digits = clean.slice(0, 6).split('');
      const newOtp = ['', '', '', '', '', ''];
      digits.forEach((d, i) => { newOtp[i] = d; });
      setOtp(newOtp);
      otpRefs.current[Math.min(digits.length, 5)]?.focus();
      return;
    }
    const newOtp = [...otp];
    newOtp[index] = clean;
    setOtp(newOtp);
    if (clean && index < 5) otpRefs.current[index + 1]?.focus();
  }

  function handleOtpKeyPress(e, index) {
    if (e.nativeEvent.key === 'Backspace' && !otp[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  }

  async function handleVerifyOtp() {
    if (loading) return;
    const id = normalizeIdentifier();
    const code = otp.join('');

    if (code.length < 6) {
      AppAlert.warning(t('incompleteCode'), t('incompleteCodeBody'));
      return;
    }

    // Verify the code with the backend and use the backend's user profile.
    if (!preparedOtp.current) {
      AppAlert.error(t('codeExpired'), t('codeExpiredBody'));
      return;
    }
    setLoading(true);
    try {
      const deviceId = await getDeviceId();
      const result = await api.verifyOtp({
        channel: method,
        identifier: id,
        otp: code,
        device: { deviceId, platform: Platform.OS === 'ios' ? 'ios' : 'android' },
      });

      await applyTokens({ accessToken: result.accessToken, refreshToken: result.refreshToken });
      setSession({ user: result.user });
    } catch (err) {
      if (['OTP_EXPIRED', 'OTP_LOCKED', 'OTP_NOT_FOUND'].includes(err.code)) {
        preparedOtp.current = false;
      }
      if (err.code === 'ACCOUNT_NOT_FOUND') {
        setOtpSent(false);
        setShowEmailForm(true);
        setOtp(['', '', '', '', '', '']);
        AppAlert.error(
          t('notRegisteredTitle'),
          t('notRegisteredBody')
        );
      } else {
        AppAlert.error(t('verificationFailed'), safeAuthErrorMessage(err, t));
      }
    } finally {
      setLoading(false);
    }
  }

  function switchMethod(newMethod) {
    setMethod(newMethod);
    setOtpSent(false);
    setOtp(['', '', '', '', '', '']);
    preparedOtp.current = false;
  }

  // The welcome screen collects the email; send the code with the same
  // handleContinue the Continue button uses, once, on arrival.
  const autoSent = useRef(false);
  useEffect(() => {
    if (autoSend && !autoSent.current && initialEmail) { autoSent.current = true; handleContinue(); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const identifier = normalizeIdentifier();
  const sending = !otpSent && !showEmailForm;

  function changeEmail() {
    if (loading) return;
    setOtpSent(false);
    setOtp(['', '', '', '', '', '']);
    preparedOtp.current = false;
    setShowEmailForm(true);
  }

  function goBack() {
    if (loading) return;
    if (otpSent) changeEmail(); else onBack?.();
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={otpSent ? t('enterYourCode') : t('signIn')} onBack={goBack} canvas={colors.surface} />
      {/* Android is edge-to-edge on SDK 57, so the window no longer resizes for
          the keyboard; padding works on both platforms. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView ref={scrollRef} contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          {sending ? (
            <View style={styles.sendingRow} accessibilityLiveRegion="polite">
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.intro}>{t('sendingCodeTo', { email: maskEmail(identifier) })}</Text>
            </View>
          ) : otpSent ? (
            <>
              <Text style={styles.intro}>{t('weSentCode')}</Text>
              <Text style={styles.sentTo} accessibilityLabel={t('codeSentTo', { email: identifier })}>{maskEmail(identifier)}</Text>
              <View style={styles.otpRow}>
                {otp.map((digit, index) => (
                  <TextInput
                    key={index}
                    ref={(ref) => (otpRefs.current[index] = ref)}
                    style={styles.otpBox}
                    value={digit}
                    onChangeText={(value) => handleOtpChange(value, index)}
                    onKeyPress={(e) => handleOtpKeyPress(e, index)}
                    keyboardType="number-pad"
                    maxLength={index === 0 ? 6 : 1}
                    textAlign="center"
                    accessibilityLabel={t('digitOfSix', { n: index + 1 })}
                    returnKeyType={index === 5 ? 'done' : 'next'}
                    onSubmitEditing={index === 5 ? handleVerifyOtp : undefined}
                  />
                ))}
              </View>
              <View style={styles.linkRow}>
                <Text style={styles.link} onPress={handleContinue} accessibilityRole="button">{t('resendCodeLink')}</Text>
                <Text style={styles.link} onPress={changeEmail} accessibilityRole="button">{t('changeEmail')}</Text>
              </View>
            </>
          ) : (
            <>
              <View style={styles.welcomeBlock}>
                <Image source={require('../../assets/qralalay-heart.png')} style={styles.heart} resizeMode="contain" accessible={false} />
                <Text style={styles.welcome} accessibilityRole="header">{t('welcome')}</Text>
                <BrandDots size={9} gap={7} style={styles.welcomeDots} />
                <Text style={styles.tagline} lang="fil">{t('tagline')}</Text>
              </View>
              {PHONE_SIGN_IN_ENABLED && (
                <View style={styles.methodToggle}>
                  <TouchableOpacity
                    style={[styles.methodButton, method === 'email' && styles.methodButtonActive]}
                    accessibilityRole="radio" accessibilityState={{ checked: method === 'email' }}
                    onPress={() => switchMethod('email')}
                  >
                    <Text style={[styles.methodButtonText, method === 'email' && styles.methodButtonTextActive]}>
                      {t('email')}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.methodButton, method === 'phone' && styles.methodButtonActive]}
                    accessibilityRole="radio" accessibilityState={{ checked: method === 'phone' }}
                    onPress={() => switchMethod('phone')}
                  >
                    <Text style={[styles.methodButtonText, method === 'phone' && styles.methodButtonTextActive]}>
                      {t('phone')}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
              {method === 'email' ? (
                <>
                  <Text style={styles.label} nativeID="emailLabel">{t('registeredEmail')}</Text>
                  <View style={styles.inputWrap}>
                  <FontAwesome5 name="envelope" size={16} color={colors.primary} />
                  <TextInput
                    style={styles.input}
                    accessibilityLabelledBy="emailLabel"
                    accessibilityLabel={t('emailAddress')}
                    placeholder="name@example.com"
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="email"
                    returnKeyType="send"
                    onSubmitEditing={handleContinue}
                    value={email}
                    onChangeText={setEmail}
                  />
                  </View>
                  <Text style={styles.hint}>{t('emailCodeHint')}</Text>
                </>
              ) : (
                <>
                  <Text style={styles.label}>{t('enterPhoneNumber')}</Text>
                  <View style={styles.phoneRow}>
                    <View style={styles.countryCode}>
                      <Text style={styles.countryCodeText}>+63</Text>
                    </View>
                    <TextInput
                      style={styles.phoneInput}
                      placeholder="9XX-XXX-XXXX"
                      accessibilityLabel={t('enterPhoneNumber')}
                      keyboardType="number-pad"
                      maxLength={10}
                      value={phone}
                      onChangeText={(value) => setPhone(value.replace(/[^0-9]/g, ''))}
                    />
                  </View>
                </>
              )}
            </>
          )}

          {!sending && (
            <TouchableOpacity
              style={[styles.button, loading && styles.buttonBusy]}
              accessibilityRole="button"
              activeOpacity={0.8}
              onPress={otpSent ? handleVerifyOtp : handleContinue}
              disabled={loading}
            >
              <Text style={styles.buttonText}>
                {otpSent
                  ? loading
                    ? t('verifying')
                    : t('verify')
                  : loading
                  ? t('sendingCode')
                  : t('signIn')}
              </Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// Show only a short account prefix and domain as a reminder, never as editable input.
function maskEmail(value) {
  const [user, domain] = String(value || '').split('@');
  if (!domain) return value;
  const keep = user.slice(0, Math.min(2, user.length));
  return `${keep}${'•'.repeat(Math.max(3, user.length - keep.length))}@${domain}`;
}

const styles = StyleSheet.create({
  tagline: { fontSize: typography.caption + 1, fontFamily: 'Poppins_500Medium', color: colors.primary, textAlign: 'center', marginTop: 4 },
  hint: { fontSize: typography.caption, lineHeight: 20, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, marginTop: 8 },
  container: { flex: 1, backgroundColor: colors.surface },
  welcomeBlock: { alignItems: 'center', marginBottom: 22 },
  heart: { width: 112, height: 112 },
  welcome: { fontFamily: font.bold, fontSize: typography.title, lineHeight: 38, color: colors.navy, letterSpacing: -0.6, marginTop: 6 },
  welcomeDots: { marginTop: 8, marginBottom: 12 },
  introCentered: { fontFamily: font.regular, fontSize: typography.detail + 1, lineHeight: 25, color: colors.textSecondary, textAlign: 'center' },
  inputWrap: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.lg, paddingHorizontal: 16, minHeight: 58, backgroundColor: colors.surface, marginBottom: 18 },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: spacing.screen, paddingBottom: 32, paddingTop: 8 },
  sendingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sentTo: { fontFamily: font.semibold, fontSize: typography.body, color: colors.textPrimary, marginTop: -18, marginBottom: 20 },
  linkRow: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  link: { fontFamily: font.semibold, color: colors.primary, fontSize: typography.detail, minHeight: 48, paddingVertical: 12 },
  intro: { fontFamily: font.regular, fontSize: typography.body, color: colors.textSecondary, lineHeight: 27, marginBottom: 24 },
  label: { fontFamily: 'Poppins_400Regular', fontSize: typography.body, color: colors.textSecondary, marginBottom: 10 },

  methodToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceSunken,
    borderRadius: 10,
    padding: 4,
    marginBottom: 20,
  },
  methodButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  methodButtonActive: {
    backgroundColor: colors.surface,
    shadowColor: colors.shadow,
    shadowOpacity: 0,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 0,
  },
  methodButtonText: { fontFamily: 'Poppins_500Medium', fontSize: typography.detail, color: colors.textSecondary },
  methodButtonTextActive: { color: colors.primary, fontFamily: 'Poppins_600SemiBold' },

  input: { flex: 1, fontFamily: font.regular, fontSize: typography.body, color: colors.textPrimary, minHeight: 56, paddingVertical: 0 },

  phoneRow: { flexDirection: 'row', marginBottom: 16 },
  countryCode: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    paddingHorizontal: 14,
    justifyContent: 'center',
    marginRight: 8,
    backgroundColor: colors.surfaceSunken,
  },
  countryCodeText: { fontSize: typography.body, fontWeight: '600' },
  phoneInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 8,
    padding: 16,
    fontFamily: 'Poppins_400Regular',
    fontSize: typography.body,
    minHeight: spacing.control,
    backgroundColor: colors.surfaceSunken,
  },

  otpRow: { flexDirection: 'row', gap: 8, justifyContent: 'space-between', marginBottom: 20 },
  otpBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 56,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.sm,
    fontSize: typography.section,
    fontFamily: font.semibold,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },

  button: {
    borderRadius: radius.lg,
    backgroundColor: colors.primary,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 8,
    shadowColor: colors.textSecondary,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0,
    shadowRadius: 4,
    elevation: 0,
    minHeight: spacing.control,
    justifyContent: 'center',
  },
  buttonText: { color: colors.onPrimary, fontSize: typography.body, fontFamily: font.semibold },
  buttonBusy: { backgroundColor: colors.primaryDark },
});
