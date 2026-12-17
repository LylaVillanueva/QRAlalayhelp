import { typography, spacing, colors, font, radius } from '../../constants/theme';
import { changeResidentPhoto as requestResidentPhotoConsent } from '../../utils/photos';
import Avatar from "../../components/Avatar";
import QrCardPanel, { QrAction, QrActionGrid, QrOwnerSummary } from "../../components/QrCardPanel";
import BrandHeader from "../../components/BrandHeader";
import useResidentProfile from "../../hooks/useResidentProfile";
import ScreenState from "../../components/ScreenState";
import { api } from '../../services/api';
import { exportQrCard } from '../../services/qrCardExport';
import React, { useCallback, useRef, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import Text from "../../components/AppText";
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppData } from "../../contexts/AppDataContext";
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import TabBar from "../../components/tabs/OfficialTabButtons";
import AppModal from "../../components/modals/AppModal";
import ReasonPromptModal from "../../components/modals/ReasonPromptModal";
import { ActionButton, Card, Chip, EmptyState, ListRow, SectionHeader, stageTone } from "../../components/CaseParts";
import { relationshipLabel, residentTypeLabel, stageLabel } from '../../utils/labels';
import { photoErrorKey } from '../../constants/residentPhoto';
import { FontAwesome5 } from '@expo/vector-icons';
import { AppAlert } from '../../services/dialog';
import { incidentLocationSummary } from '../../utils/models';

const RELATIONSHIPS = ['Parent', 'Grandparent', 'Child', 'Grandchild', 'Sibling', 'Spouse', 'Guardian'];
const PENDING = 'BACKEND_UPDATE_PENDING';

