import { typography, spacing, colors, font, radius, shadow } from '../../constants/theme';
import React from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import { useAccessibilitySettings, FONT_SCALES, FONT_FAMILIES, LANGUAGES } from "../../contexts/AccessibilitySettingsContext";

const CONFIG = {
  fontSize: {
    titleKey: 'fontSize',
    noteKey: 'fontSizeNote',
    options: FONT_SCALES,
    getSelected: (s) => s.fontScaleKey,
    setSelected: (s, key) => s.setFontScaleKey(key),
  },
  fontFamily: {
    titleKey: 'font',
    noteKey: 'fontFamilyNote',
    options: FONT_FAMILIES,
    getSelected: (s) => s.fontFamilyKey,
    setSelected: (s, key) => s.setFontFamilyKey(key),
  },
  language: {
    titleKey: 'language',
    noteKey: 'languageNote',
    options: LANGUAGES,
    getSelected: (s) => s.languageKey,
    setSelected: (s, key) => s.setLanguageKey(key),
  },
};

export default function AccessibilityOptionsScreen({ route, navigation }) {
  const type = route.params?.type || 'fontSize';
  const config = CONFIG[type] || CONFIG.fontSize;
  const settings = useAccessibilitySettings();
  const selected = config.getSelected(settings);

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={settings.t(config.titleKey)} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={styles.content}>
        <Text style={styles.note}>{settings.t(config.noteKey)}</Text>
      </View>

      <View style={styles.card}>
        {config.options.map((option, index) => {
          const isSelected = option.key === selected;
          return (
            <TouchableOpacity
              key={option.key}
              style={[styles.row, index > 0 && styles.rowDivider]}
              onPress={() => config.setSelected(settings, option.key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: isSelected }}
              accessibilityLabel={settings.t(option.labelKey)}
            >
              <Text style={[styles.rowLabel, type === 'fontSize' && { fontSize: (typography.body * option.value) / (settings.fontScale || 1) }]}>{settings.t(option.labelKey)}</Text>
              {isSelected && <FontAwesome5 name="check-circle" size={18} color={colors.primary} solid />}
            </TouchableOpacity>
          );
        })}
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: 4 , paddingTop: 4 },
  back: { fontSize: typography.body, fontFamily: font.regular, color: colors.primary, marginBottom: 4, minHeight: 48, paddingVertical: 4, marginTop: 0 },
  heading: { fontSize: typography.title, fontFamily: font.bold, marginBottom: 8 },
  note: { fontSize: typography.caption + 1, fontFamily: font.regular, color: colors.textSecondary, lineHeight: Math.ceil(typography.caption * 1.5), marginBottom: 10 },
  card: {
    marginHorizontal: spacing.screen, borderWidth: 0, borderColor: colors.border, borderRadius: radius.lg,
    backgroundColor: colors.surface, ...shadow.card,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 16, minHeight: 56, gap: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  rowLabel: { fontSize: typography.body, fontFamily: font.medium, color: colors.textPrimary },
});
