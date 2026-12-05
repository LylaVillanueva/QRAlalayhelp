import { typography, spacing, colors, font, radius, shadow } from '../../constants/theme';
import Avatar from "../../components/Avatar";
import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import BrandHeader from "../../components/BrandHeader";
import { FontAwesome5 } from '@expo/vector-icons';
import TabBar from "../../components/tabs/OfficialTabButtons";
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from "../../contexts/AccessibilitySettingsContext";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import ScreenState from "../../components/ScreenState";
import { ActionButton, Card, Chip, EmptyState, InfoLine, SectionHeader } from "../../components/CaseParts";
import { residentTypeLabel } from "../../utils/labels";
import { incidentLocationSummary } from '../../utils/models';
import { AppAlert } from '../../services/dialog';

export default function AssignResponder({ route, navigation }) {
  const { t } = useAccessibilitySettings();
  const { alerts, users, assignResponder } = useAppData();
  const alert = alerts.find((item) => item.id === (route.params?.alertId || route.params?.incidentId));
  const [selected, setSelected] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [reasonPrompt, setReasonPrompt] = useState(false);
  // A pending or accepted assignment must be replaced with a recorded reason.
  const isReassign = !!alert?.responderId && ['pending_acceptance', 'accepted'].includes(alert?.assignment_status);

  // Availability uses only what the server tracks: whether the account is
  // active (inactive accounts are rejected) and how many open cases the
  // responder already holds. There are no duty schedules in the backend.
  const responders = useMemo(() => users
    .filter((user) => user.role === 'Barangay Responder')
    .map((user) => {
      const openCases = alerts.filter(
        (item) => item.id !== alert?.id && item.responderId === user.id && item.status !== 'closed'
      ).length;
      const current = user.id === alert?.responderId && isReassign;
      const inactive = user.status !== 'Active';
      const availability = current ? t('currentlyAssigned')
        : inactive ? t('accountInactive')
        : openCases ? t(openCases === 1 ? 'openAssignmentOne' : 'openAssignments', { count: openCases })
        : t('noOpenAssignmentsShort');
      const tone = current ? 'info' : inactive ? 'neutral' : openCases ? 'pending' : 'success';
      return { ...user, availability, tone, selectable: !current && !inactive };
    }), [users, alerts, alert?.id, alert?.responderId, isReassign, t]);
  if (!alert) return <ScreenState error={t('requestNotFound')} onBack={() => navigation.goBack()} />;

  async function assign(reason = null) {
    setSubmitting(true);
    try {
      const reassigned = isReassign;
      await assignResponder(alert.id, selected.id, reason);
      setReasonPrompt(false);
      AppAlert.success(reassigned ? t('responderReassigned') : t('responderAssigned'), t('responderNotified', { name: selected.name }));
      navigation.navigate('AlertDetails', { alertId: alert.id });
    }
    catch (err) { AppAlert.error(isReassign ? t('couldNotReassign') : t('couldNotAssign'), err.message); }
    finally { setSubmitting(false); }
  }

  function handleConfirm() {
    if (submitting) return;
    if (!selected) {
      AppAlert.warning(t('selectResponder'), t('selectResponderFirst'));
      return;
    }
    if (isReassign) { setReasonPrompt(true); return; }
    assign();
  }

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={isReassign ? t('reassignResponder') : t('assignResponder')} onBack={() => navigation.goBack()} />

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        <Card style={styles.caseCard}>
          <View style={styles.residentRow}>
            <Avatar uri={alert.residentPhotoUrl} name={alert.residentName} style={styles.residentPhoto} />
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle}>{alert.residentName}</Text>
              <Text style={styles.small}>{residentTypeLabel(alert.residentType, t)}</Text>
            </View>
          </View>
          {(alert.location || alert.locationHasCoordinates) ? <InfoLine icon="map-marker-alt" accessibilityLabel={t('locationIs', { location: incidentLocationSummary(alert, t) })}>{incidentLocationSummary(alert, t)}</InfoLine> : null}
          {alert.bystanderNote ? <InfoLine icon="comment-alt" muted accessibilityLabel={t('bystanderNoteIs', { note: alert.bystanderNote })}>“{alert.bystanderNote}”</InfoLine> : null}
          {isReassign ? <Chip label={t('currentlyAssignedTo', { name: alert.responderName || t('aResponder') })} tone="info" /> : null}
        </Card>

        <SectionHeader title={isReassign ? t('chooseReplacement') : t('chooseResponder')} count={responders.length || null} />
        {responders.length === 0 ? (
          <EmptyState icon="user-shield" title={t('noRespondersFound')} body={t('noRespondersFoundBody')} />
        ) : <View accessibilityRole="radiogroup">
          {responders.map((responder) => {
            const isSelected = selected?.id === responder.id;
            return (
              <TouchableOpacity key={responder.id} disabled={!responder.selectable}
                style={[styles.responderCard, !responder.selectable && styles.disabledCard, isSelected && styles.selectedCard]}
                onPress={() => setSelected(responder)} activeOpacity={0.8}
                accessibilityRole="radio" accessibilityState={{ checked: isSelected, disabled: !responder.selectable }}
                accessibilityLabel={`${responder.name}, ${responder.availability}`}>
                <Avatar uri={responder.photoUrl} name={responder.name} style={styles.photo} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.cardTitle}>{responder.name}</Text>
                  <Chip label={responder.availability} tone={responder.tone} style={{ alignSelf: 'flex-start' }} />
                </View>
                <FontAwesome5 name={isSelected ? 'dot-circle' : 'circle'} size={20} color={isSelected ? colors.primary : colors.textMuted} />
              </TouchableOpacity>
            );
          })}
        </View>}
      </ScrollView>

      <View style={styles.bottomBar}>
        <ActionButton label={submitting ? t('saving') : isReassign ? t('reassignResponder') : t('assignResponder')}
          icon="user-check" disabled={submitting || !selected} onPress={handleConfirm} />
      </View>
      <ReasonPromptModal visible={reasonPrompt} title={t('reassignReasonTitle')}
        placeholder={t('reassignReasonPlaceholder')} confirmLabel={t('reassign')} submitting={submitting}
        onCancel={() => setReasonPrompt(false)} onSubmit={assign} />
      <TabBar />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 24 },
  caseCard: { gap: 10 },
  residentRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  residentPhoto: { width: 52, height: 52 },
  cardTitle: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary },
  small: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  responderCard: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, backgroundColor: colors.surface, borderRadius: radius.lg,
    paddingHorizontal: 14, paddingVertical: 12, marginBottom: 10, borderWidth: 2, borderColor: 'transparent', ...shadow.card },
  selectedCard: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabledCard: { opacity: 0.55 },
  photo: { width: 48, height: 48 },
  bottomBar: { paddingHorizontal: spacing.screen, paddingTop: 12, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.background },
});
