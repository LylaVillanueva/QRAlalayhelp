import { colors, font, spacing, typography, radius, shadow } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import { incidentLocationSummary, sortAlertsByPriority } from '../../utils/models';
import { observationLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import React, { useMemo } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import BrandHeader from "../../components/BrandHeader";
import { Greeting } from "../../components/DashboardParts";
import { ActionButton, Chip, EmptyState, InfoLine, SectionHeader, TONES, observationTone, stageTone, StatStrip } from "../../components/CaseParts";
import { SafeAreaView } from 'react-native-safe-area-context';
import ObservationActions from "../../components/ObservationActions";
import { FontAwesome5 } from '@expo/vector-icons';
import TabBar from "../../components/tabs/GuardianTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import ActivePublicRequestBanner from '../../components/ActivePublicRequestBanner';

export default function HomeScreen({ navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, users, residents, account, notifications = [] } = useAppData();

  const guardianAccount = useMemo(() => users.find((user) => user.id === account.id), [users, account.id]);
  const wardIds = guardianAccount?.wardIds || [];
  const myWards = useMemo(() => residents.filter((resident) => wardIds.includes(resident.id)), [residents, wardIds]);
  const myAlerts = useMemo(
    () => sortAlertsByPriority(alerts.filter((alert) => wardIds.includes(alert.residentId) && alert.status !== 'closed')),
    [alerts, wardIds]
  );
  const currentAlert = myAlerts[0];
  const reported = currentAlert && (currentAlert.guardianStatus === 'Safe' || currentAlert.guardianStatus === 'Not Safe');
  const strip = currentAlert ? (currentAlert.status === 'escalated'
    ? { tone: 'danger', icon: 'exclamation-triangle', text: t('guardianEscalated') }
    : reported ? { tone: observationTone(currentAlert.guardianStatus), icon: 'check', text: t('youReported', { status: observationLabel(currentAlert.guardianStatus, t) }) }
    : { tone: 'pending', icon: 'hands-helping', text: t('guardianAskSafe') }) : null;
  const stripTone = strip ? TONES[strip.tone] : null;
  const report = (status) => navigation.navigate('ConfirmationScreen', {
    status, alertId: currentAlert.id, resident: { name: currentAlert.residentName, id: currentAlert.residentId },
  });

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader actions={[
        { icon: 'inbox', label: t('notifications'), onPress: () => navigation.navigate('NotificationInbox'), badge: notifications.filter((item) => !item.readAt).length },
      ]} />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <Greeting name={account.fullName} role={t('roleGuardian')} />
        <ActivePublicRequestBanner navigation={navigation} ownerId={account.id} />
        <StatStrip items={[
          { label: t('tileInMyCare'), icon: 'heart', count: myWards.length, tone: 'info', onPress: () => navigation.navigate('ResidentScreen') },
          { label: t('tileOpenRequests'), icon: 'bell', count: myAlerts.length, tone: 'danger', onPress: () => navigation.navigate('AlertScreen') },
        ]} />

        {/* Calling is one tap away; EmergencyHelp still asks to confirm before dialing. */}
        <View style={styles.callRow}>
          <ActionButton label={t('callBarangay')} icon="phone-alt" variant="danger" style={{ flex: 1 }}
            onPress={() => navigation.navigate('EmergencyHelp', { call: 'barangay' })} />
          <ActionButton label={t('call911')} icon="phone-alt" variant="dangerOutline" style={{ flex: 1 }}
            onPress={() => navigation.navigate('EmergencyHelp', { call: '911' })} />
        </View>

        <SectionHeader title={t('assistanceRequests')} count={myAlerts.length || null}
          actionLabel={myAlerts.length > 1 ? t('seeAll') : null} onAction={() => navigation.navigate('AlertScreen')} />
        {!currentAlert ? (
          // Neutral on purpose: no open request does not mean the resident is safe.
          <EmptyState icon="bell" title={t('noOpenRequests')} body={t('guardianNoRequestsBody')} />
        ) : (
          <View style={styles.alertCard}>
            <View style={[styles.stepStrip, { backgroundColor: stripTone.bg }]} accessible
              accessibilityLabel={`${stageLabel(currentAlert.status, t)}. ${strip.text}. ${currentAlert.scannedAt}`}>
              <FontAwesome5 name={strip.icon} size={14} color={stripTone.ink} solid />
              <Text style={[styles.stepText, { color: stripTone.ink }]}>{strip.text}</Text>
              <Text style={styles.stepTime}>{currentAlert.scannedAt}</Text>
            </View>
            <View style={styles.alertBody}>
              <View style={styles.residentRow}>
                <Avatar uri={currentAlert.residentPhotoUrl} name={currentAlert.residentName} style={styles.alertPhoto} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.alertName}>{currentAlert.residentName}</Text>
                  <Text style={styles.meta}>{residentTypeLabel(currentAlert.residentType, t)}</Text>
                </View>
                <Chip label={stageLabel(currentAlert.status, t)} tone={stageTone(currentAlert.status)} />
              </View>
              {(currentAlert.location || currentAlert.locationHasCoordinates) ? <InfoLine icon="map-marker-alt" accessibilityLabel={t('locationIs', { location: incidentLocationSummary(currentAlert, t) })}>{incidentLocationSummary(currentAlert, t)}</InfoLine> : null}
              {currentAlert.bystanderNote ? <InfoLine icon="comment-alt" muted accessibilityLabel={t('bystanderNoteIs', { note: currentAlert.bystanderNote })}>“{currentAlert.bystanderNote}”</InfoLine> : null}
              <View style={styles.chips}>
                <Chip label={t('responderStatusChip', { status: currentAlert.responderStatus !== 'Waiting' ? observationLabel(currentAlert.responderStatus, t) : currentAlert.responderName ? t('assigned') : t('notAssignedYet') })}
                  tone={currentAlert.responderStatus !== 'Waiting' ? observationTone(currentAlert.responderStatus) : currentAlert.responderName ? 'info' : 'neutral'} />
              </View>

              {currentAlert.status !== 'closed' && (
                <ObservationActions reported={currentAlert.guardianStatus}>
                  <View style={styles.buttonRow}>
                    <ActionButton label={t('reportSafe')} variant="success" style={{ flex: 1 }}
                      disabled={currentAlert.guardianStatus === 'Safe'} onPress={() => report('Safe')} />
                    <ActionButton label={t('reportNotSafe')} variant="dangerSoft" style={{ flex: 1 }}
                      disabled={currentAlert.guardianStatus === 'Not Safe'} onPress={() => report('Not Safe')} />
                  </View>
                </ObservationActions>
              )}

              <TouchableOpacity style={styles.detailsLink} onPress={() => navigation.navigate('AlertDetails', { alertId: currentAlert.id })}
                accessibilityRole="button" accessibilityLabel={t('fullDetailsAndMap')}>
                <Text style={styles.detailsText}>{t('fullDetailsAndMap')}</Text>
                <FontAwesome5 name="chevron-right" size={12} color={colors.primary} />
              </TouchableOpacity>
            </View>
          </View>
        )}

        <SectionHeader title={t('myResidents')} count={myWards.length} actionLabel={myWards.length > 3 ? t('seeAll') : null}
          onAction={() => navigation.navigate('ResidentScreen')} />
        {myWards.length === 0 ? (
          <EmptyState icon="user-friends" title={t('noLinkedResidents')} body={t('noLinkedResidentsBody')} />
        ) : myWards.slice(0, 3).map((ward) => (
          <TouchableOpacity key={ward.id} style={styles.residentCard} activeOpacity={0.8}
            onPress={() => navigation.navigate('ProfileScreen', { residentId: ward.id })}
            accessibilityRole="button" accessibilityLabel={`${ward.name}, ${residentTypeLabel(ward.type, t)}`}>
            <Avatar uri={ward.photoUrl} name={ward.name} style={styles.residentPhoto} />
            <View style={{ flex: 1 }}>
              <Text style={styles.residentName}>{ward.name}</Text>
              <Text style={styles.meta}>{residentTypeLabel(ward.type, t)}</Text>
            </View>
            <FontAwesome5 name="chevron-right" size={13} color={colors.textMuted} />
          </TouchableOpacity>
        ))}
      </ScrollView>
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24 },
  callRow: { flexDirection: 'row', gap: 10 },
  alertCard: { backgroundColor: colors.surface, borderRadius: radius.lg, overflow: 'hidden', ...shadow.card },
  stepStrip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 10, flexWrap: 'wrap' },
  stepText: { flex: 1, fontSize: typography.caption + 1, fontFamily: font.semibold },
  stepTime: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  alertBody: { padding: 16, gap: 10 },
  residentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  alertPhoto: { width: 52, height: 52 },
  alertName: { fontSize: typography.body + 1, lineHeight: 25, fontFamily: font.semibold, color: colors.textPrimary },
  meta: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  buttonRow: { flexDirection: 'row', gap: 10 },
  detailsLink: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  detailsText: { fontSize: typography.caption + 1, fontFamily: font.semibold, color: colors.primary },
  residentCard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, backgroundColor: colors.surface, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10, ...shadow.card },
  residentPhoto: { width: 48, height: 48 },
  residentName: { fontSize: typography.detail + 1, lineHeight: 23, fontFamily: font.semibold, color: colors.textPrimary },
});
