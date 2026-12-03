import { typography, spacing, colors } from "../../constants/theme";
import React from 'react';
import { View, StyleSheet, ScrollView, Linking } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import { PRIVACY_POLICY, TERMS_OF_SERVICE, EFFECTIVE_DATE, ABOUT_QRALALAY } from "../../constants/legalContent";
import { AppAlert } from '../../services/dialog';

// The document text itself stays in English: a legal translation needs review.
const DOCS = {
  privacy: { titleKey: 'privacyPolicy', sections: PRIVACY_POLICY },
  terms: { titleKey: 'termsOfServiceShort', sections: TERMS_OF_SERVICE },
  about: { titleKey: 'aboutQralalay', sections: ABOUT_QRALALAY },
};

export default function LegalScreen({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const doc = DOCS[route.params?.type] || DOCS.privacy;

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t(doc.titleKey)} subtitle={t('effectiveDate', { date: EFFECTIVE_DATE })} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {doc.sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text style={styles.sectionHeading} accessibilityRole="header">{section.heading}</Text>
            <Text style={styles.sectionBody}>{section.body}</Text>
            {section.email ? (
              <Text
                accessibilityRole="link"
                style={styles.sectionLink}
                onPress={() => Linking.openURL(`mailto:${section.email}`).catch(() => AppAlert.error(t('unableOpenEmail'), section.email))}
              >
                {section.email}
              </Text>
            ) : null}
            {section.website ? (
              <Text
                accessibilityRole="link"
                style={styles.sectionLink}
                onPress={() => Linking.openURL(section.website).catch(() => AppAlert.error(t('unableOpenLink'), section.website))}
              >
                {section.website}
              </Text>
            ) : null}
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.screen, paddingBottom: 4 , paddingTop: 4 },
  back: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.primary, marginBottom: 4, minHeight: 48, paddingVertical: 4, marginTop: 0 },
  heading: { fontSize: typography.title, fontFamily: 'Poppins_700Bold' , marginBottom: 8 },
  effective: { fontSize: typography.caption, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, marginTop: 4 },
  scrollContent: { padding: spacing.screen, paddingTop: 8, paddingBottom: 40 },
  section: { marginBottom: 20 },
  sectionHeading: { fontSize: typography.section, fontFamily: 'Poppins_600SemiBold', color: colors.textPrimary, marginBottom: 6 },
  sectionBody: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.textSecondary, lineHeight: Math.ceil(typography.body * 1.5) },
  sectionLink: { fontSize: typography.body, fontFamily: 'Poppins_400Regular', color: colors.primary, lineHeight: Math.ceil(typography.body * 1.5), textDecorationLine: 'underline' },
});
