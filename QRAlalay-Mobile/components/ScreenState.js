import React from 'react';
import { ActivityIndicator, TouchableOpacity, View } from 'react-native';
import Text from './AppText';
import { font, typography, colors } from '../constants/theme';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAccessibilitySettings } from '../contexts/AccessibilitySettingsContext';

export default function ScreenState({ loading, error, onBack, onRetry }) {
  const { t } = useAccessibilitySettings();
  return <SafeAreaView style={{ flex: 1, backgroundColor: colors.background, padding: 24, paddingTop: 4 }}>
    {onBack && <Text onPress={onBack} accessibilityRole="button" style={{ fontFamily: font.regular, fontSize: typography.body, color: colors.primary, marginBottom: 4, paddingVertical: 12, minHeight: 48 }}>{t('back')}</Text>}
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16 }}>
      {loading ? <ActivityIndicator color={colors.primary} accessibilityLabel={t('loading')} /> : <Text style={{ fontFamily: font.regular, fontSize: typography.body, textAlign: 'center' }}>{error || t('recordNotFound')}</Text>}
      {!loading && onRetry && <TouchableOpacity onPress={onRetry} accessibilityRole="button" style={{ minHeight: 48, justifyContent: 'center' }}><Text style={{ fontFamily: font.medium, fontSize: typography.body, color: colors.primary, padding: 16 }}>{t('tryAgain')}</Text></TouchableOpacity>}
    </View>
  </SafeAreaView>;
}
