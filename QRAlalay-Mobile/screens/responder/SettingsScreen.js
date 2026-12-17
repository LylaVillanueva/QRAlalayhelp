import { spacing, colors } from '../../constants/theme';
import { changePhoto } from '../../utils/photos';
import React from 'react';
import { StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import TabBar from "../../components/tabs/ResponderTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import useNotificationPrefs from "../../hooks/useNotificationPrefs";
import { Section, Divider, ToggleRow, LinkRow, InfoRow } from "../../components/ui";
import { AccountHeader, AccessibilityGroup, AboutGroup, LogOutButton } from "../../components/SettingsParts";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import Text from "../../components/AppText";
import { pushRegistrationStatusKey } from '../../utils/pushRegistrationStatus';

export default function SettingsScreen({ navigation, setSession }) {
  const { t } = useAccessibilitySettings();
  const { account, myPhotoUrl, setAccountPhoto } = useAppData();
  const changeMyPhoto = () => changePhoto({ t, title: t('yourPhoto'), hasPhoto: !!myPhotoUrl, save: (image) => setAccountPhoto(account.id, image) });
  const { prefs, setPushEnabled, pushSupported, pushRegistrationStatus } = useNotificationPrefs();

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('settings')} />
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <AccountHeader name={account.fullName} roleLabel={t('roleResponder')} barangayName={account.barangayName}
          photoUrl={myPhotoUrl} onChangePhoto={changeMyPhoto} />

        <Section compact title={t('accountInformation')}>
          <InfoRow compact label={t('name')} value={account.fullName} />
          <Divider />
          <InfoRow compact label={t('position')} value={account.position || t('roleResponder')} />
          <Divider />
          <InfoRow compact label={t('barangay')} value={account.barangayName} />
        </Section>

        <Section compact title={t('notifications')}>
          {pushSupported ? <>
            <ToggleRow compact label={t('pushNotifications')} value={prefs.pushEnabled} onChange={setPushEnabled} />
            {pushRegistrationStatus !== 'idle' ? <Text style={styles.pushStatus}>{t(pushRegistrationStatusKey(pushRegistrationStatus))}</Text> : null}
            <Divider />
          </> : null}
          <LinkRow compact icon="inbox" label={t('notificationInbox')} onPress={() => navigation.navigate('NotificationInbox')} />
        </Section>

        <AccessibilityGroup navigation={navigation} />
        <AboutGroup navigation={navigation} />
        <LogOutButton setSession={setSession} />
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30 },
  pushStatus: { fontSize: 12, color: colors.textSecondary, marginHorizontal: 8, marginBottom: 6 },
});