export default function ProfileScreen({ route, navigation }) {
  // Loaded from the backend on every focus, so edits and guardian links show up.
  const { resident, setResident, alerts: residentAlerts, loading, error, refresh } = useResidentProfile(route);
  const { t } = useAccessibilitySettings();
  const { setResidentPhoto } = useAppData();
  const residentId = route.params?.residentId || route.params?.resident?.id;

  const [showQR, setShowQR] = useState(false);
  const [qrData, setQrData] = useState(null);          // card issued or exported in this session
  const [qrStatus, setQrStatus] = useState({ unavailable: true, card: null });
  const [qrBusy, setQrBusy] = useState(false);
  const qrRef = useRef(null);

  const [links, setLinks] = useState({ unavailable: true, links: [] });
  const [guardians, setGuardians] = useState([]);
  const [guardianAccountStatuses, setGuardianAccountStatuses] = useState(new Map());
  const [linkBusy, setLinkBusy] = useState(false);
  const [modal, setModal] = useState(null);             // { title, message, actions }
  const [linkForm, setLinkForm] = useState(null);       // { guardianId, relationship }
  const [guardianApprovalConfirmed, setGuardianApprovalConfirmed] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState(null);

  const loadExtras = useCallback(async () => {
    if (!residentId) return;
    const [cardResult, linkResult, accountStatuses] = await Promise.all([
      api.getResidentQrCard(residentId).catch(() => ({ unavailable: true, card: null })),
      api.listResidentGuardianLinks(residentId).catch(() => ({ unavailable: true, links: [] })),
      api.listAccountStatus().catch(() => null),
    ]);
    setQrStatus(cardResult);
    const statusMap = accountStatuses instanceof Map ? accountStatuses : new Map();
    setGuardianAccountStatuses(statusMap);
    setLinks({
      ...linkResult,
      links: linkResult.links.map((link) => {
        const accountStatus = statusMap.get(link.guardianId);
        return accountStatus ? { ...link, ...accountStatus } : link;
      }),
    });
  }, [residentId]);

  useFocusEffect(useCallback(() => { loadExtras(); }, [loadExtras]));

  if (loading || error || !resident) {
    return <ScreenState loading={loading} error={error || (!resident ? t('residentNotFound') : null)} onRetry={refresh} onBack={() => navigation.goBack()} />;
  }

  const notice = (title, message) => setModal({ title, message });
  const closeModal = () => setModal(null);
  const activeCard = qrStatus.card;
  const pendingLinks = links.links.filter((link) => link.status === 'pending');
  const verifiedLinks = links.links.filter((link) => link.status === 'verified');
  const errorText = (err) => (photoErrorKey(err?.code) ? t(photoErrorKey(err.code)) : err?.message);

  // Officials of this barangay and the resident's guardian can change it.
  // The official first confirms the resident or guardian agreed to the photo.
  const changeResidentPhoto = () => requestResidentPhotoConsent({
    t,
    title: t('photoOfName', { name: resident.name }),
    hasPhoto: !!resident.photoUrl,
    save: async (image, consent) => {
      const result = await setResidentPhoto(resident.id, image, consent);
      setResident((current) => ({ ...current, photoUrl: result?.photo_url || null }));
    },
  });
  // ---- QR card -----------------------------------------------------------
  async function issueCard() {
    closeModal();
    if (qrBusy) return;
    if (!resident.photoUrl) {
      // Residents registered before photos were required need one first.
      AppAlert.warning(t('residentPhoto'), t('photoRequired'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('addPhoto'), onPress: changeResidentPhoto },
      ]);
      return;
    }
    setQrBusy(true);
    try {
      const issued = await api.generateQr({ residentId: resident.id });
      setQrData(issued);
      setShowQR(true);
      await loadExtras();
    } catch (err) { notice(t('couldNotIssueQr'), errorText(err)); }
    finally { setQrBusy(false); }
  }

  function confirmIssue(replacing) {
    setModal({
      title: replacing ? t('replaceQrTitle') : t('issueQrTitle'),
      message: replacing || qrStatus.unavailable ? t('replaceQrBody') : t('issueQrBody'),
      actions: [
        { label: t('cancel'), onPress: closeModal, variant: 'plain' },
        { label: replacing ? t('replaceCard') : t('issueCard'), onPress: issueCard, variant: replacing || qrStatus.unavailable ? 'danger' : 'primary' },
      ],
    });
  }

  async function openQrCard() {
    if (qrBusy) return;
    if (qrData) { setShowQR(true); return; }
    if (!activeCard) { confirmIssue(false); return; }
    setQrBusy(true);
    try {
      if (!activeCard.reexportable) { const legacy = new Error('legacy'); legacy.code = 'QR_EXPORT_UNAVAILABLE'; throw legacy; }
      setQrData(await api.exportExistingQr({ cardId: activeCard.id }));
      setShowQR(true);
    } catch (err) {
      // Never replace automatically: keeping the current card is the default.
      const message = err.code === 'QR_EXPORT_UNAVAILABLE' ? t('qrLegacyBody')
        : err.code === PENDING ? t('qrExportPendingBody')
        : err.code === 'QR_CARD_NOT_FOUND' ? t('qrNoActiveBody')
        : err.message;
      setModal({
        title: t('qrCantShowTitle'),
        message,
        actions: [
          { label: t('keepCurrentCard'), onPress: closeModal, variant: 'primary' },
          { label: t('replaceCard'), onPress: () => confirmIssue(true), variant: 'danger' },
        ],
      });
    } finally { setQrBusy(false); }
  }

  function confirmRevoke() {
    const card = qrData?.id ? qrData : activeCard;
    if (!card?.id) return;
    setModal({
      title: t('revokeQrTitle'),
      message: t('revokeQrBody'),
      actions: [
        { label: t('cancel'), onPress: closeModal, variant: 'plain' },
        { label: t('revokeCard'), variant: 'danger', onPress: async () => {
          closeModal();
          setQrBusy(true);
          try {
            await api.revokeQr(card.id, 'Revoked by an authorized official from the resident profile.');
            setQrData(null);
            setShowQR(false);
            await loadExtras();
            notice(t('qrRevokedTitle'), t('qrRevokedBody'));
          } catch (err) { notice(t('couldNotRevokeQr'), err.message); }
          finally { setQrBusy(false); }
        } },
      ],
    });
  }

  // Exports the card on screen; never issues, replaces or revokes a card.
  async function saveQrCard() {
    if (!qrData?.publicScanUrl || qrBusy) return;
    setQrBusy(true);
    try { await exportQrCard(qrRef, { photoUrl: resident?.photoUrl }); }
    catch (err) { notice(t('couldNotSaveQr'), err.message); }
    finally { setQrBusy(false); }
  }

  // ---- Guardian relationships -------------------------------------------
  async function openLinkGuardian() {
    setGuardianApprovalConfirmed(false);
    setLinkForm({ guardianId: '', relationship: '' });
    try {
      const [all, currentLinks, accountStatuses] = await Promise.all([
        api.listGuardians(),
        api.listResidentGuardianLinks(resident.id),
        api.listAccountStatus().catch(() => null),
      ]);
      const statusMap = accountStatuses instanceof Map ? accountStatuses : new Map();
      setGuardianAccountStatuses(statusMap);
      if (!currentLinks.unavailable) {
        setLinks({
          ...currentLinks,
          links: currentLinks.links.map((link) => {
            const accountStatus = statusMap.get(link.guardianId);
            return accountStatus ? { ...link, ...accountStatus } : link;
          }),
        });
      }
      const linkedIds = new Set(currentLinks.links.filter((link) => ['pending', 'verified'].includes(link.status)).map((link) => link.guardianId));
      setGuardians(all.filter((guardian) => (statusMap.has(guardian.id)
        ? statusMap.get(guardian.id)?.hasAuthUser === true
        : guardian.is_active !== false) && !linkedIds.has(guardian.id)));
    } catch (err) { setLinkForm(null); notice(t('couldNotLoadGuardiansTitle'), err.message); }
  }

  async function approvePendingLink(link) {
    if (!link?.id || linkBusy) return;
    setLinkBusy(true);
    try {
      await api.approveGuardianRelationship({ residentId: resident.id, guardianId: link.guardianId, relationship: link.relationship, context: 'pending_review' });
      setLinks((current) => ({ ...current, links: current.links.map((item) => item.id === link.id
        ? { ...item, status: 'verified' } : item) }));
      await Promise.all([loadExtras(), refresh()]);
      notice(t('guardianLinked'), t('guardianApprovedBody', { name: link.guardianName }));
    } catch (err) { notice(t('couldNotApproveRelationship'), err.message); }
    finally { setLinkBusy(false); }
  }

  async function submitUnlink(reason) {
    const target = unlinkTarget;
    if (!target || linkBusy) return;
    setLinkBusy(true);
    try {
      await api.unlinkGuardianRelationship(target.id, reason);
      setLinks((current) => ({ ...current, links: current.links.filter((item) => item.id !== target.id) }));
      setUnlinkTarget(null);
      await Promise.all([loadExtras(), refresh()]);
      notice(t('guardianUnlinked'), t('guardianUnlinkedBody', { name: target.guardianName }));
    } catch (err) { notice(t('couldNotUnlinkGuardian'), err.message); }
    finally { setLinkBusy(false); }
  }

  async function resendInvitation(link) {
    if (!link?.guardianId || linkBusy) return;
    setLinkBusy(true);
    try {
      const result = await api.resendGuardianInvitation(link.guardianId);
      await loadExtras();
      notice(result.authAccepted ? t('resendAcceptedTitle') : t('invitationNeedsReviewTitle'),
        result.authAccepted ? t('resendAcceptedBody') : t('invitationNeedsReviewBody'));
    } catch (err) { notice(t('couldNotResendInvitation'), err.message); }
    finally { setLinkBusy(false); }
  }

  async function submitLink() {
    if (linkBusy || !linkForm?.guardianId || !linkForm?.relationship || !guardianApprovalConfirmed) return;
    const guardian = guardians.find((item) => item.id === linkForm.guardianId);
    setLinkBusy(true);
    try {
      const linked = await api.linkGuardianToResident({ residentId: resident.id, guardianId: linkForm.guardianId, relationship: linkForm.relationship });
      const accountStatus = guardianAccountStatuses.get(linkForm.guardianId) || {};
      setLinks((current) => ({ ...current, unavailable: false, links: [
        { id: linked.linkId, guardianId: linkForm.guardianId, guardianName: guardian?.fullName || '',
          guardianEmail: guardian?.email || '', guardianPhone: guardian?.phoneNumber || '',
          relationship: linkForm.relationship, status: 'verified', ...accountStatus },
        ...current.links.filter((item) => item.id !== linked.linkId),
      ] }));
      setLinkForm(null);
      setGuardianApprovalConfirmed(false);
      await Promise.all([loadExtras(), refresh()]);
      notice(t('guardianLinked'), t('guardianLinkedBody', { guardian: guardian?.fullName || t('selectedGuardian'), name: resident.name }));
    } catch (err) {
      await loadExtras();
      const message = err.code === 'GUARDIAN_LINK_EXISTS'
        ? err.message
        : err.code === '23505' || /one_currentguardian_link/i.test(err.message || '')
        ? t('guardianLinkExistsBody')
        : err.message;
      notice(t('couldNotLinkGuardian'), message);
    }
    finally { setLinkBusy(false); }
  }

  if (showQR && qrData?.publicScanUrl) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <BrandHeader title={t('residentQrCard')} onBack={() => setShowQR(false)} />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.qrScroll}>
          <QrOwnerSummary name={resident.name} category={residentTypeLabel(resident.type, t)}
            photo={<Avatar uri={resident.photoUrl} name={resident.name} style={styles.qrPhoto} />} />
          <QrCardPanel value={qrData.publicScanUrl} qrRef={qrRef} code={resident.code} />
          <QrActionGrid>
            <QrAction variant="save" label={qrBusy ? t('pleaseWait') : t('savePdf')} disabled={qrBusy} onPress={saveQrCard} />
            <QrAction half variant="replace" label={t('replaceQr')} disabled={qrBusy} onPress={() => confirmIssue(true)} />
            <QrAction half variant="revoke" label={t('revokeQr')} disabled={qrBusy} onPress={confirmRevoke} />
          </QrActionGrid>
        </ScrollView>
        <AppModal visible={!!modal} title={modal?.title} onClose={closeModal} actions={modal?.actions}>
          <Text style={styles.modalText}>{modal?.message}</Text>
        </AppModal>
      </SafeAreaView>
    );
  }

  const qrLabel = qrBusy ? t('pleaseWait') : (qrData || activeCard) ? t('viewQrCard') : t('issueQrCard');
  // Registration is complete once a photo is stored and a QR card issued.
  // Without a photo: no card yet means registration was never finished; an
  // existing card (registered before photos were required) keeps working.
  const incomplete = !resident.photoUrl && !qrStatus.unavailable && !activeCard && !qrData;
  const legacyNoPhoto = !resident.photoUrl && !incomplete;
  const cardChip = qrStatus.unavailable ? null : (activeCard || qrData)
    ? <Chip label={t('qrCardActive')} tone="success" icon="qrcode" />
    : <Chip label={t('noActiveQrCard')} tone="pending" icon="qrcode" />;
  const contact = (link) => link.guardianEmail || link.guardianPhone || t('noContactOnFile');

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('residentProfile')} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>

        <Card style={styles.identity}>
          <Avatar uri={resident.photoUrl} name={resident.name} style={styles.residentPhoto} onChangePress={changeResidentPhoto} />
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={styles.name} accessibilityRole="header">{resident.name}</Text>
            <Text style={styles.meta}>{residentTypeLabel(resident.type, t)}</Text>
            <View style={styles.chipRow}>
              {!resident.photoUrl ? <Chip label={t('photoNeeded')} tone="pending" icon="camera" /> : null}
              {cardChip}
            </View>
          </View>
        </Card>

        {incomplete ? (
          <View style={styles.banner} accessibilityRole="alert">
            <View style={styles.bannerHead}>
              <FontAwesome5 name="exclamation-circle" size={16} color={colors.warningInk} solid />
              <Text style={styles.bannerTitle}>{t('registrationIncomplete')}</Text>
            </View>
            <Text style={styles.bannerBody}>{t('finishRegistrationSteps')}</Text>
            <ActionButton label={t('addPhoto')} icon="camera" onPress={changeResidentPhoto} />
          </View>
        ) : legacyNoPhoto ? (
          <View style={styles.banner} accessibilityRole="text">
            <View style={styles.bannerHead}>
              <FontAwesome5 name="camera" size={15} color={colors.warningInk} solid />
              <Text style={styles.bannerTitle}>{t('photoNeeded')}</Text>
            </View>
            <Text style={styles.bannerBody}>{t('legacyPhotoBody')}</Text>
            <ActionButton label={t('addPhoto')} icon="camera" variant="secondary" onPress={changeResidentPhoto} />
          </View>
        ) : null}

        <View style={styles.actionRow}>
          <ActionButton label={t('edit')} icon="pen" variant="secondary" style={{ flex: 1 }}
            onPress={() => navigation.navigate('EditResidentInfo', { resident })} accessibilityLabel={t('editResident')} />
          <ActionButton label={qrLabel} icon="qrcode" style={{ flex: 1.4 }} disabled={qrBusy}
            onPress={() => (qrStatus.unavailable && !qrData ? confirmIssue(false) : openQrCard())} />
        </View>

        <SectionHeader title={t('personalDetails')} />
        <Card style={styles.listCard}>
          <InfoRow label={t('fullName')} value={resident.name} />
          <InfoRow label={t('birthday')} value={resident.birthDate} divider />
          <InfoRow label={t('homeAddress')} value={resident.address} divider />
        </Card>

        <SectionHeader title={t('guardians')} count={verifiedLinks.length || null} actionLabel={t('linkGuardian')} onAction={linkBusy ? undefined : openLinkGuardian} />
        <Card style={styles.listCard}>
          {verifiedLinks.length ? verifiedLinks.map((link, index) => (
            <View key={link.id} style={[styles.linkRow, index > 0 && styles.divider]}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.linkName}>{link.guardianName}</Text>
                <Text style={styles.meta}>{relationshipLabel(link.relationship, t)} · {contact(link)}</Text>
                <View style={styles.chipRow}>
                  <Chip label={t('guardianLinked')} tone="success" icon="check" />
                  <Chip label={accountStatusLabel(link, t)} tone={accountStatusTone(link)} />
                </View>
                {link.hasAuthUser && !link.guardianActive && !link.emailConfirmed && (
                  <ActionButton compact variant="secondary" style={styles.inlineAction} disabled={linkBusy}
                    label={linkBusy ? t('pleaseWait') : t('resendInvitation')} onPress={() => resendInvitation(link)} />
                )}
              </View>
              <ActionButton compact variant="dangerSoft" label={t('unlink')} disabled={linkBusy}
                accessibilityLabel={t('unlinkName', { name: link.guardianName })} onPress={() => setUnlinkTarget(link)} />
            </View>
          )) : resident.guardianName ? <>
            <InfoRow label={t('guardian')} value={resident.guardianName} />
            <InfoRow label={t('relationship')} value={relationshipLabel(resident.relationship, t)} divider />
            <InfoRow label={t('contactNumber')} value={resident.guardianContact} divider />
          </> : <Text style={styles.emptyText}>{t('noGuardianLinkedBody')}</Text>}
        </Card>

        {pendingLinks.length > 0 && <>
          <SectionHeader title={t('awaitingReview')} count={pendingLinks.length} />
          <Card style={styles.listCard}>
            {pendingLinks.map((link, index) => (
              <View key={link.id} style={[styles.linkRow, index > 0 && styles.divider]}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.linkName}>{link.guardianName}</Text>
                  <Text style={styles.meta}>{relationshipLabel(link.relationship, t)} · {contact(link)}</Text>
                  <View style={styles.chipRow}>
                    <Chip label={t('pendingReview')} tone="pending" />
                    <Chip label={accountStatusLabel(link, t)} tone={accountStatusTone(link)} />
                  </View>
                </View>
                <View style={styles.linkActions}>
                  <ActionButton compact label={linkBusy ? t('pleaseWait') : t('reviewConfirm')} disabled={linkBusy} onPress={() => approvePendingLink(link)} />
                  <ActionButton compact variant="dangerSoft" label={t('unlink')} disabled={linkBusy}
                    accessibilityLabel={t('unlinkName', { name: link.guardianName })} onPress={() => setUnlinkTarget(link)} />
                </View>
              </View>
            ))}
          </Card>
        </>}

        <SectionHeader title={t('assistanceHistory')} count={residentAlerts.length || null} />
        {residentAlerts.length === 0 ? (
          <EmptyState icon="history" title={t('noAssistanceYet')} />
        ) : (
          <Card style={styles.listCard}>
            {residentAlerts.map((alert, index) => (
              <ListRow key={alert.id} first={index === 0} icon={alert.status === 'closed' ? 'check' : 'hands-helping'}
                iconTone={stageTone(alert.status)} title={stageLabel(alert.status, t)}
                subtitle={incidentLocationSummary(alert, t)} trailing={alert.scannedAt}
                onPress={() => navigation.navigate('AlertDetails', { alertId: alert.id })} />
            ))}
          </Card>
        )}
      </ScrollView>

      <AppModal
        visible={!!linkForm}
        title={t('linkGuardianTitle')}
        onClose={() => { setLinkForm(null); setGuardianApprovalConfirmed(false); }}
        actions={[
          { label: t('cancel'), onPress: () => { setLinkForm(null); setGuardianApprovalConfirmed(false); }, variant: 'plain', disabled: linkBusy },
          { label: linkBusy ? t('saving') : t('confirmAndLink'), onPress: submitLink, variant: 'primary', disabled: linkBusy || !linkForm?.guardianId || !linkForm?.relationship || !guardianApprovalConfirmed },
        ]}
      >
        <Text style={styles.modalText}>{t('linkGuardianIntro')}</Text>
        {guardians.length === 0 ? (
          <Text style={styles.emptyText}>{t('noUnlinkedGuardians')}</Text>
        ) : guardians.map((guardian) => {
          const selected = linkForm?.guardianId === guardian.id;
          return (
            <TouchableOpacity key={guardian.id} style={[styles.choice, selected && styles.choiceActive]}
              accessibilityRole="radio" accessibilityState={{ checked: selected }}
              onPress={() => { setLinkForm((form) => ({ ...form, guardianId: guardian.id })); setGuardianApprovalConfirmed(false); }}>
              <Text style={[styles.choiceText, selected && styles.choiceTextActive]}>{guardian.fullName}</Text>
              <Text style={styles.meta}>{guardian.email || guardian.phoneNumber || t('noContactOnFile')}</Text>
              {selected ? <Text style={styles.meta}>{accountStatusLabel({
                ...guardianAccountStatuses.get(guardian.id),
                guardianActive: guardian.is_active === true,
              }, t)}</Text> : null}
            </TouchableOpacity>
          );
        })}
        <Text style={[styles.modalText, { marginTop: 12 }]}>{t('relationship')} <Text style={{ color: colors.alertInk }}>*</Text></Text>
        <View style={styles.chipRow}>
          {RELATIONSHIPS.map((value) => {
            const selected = linkForm?.relationship === value;
            return (
              <TouchableOpacity key={value} style={[styles.relChip, selected && styles.choiceActive]} accessibilityRole="radio" accessibilityState={{ checked: selected }}
                onPress={() => { setLinkForm((form) => ({ ...form, relationship: value })); setGuardianApprovalConfirmed(false); }}>
                <Text style={[styles.meta, selected && styles.choiceTextActive]}>{relationshipLabel(value, t)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <TouchableOpacity style={styles.approvalRow} onPress={() => setGuardianApprovalConfirmed((value) => !value)} accessibilityRole="checkbox" accessibilityState={{ checked: guardianApprovalConfirmed }}>
          <View style={[styles.approvalBox, guardianApprovalConfirmed && styles.approvalBoxChecked]}>{guardianApprovalConfirmed ? <FontAwesome5 name="check" size={12} color={colors.onPrimary} solid /> : null}</View>
          <Text style={styles.approvalText}>{t('confirmGuardianAuthorized')}</Text>
        </TouchableOpacity>
      </AppModal>

      <ReasonPromptModal
        visible={!!unlinkTarget}
        title={t('unlinkTitle', { guardian: unlinkTarget?.guardianName || t('guardian'), name: resident.name })}
        placeholder={t('unlinkReasonPlaceholder')}
        confirmLabel={t('unlinkGuardian')}
        submitting={linkBusy}
        onCancel={() => setUnlinkTarget(null)}
        onSubmit={submitUnlink}
      />
      <AppModal visible={!!modal} title={modal?.title} onClose={closeModal} actions={modal?.actions}>
        <Text style={styles.modalText}>{modal?.message}</Text>
      </AppModal>
      {(qrBusy || linkBusy) && <ActivityIndicator style={styles.busy} color={colors.primary} />}
      <TabBar />
    </SafeAreaView>
  );
}

function InfoRow({ label, value, divider }) {
  return (
    <View style={[styles.infoRow, divider && styles.divider]} accessible accessibilityLabel={`${label}: ${value || '—'}`}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value || '—'}</Text>
    </View>
  );
}

function accountStatusLabel(link, t) {
  if (link.hasAuthUser === false) return t('invitationNeedsAttention');
  if (link.hasAuthUser === true && !link.emailConfirmed) return t('awaitingEmailConfirmation');
  if (link.emailConfirmed && !link.guardianActive) return t('awaitingActivation');
  if (link.emailConfirmed && link.guardianActive) return t('activeGuardian');
  return t('accountStatusUnavailable');
}

function accountStatusTone(link) {
  if (link.emailConfirmed && link.guardianActive) return 'success';
  if (link.emailConfirmed || link.hasAuthUser === true) return 'pending';
  return 'neutral';
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scrollContent: { padding: spacing.screen - 4, paddingTop: 4, paddingBottom: 30 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  residentPhoto: { width: 88, height: 104, borderRadius: 14, backgroundColor: colors.primarySoft },
  name: { fontSize: typography.section, fontFamily: font.bold, color: colors.textPrimary, letterSpacing: -0.3, lineHeight: 28 },
  meta: { fontSize: typography.caption, lineHeight: 20, color: colors.textSecondary, fontFamily: font.regular },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  banner: { backgroundColor: colors.warningSoft, borderRadius: radius.lg, padding: 16, gap: 10, marginTop: 12 },
  bannerHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bannerTitle: { flex: 1, fontSize: typography.detail, fontFamily: font.semibold, color: colors.warningInk },
  bannerBody: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textPrimary },
  actionRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  listCard: { paddingVertical: 4 },
  divider: { borderTopWidth: 1, borderTopColor: colors.borderSoft },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 12, gap: 16, flexWrap: 'wrap' },
  infoLabel: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary },
  infoValue: { flex: 1, minWidth: 140, textAlign: 'right', fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary },
  linkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 10, flexWrap: 'wrap' },
  linkName: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.textPrimary },
  linkActions: { gap: 6 },
  inlineAction: { alignSelf: 'flex-start', marginTop: 4 },
  emptyText: { fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.regular, color: colors.textSecondary, paddingVertical: 12 },
  modalText: { fontSize: typography.body, fontFamily: font.regular, color: colors.textPrimary },
  choice: { minHeight: 56, borderRadius: radius.md, padding: 12, marginTop: 8, backgroundColor: colors.surfaceSunken, borderWidth: 1.5, borderColor: 'transparent' },
  choiceActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceText: { fontSize: typography.detail, fontFamily: font.medium, color: colors.textPrimary },
  choiceTextActive: { color: colors.primary, fontFamily: font.semibold },
  relChip: { minHeight: 48, justifyContent: 'center', borderRadius: radius.pill, paddingHorizontal: 14, backgroundColor: colors.surfaceSunken, borderWidth: 1.5, borderColor: 'transparent' },
  approvalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.md, backgroundColor: colors.surface, padding: 14, marginTop: 12, minHeight: spacing.control },
  approvalBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  approvalBoxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  approvalText: { flex: 1, fontSize: typography.caption + 1, lineHeight: 21, fontFamily: font.medium, color: colors.textPrimary },
  busy: { position: 'absolute', top: '45%', alignSelf: 'center' },
  qrPhoto: { width: 72, height: 84, borderRadius: 14, backgroundColor: colors.primarySoft },
  qrScroll: { padding: spacing.screen, paddingTop: 4, paddingBottom: spacing.screen + 16 },
});
