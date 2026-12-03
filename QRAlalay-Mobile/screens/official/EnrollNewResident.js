import { typography, spacing, colors, font, radius } from '../../constants/theme';
import React, { useState, useEffect, useRef } from 'react';
import { View, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { FontAwesome5 } from '@expo/vector-icons';
import Text from "../../components/AppText";
import TextInput from "../../components/AppTextInput";
import { SafeAreaView } from 'react-native-safe-area-context';
import { Dropdown } from 'react-native-element-dropdown';
import QrCardPanel, { QrAction, QrActionGrid, QrOwnerSummary } from "../../components/QrCardPanel";
import BrandHeader from "../../components/BrandHeader";
import { ActionButton, Card, Chip } from "../../components/CaseParts";
import { api } from '../../services/api';
import { exportQrCard } from '../../services/qrCardExport';
import { Field } from "../../components/ui";
import ResidentPhotoField from "../../components/ResidentPhotoField";
import { RESIDENT_PHOTO_UPLOAD_FAILED, findMatchingResident, photoErrorKey } from '../../constants/residentPhoto';
import { useAccessibilitySettings } from '../../contexts/AccessibilitySettingsContext';
import { useAppData } from '../../contexts/AppDataContext';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: 120 }, (_, i) => String(CURRENT_YEAR - i));

// Stored values stay in English (the backend and existing records use them);
// only the label shown is translated.
const RESIDENT_TYPES = [
  { key: 'seniorCitizen', value: 'Senior Citizen' },
  { key: 'personWithDisability', value: 'Person with Disability' },
];

const RELATIONSHIPS = [
  { key: 'relParent', value: 'Parent' },
  { key: 'relGrandparent', value: 'Grandparent' },
  { key: 'relChild', value: 'Child' },
  { key: 'relGrandchild', value: 'Grandchild' },
  { key: 'relSibling', value: 'Sibling' },
  { key: 'relSpouse', value: 'Spouse' },
  { key: 'relGuardian', value: 'Guardian' },
];

function daysInMonth(month, year) {
  if (!month || !year) return 31;
  return new Date(Number(year), Number(month), 0).getDate();
}

export default function EnrollNewResident({ navigation, session }) {
  const { t } = useAccessibilitySettings();
  const { residents = [], refresh } = useAppData();
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [createdResident, setCreatedResident] = useState(null);
  const [createdQr, setCreatedQr] = useState(null);
  const [qrError, setQrError] = useState(null);
  const [generatingQr, setGeneratingQr] = useState(false);
  const [savingQr, setSavingQr] = useState(false);
  const qrRef = useRef(null);
  // Resident photo (base64 JPEG). Required: registration is only confirmed
  // once the photo is stored and linked to the saved resident.
  const [photo, setPhoto] = useState(null);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [photoConsentSource, setPhotoConsentSource] = useState('');
  const [photoConsentMethod, setPhotoConsentMethod] = useState('');
  const [photoError, setPhotoError] = useState(null);
  // Set when the resident was saved but the photo step failed. A retry
  // reuses the saved resident (no duplicate) and no QR card is issued until
  // the photo is stored. 'enroll': photo and guardian still to do;
  // 'photo': only the photo is missing.
  const [pendingStage, setPendingStage] = useState(null);
  const photoUploadPending = !!pendingStage;

  const officialBarangayName = session?.user?.barangayName ?? null;
  const months = MONTHS.map((value, index) => ({ value, label: t(`month${index + 1}`) }));
  const residentTypes = RESIDENT_TYPES.map((item) => ({ value: item.value, label: t(item.key) }));
  const relationships = RELATIONSHIPS.map((item) => ({ value: item.value, label: t(item.key) }));

  const [form, setForm] = useState({
    role: '', firstName: '', lastName: '', birthdate: '', homeAddress: '',
    barangay: officialBarangayName ?? '', guardianName: '', relationship: '',
    guardianContact: '', guardianEmail: ''
  });

  useEffect(() => { updateField('barangay', officialBarangayName ?? ''); }, [officialBarangayName]);

  const [birthMonth, setBirthMonth] = useState('');
  const [birthDay, setBirthDay] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const maxBirthDay = daysInMonth(birthMonth, birthYear);
  const DAYS = Array.from({ length: maxBirthDay }, (_, i) => ({ value: String(i + 1).padStart(2, '0'), label: String(i + 1).padStart(2, '0') }));

  useEffect(() => {
    if (birthDay && Number(birthDay) > maxBirthDay) {
      setBirthDay(String(maxBirthDay).padStart(2, '0'));
    }
  }, [birthMonth, birthYear]);

  useEffect(() => {
    updateField('birthdate', birthMonth && birthDay && birthYear ? `${birthYear}-${birthMonth}-${birthDay}` : '');
  }, [birthMonth, birthDay, birthYear]);

  function resetBirthdate() { setBirthMonth(''); setBirthDay(''); setBirthYear(''); }

  const [guardianMode, setGuardianMode] = useState('');
  const [selectedGuardianId, setSelectedGuardianId] = useState('');
  const [guardianApprovalConfirmed, setGuardianApprovalConfirmed] = useState(false);
  const [existingGuardians, setExistingGuardians] = useState([]);
  const [guardianAccountStatuses, setGuardianAccountStatuses] = useState(new Map());
  const [loadingGuardians, setLoadingGuardians] = useState(false);
  const [guardiansError, setGuardiansError] = useState(null);

  useEffect(() => {
    if (guardianMode !== 'existing') return;
    let cancelled = false;
    setLoadingGuardians(true);
    setGuardiansError(null);
    Promise.all([api.listGuardians(), api.listAccountStatus().catch(() => null)])
      .then(([guardians, statusMap]) => {
        if (cancelled) return;
        const statuses = statusMap instanceof Map ? statusMap : new Map();
        setGuardianAccountStatuses(statuses);
        setExistingGuardians(guardians.filter((guardian) => statuses.has(guardian.id)
          ? statuses.get(guardian.id)?.hasAuthUser === true
          : guardian.is_active !== false));
      })
      .catch((err) => { if (!cancelled) setGuardiansError(err.message); })
      .finally(() => { if (!cancelled) setLoadingGuardians(false); });
    return () => { cancelled = true; };
  }, [guardianMode]);

  function resetGuardianStep() { setGuardianMode(''); setSelectedGuardianId(''); setGuardianApprovalConfirmed(false); }
  function chooseGuardianMode(mode) {
    setGuardianMode(mode);
    setGuardianApprovalConfirmed(false);
    if (mode !== 'existing') setSelectedGuardianId('');
  }
  function updateField(key, value) {
    if (['relationship', 'guardianName', 'guardianEmail'].includes(key)) setGuardianApprovalConfirmed(false);
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function choosePhoto(image) {
    setPhoto(image);
    setPhotoError(null);
  }

  function errorText(err) {
    const key = photoErrorKey(err?.code);
    return key ? t(key) : err?.message || t('pleaseTryAgain');
  }

  // Returns false (and says why) when the photo cannot be used yet.
  function photoReady() {
    if (!photo) {
      setPhotoError(t('photoRequired'));
      Alert.alert(t('residentPhoto'), t('photoRequired'));
      return false;
    }
    if (!photoConsent) {
      setPhotoError(t('photoConsentNeeded'));
      Alert.alert(t('residentPhoto'), t('photoConsentNeeded'));
      return false;
    }
    if (!photoConsentSource || !photoConsentMethod) {
      setPhotoError(t('photoConsentNeeded'));
      Alert.alert(t('residentPhoto'), t('photoConsentNeeded'));
      return false;
    }
    return true;
  }

  function fullName() {
    return [form.firstName.trim(), form.lastName.trim()].filter(Boolean).join(' ');
  }

  function handleNext() {
    if (!photoReady()) return;
    if (!form.firstName.trim() || !form.lastName.trim() || !form.birthdate.trim() || !form.barangay.trim() || !form.role) {
      Alert.alert(t('missingInformation'), t('completeRequiredFields'));
      return;
    }
    // Same name and birthday already registered: offer to resume that
    // record instead of creating a second one.
    const match = findMatchingResident(residents, fullName(), form.birthdate);
    if (match && !match.photoUrl) {
      Alert.alert(t('registrationIncomplete'), t('resumeRegistrationBody', { name: match.name }), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('resumeRegistration'), onPress: () => navigation.replace('ProfileScreen', { residentId: match.id }) },
      ]);
      return;
    }
    if (match) {
      Alert.alert(t('alreadyRegistered'), t('alreadyRegisteredBody', { name: match.name }), [
        { text: t('viewProfile'), onPress: () => navigation.replace('ProfileScreen', { residentId: match.id }) },
        { text: t('cancel'), style: 'cancel' },
      ]);
      return;
    }
    setStep(2);
  }

  async function generateQrForResident(residentId) {
    setGeneratingQr(true);
    setQrError(null);
    try {
      const qr = await api.generateQr({ residentId });
      setCreatedQr(qr);
    } catch (err) {
      setQrError(errorText(err));
    } finally {
      setGeneratingQr(false);
    }
  }

  function handleEnroll() {
    if (loading) return;
    if (!photoReady()) {
      if (!photoUploadPending) setStep(1);
      return;
    }
    if (photoUploadPending && createdResident) { void retryPhotoUpload(); return; }
    if (!guardianMode) { Alert.alert(t('guardian'), t('chooseGuardianOption')); return; }
    if (guardianMode === 'existing' && (!selectedGuardianId || !form.relationship)) {
      Alert.alert(t('existingGuardian'), t('selectGuardianAndRelationship')); return;
    }
    if (guardianMode === 'new' && (!form.guardianName.trim() || !form.relationship || !form.guardianEmail)) {
      Alert.alert(t('newGuardian'), t('enterGuardianDetails')); return;
    }
    if (guardianMode === 'new' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.guardianEmail)) {
      Alert.alert(t('newGuardian'), t('enterValidEmail')); return;
    }
    if (guardianMode === 'new' && form.guardianContact && !/^9\d{9}$/.test(form.guardianContact)) {
      Alert.alert(t('newGuardian'), t('enterValidMobile')); return;
    }
    if (['existing', 'new'].includes(guardianMode) && !guardianApprovalConfirmed) {
      Alert.alert(t('confirmGuardianTitle'), t('confirmGuardianBody')); return;
    }
    void submitEnrollment();
  }

  // Stores the photo for a saved resident and confirms it before the QR card
  // is issued. Used when the backend registration did not store it already.
  async function attachPhoto(residentId) {
    const result = await api.setResidentPhoto(residentId, photo, {
      source: photoConsentSource,
      method: photoConsentMethod,
      authorityConfirmed: true,
    });
    if (!result?.photo_url) throw Object.assign(new Error(t('photoNotStored')), { code: RESIDENT_PHOTO_UPLOAD_FAILED });
    return result.photo_url;
  }

  function holdForPhoto(resident, stage, err) {
    setCreatedResident(resident);
    setPendingStage(stage);
    void refresh?.();
    Alert.alert(t('photoNotUploadedTitle'), `${t('photoNotUploadedBody', { name: resident.full_name || t('theResident') })}\n\n${errorText(err)}`);
  }

  // Photo stored → issue the QR card → confirmation. Nothing here runs
  // until the photo is confirmed, so an incomplete registration never shows
  // a QR card or the "generated" screen.
  async function completeRegistration(resident, photoUrl, notice) {
    let storedUrl = photoUrl;
    if (!storedUrl) {
      try {
        storedUrl = await attachPhoto(resident.id);
      } catch (err) {
        holdForPhoto(resident, 'photo', err);
        return;
      }
    }
    setPendingStage(null);
    setCreatedResident({ ...resident, photoUrl: storedUrl });
    await generateQrForResident(resident.id);
    void refresh?.();
    setStep(3);
    if (notice) Alert.alert(t('residentSaved'), notice);
  }

  async function retryPhotoUpload() {
    if (loading || !createdResident) return;
    if (pendingStage === 'enroll') { void submitEnrollment(createdResident.id); return; }
    setLoading(true);
    try { await completeRegistration(createdResident); }
    finally { setLoading(false); }
  }

  // existingResidentId: resume a resident saved by an earlier attempt.
  async function submitEnrollment(existingResidentId) {
    if (loading) return;
    setLoading(true);
    try {
      const resident = await api.enrollResident({
        existingResidentId,
        photo,
        photoConsent: {
          source: photoConsentSource,
          method: photoConsentMethod,
          authorityConfirmed: true,
        },
        fullName: fullName(),
        residentType: form.role || undefined,
        dateOfBirth: form.birthdate || undefined,
        homeAddress: form.homeAddress || undefined,
        guardianId: guardianMode === 'existing' ? selectedGuardianId : undefined,
        guardianName: guardianMode === 'existing'
          ? guardianDisplayName(existingGuardians.find((guardian) => guardian.id === selectedGuardianId), t)
          : guardianMode === 'new' ? form.guardianName.trim() : undefined,
        relationship: guardianMode === 'existing' ? form.relationship : undefined,
        relationshipApproved: guardianApprovalConfirmed,
        newGuardian: guardianMode === 'new' ? {
          fullName: form.guardianName.trim(),
          relation: form.relationship,
          phone: form.guardianContact ? `+63${form.guardianContact}` : undefined,
          email: form.guardianEmail || undefined,
        } : undefined,
      });
      await completeRegistration(resident, resident.photo_url);
    } catch (err) {
      if (err.residentId && err.code === RESIDENT_PHOTO_UPLOAD_FAILED) {
        // Saved, but the photo did not store: no guardian link, no QR card.
        holdForPhoto({ id: err.residentId, full_name: err.residentName }, 'enroll', err);
      } else if (err.residentId) {
        // Saved with its photo, but a guardian step failed. Continue with the
        // saved resident instead of letting a retry create a duplicate.
        await completeRegistration({
          id: err.residentId,
          full_name: err.residentName,
          guardianRelationshipStatus: err.guardianRelationshipStatus,
          guardianInvitationStatus: err.guardianInvitationStatus,
          guardianName: err.guardianName,
          relationship: err.relationship,
        }, err.photoUrl, err.message);
      } else {
        Alert.alert(t('registrationFailed'), errorText(err));
      }
    } finally {
      setLoading(false);
    }
  }

  async function saveQrCard() {
    if (savingQr || !createdQr?.publicScanUrl) return;
    setSavingQr(true);
    try { await exportQrCard(qrRef, { photoUrl: createdResident?.photoUrl }); }
    catch (err) { Alert.alert(t('couldNotSaveQr'), err.message); }
    finally { setSavingQr(false); }
  }

  if (step === 3) {
    return (
      <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
        <BrandHeader title={t('qrCardReady')} subtitle={createdResident?.full_name} onBack={() => navigation.navigate('ResidentScreen')} />
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.qrScroll}>
          <View style={styles.doneRow} accessible accessibilityRole="text" accessibilityLabel={t('registrationComplete')}>
            <Chip label={t('registrationComplete')} tone="success" icon="check" />
          </View>
          <QrOwnerSummary name={createdResident?.full_name} category={createdResident?.resident_type || form.role} />
          <QrCardPanel
            value={!generatingQr ? createdQr?.publicScanUrl : null}
            qrRef={qrRef}
            code={createdResident?.resident_code}
          >
            {generatingQr ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <>
                <Text style={styles.qrPlaceholderText}>{qrError ? `${t('qrNotCreated')}\n${qrError}` : t('qrUnavailable')}</Text>
                <ActionButton label={t('tryAgain')} variant="secondary" compact onPress={() => generateQrForResident(createdResident.id)} />
              </>
            )}
          </QrCardPanel>
          {createdResident?.guardianRelationshipStatus === 'verified' ? (
            <Card style={styles.guardianStatusCard}>
              <View style={styles.guardianStatusHead}>
                <FontAwesome5 name="user-shield" size={15} color={colors.primary} solid />
                <Text style={styles.guardianStatusTitle}>{t('guardianLinked')}</Text>
              </View>
              <Text style={styles.guardianStatusBody}>{createdResident.guardianName || t('selectedGuardian')} · {relationshipLabel(createdResident.relationship || form.relationship, t)}</Text>
              {createdResident.guardianInvitationStatus === 'auth_accepted' ? (
                <Chip label={t('awaitingEmailConfirmation')} tone="pending" style={styles.statusChip} />
              ) : createdResident.guardianInvitationStatus === 'not_accepted' ? (
                <>
                  <Chip label={t('invitationNeedsAttention')} tone="danger" style={styles.statusChip} />
                  <Text style={styles.guardianStatusBody}>{t('invitationNotAcceptedBody')}</Text>
                </>
              ) : null}
              {createdResident.guardianInvitationStatus === 'auth_accepted' || createdResident.guardianAccountState === 'existing'
                ? <Text style={styles.guardianStatusBody}>{t('guardianAccessNote')}</Text> : null}
            </Card>
          ) : null}
          <QrActionGrid>
            <QrAction variant="save" label={savingQr ? t('preparingPdf') : t('savePdf')} disabled={savingQr || !createdQr?.publicScanUrl} onPress={saveQrCard} />
            <QrAction variant="secondary" label={t('viewResidentProfile')} onPress={() => navigation.replace('ProfileScreen', { residentId: createdResident.id })} />
          </QrActionGrid>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const selectedGuardian = existingGuardians.find((guardian) => guardian.id === selectedGuardianId);
  const dropdownProps = {
    style: styles.pickerWrap, placeholderStyle: styles.dropdownPlaceholder, selectedTextStyle: styles.dropdownText,
    itemTextStyle: styles.dropdownText, fontFamily: 'Poppins_400Regular', labelField: 'label', valueField: 'value',
    iconColor: colors.textSecondary,
  };

  return (
    <SafeAreaView style={styles.container} edges={['left', 'right', 'bottom']}>
      <BrandHeader title={t('registerResident')}
        subtitle={photoUploadPending ? t('photoStillNeeded') : step === 1 ? t('stepOneOfTwo') : t('stepTwoOfTwo')}
        onBack={() => (step === 1 || photoUploadPending ? navigation.goBack() : setStep(1))} />
      <View style={styles.content}>
        <View style={styles.progressRow} accessible accessibilityRole="progressbar"
          accessibilityLabel={step === 1 ? t('stepOneOfTwo') : t('stepTwoOfTwo')}>
          <View style={[styles.progressBar, styles.progressBarActive]} />
          <View style={[styles.progressBar, step >= 2 && styles.progressBarActive]} />
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        {step === 1 ? (
          <>
            <ResidentPhotoField value={photo} onChange={choosePhoto} error={photoError} disabled={loading}
              consent={photoConsent} onConsentChange={(value) => { setPhotoConsent(value); if (value) setPhotoError(null); }}
              consentSource={photoConsentSource} onConsentSourceChange={setPhotoConsentSource}
              consentMethod={photoConsentMethod} onConsentMethodChange={setPhotoConsentMethod} />

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t('residentType')}<Text style={styles.required}>*</Text></Text>
              <Dropdown {...dropdownProps} data={residentTypes} placeholder={t('selectType')}
                value={form.role} onChange={(item) => updateField('role', item.value)} accessibilityLabel={t('residentType')} />
            </View>

            <Field label={t('firstName')} required value={form.firstName} onChangeText={(v) => updateField('firstName', v)} autoCapitalize="words" />
            <Field label={t('lastName')} required value={form.lastName} onChangeText={(v) => updateField('lastName', v)} autoCapitalize="words" />

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t('birthday')}<Text style={styles.required}>*</Text></Text>
              <View style={styles.birthRow}>
                <View style={styles.birthPickerWrap}>
                  <Dropdown {...dropdownProps} data={months} placeholder={t('month')} value={birthMonth}
                    onChange={(item) => setBirthMonth(item.value)} accessibilityLabel={t('month')} />
                </View>
                <View style={styles.birthPickerWrap}>
                  <Dropdown {...dropdownProps} data={DAYS} placeholder={t('day')} value={birthDay}
                    onChange={(item) => setBirthDay(item.value)} accessibilityLabel={t('day')} />
                </View>
                <View style={styles.birthPickerWrapLast}>
                  <Dropdown {...dropdownProps} data={YEARS.map((y) => ({ label: y, value: y }))} placeholder={t('year')} value={birthYear}
                    onChange={(item) => setBirthYear(item.value)} accessibilityLabel={t('year')} />
                </View>
              </View>
            </View>

            <Field label={t('homeAddress')} value={form.homeAddress} onChangeText={(v) => updateField('homeAddress', v)} placeholder={t('homeAddressPlaceholder')} />

            <View style={styles.fieldWrap}>
              <Text style={styles.fieldLabel}>{t('barangay')}</Text>
              {officialBarangayName ? (
                <View style={styles.readOnlyField}><Text style={styles.readOnlyFieldText}>{officialBarangayName}</Text></View>
              ) : (
                <View style={styles.readOnlyFieldWarning}><Text style={styles.readOnlyFieldWarningText}>{t('noBarangayLinked')}</Text></View>
              )}
            </View>
          </>
        ) : photoUploadPending ? (
          <>
            <View style={styles.pendingCard} accessibilityRole="alert">
              <View style={styles.pendingHead}>
                <FontAwesome5 name="camera" size={15} color={colors.warningInk} solid />
                <Text style={styles.pendingTitle}>{t('photoStillNeeded')}</Text>
              </View>
              <Text style={styles.pendingBody}>{t('pendingPhotoBody', { name: createdResident?.full_name || t('theResident') })}</Text>
            </View>
            <ResidentPhotoField value={photo} onChange={choosePhoto} error={photoError} disabled={loading} residentName={createdResident?.full_name}
              consent={photoConsent} onConsentChange={(value) => { setPhotoConsent(value); if (value) setPhotoError(null); }}
              consentSource={photoConsentSource} onConsentSourceChange={setPhotoConsentSource}
              consentMethod={photoConsentMethod} onConsentMethodChange={setPhotoConsentMethod} />
          </>
        ) : (
          <>
            <Text style={styles.question} accessibilityRole="header">{t('hasGuardianQuestion')}</Text>
            <View style={styles.guardianModeRow} accessibilityRole="radiogroup">
              <ModeButton icon="user" label={t('noGuardian')} active={guardianMode === 'none'} onPress={() => chooseGuardianMode('none')} />
              <ModeButton icon="user-check" label={t('existingGuardian')} active={guardianMode === 'existing'} onPress={() => chooseGuardianMode('existing')} />
              <ModeButton icon="user-plus" label={t('newGuardian')} active={guardianMode === 'new'} onPress={() => chooseGuardianMode('new')} />
            </View>

            {guardianMode === 'none' && (<Text style={styles.note}>{t('noGuardianNote')}</Text>)}

            {guardianMode === 'existing' && (
              <>
                {loadingGuardians ? (
                  <ActivityIndicator style={{ marginVertical: 20 }} color={colors.primary} />
                ) : guardiansError ? (
                  <Text style={styles.note}>{t('couldNotLoadGuardians')} {guardiansError}</Text>
                ) : existingGuardians.length === 0 ? (
                  <Text style={styles.note}>{t('noEligibleGuardians')}</Text>
                ) : (
                  <View style={styles.wardList}>
                    {existingGuardians.map((guardian) => {
                      const selected = selectedGuardianId === guardian.id;
                      return (
                        <TouchableOpacity key={guardian.id} style={[styles.wardRow, selected && styles.wardRowSelected]}
                          onPress={() => { setSelectedGuardianId((prev) => (prev === guardian.id ? '' : guardian.id)); setGuardianApprovalConfirmed(false); }}
                          accessibilityRole="radio" accessibilityState={{ checked: selected }}
                          accessibilityLabel={`${guardianDisplayName(guardian, t)}, ${guardianAccountStatus(guardianAccountStatuses.get(guardian.id), guardian, t)}`}>
                          <View style={[styles.radio, selected && styles.radioChecked]}>{selected ? <View style={styles.radioDot} /> : null}</View>
                          <View style={styles.wardTextWrap}>
                            <Text style={styles.wardName}>{guardianDisplayName(guardian, t)}</Text>
                            <Text style={styles.wardMeta}>{guardian.phoneNumber || guardian.phone_number || guardian.email || t('noContactOnFile')}</Text>
                            {selected ? <Text style={styles.wardMeta}>{guardianAccountStatus(guardianAccountStatuses.get(guardian.id), guardian, t)}</Text> : null}
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
                {!!selectedGuardian && (
                  <View style={styles.fieldWrap}>
                    <Text style={styles.fieldLabel}>{t('relationship')}<Text style={styles.required}>*</Text></Text>
                    <Dropdown {...dropdownProps} data={relationships} placeholder={t('selectRelationship')}
                      value={form.relationship} onChange={(item) => updateField('relationship', item.value)} accessibilityLabel={t('relationship')} />
                  </View>
                )}
                {!!selectedGuardian && <RelationshipApproval t={t} checked={guardianApprovalConfirmed} onPress={() => setGuardianApprovalConfirmed((value) => !value)} />}
              </>
            )}

            {guardianMode === 'new' && (
              <>
                <Field label={t('guardianFullName')} required value={form.guardianName} onChangeText={(v) => updateField('guardianName', v)} autoCapitalize="words" />
                <View style={styles.fieldWrap}>
                  <Text style={styles.fieldLabel}>{t('relationship')}<Text style={styles.required}>*</Text></Text>
                  <Dropdown {...dropdownProps} data={relationships} placeholder={t('selectRelationship')}
                    value={form.relationship} onChange={(item) => updateField('relationship', item.value)} accessibilityLabel={t('relationship')} />
                </View>
                <Field label={t('guardianEmail')} required placeholder="name@example.com" value={form.guardianEmail} onChangeText={(v) => updateField('guardianEmail', v.trim())} keyboardType="email-address" autoCapitalize="none" />
                <Text style={styles.fieldLabel}>{t('mobileNumberOptional')}</Text>
                <View style={styles.phoneRow}>
                  <View style={styles.countryCode}><Text style={styles.countryCodeText}>+63</Text></View>
                  <TextInput style={styles.phoneInput} placeholder="9XX-XXX-XXXX" keyboardType="number-pad" maxLength={10} value={form.guardianContact}
                    onChangeText={(v) => updateField('guardianContact', v.replace(/[^0-9]/g, ''))} accessibilityLabel={t('mobileNumberOptional')} />
                </View>
                <RelationshipApproval t={t} checked={guardianApprovalConfirmed} onPress={() => setGuardianApprovalConfirmed((value) => !value)} />
                <View style={styles.infoNote}>
                  <FontAwesome5 name="info-circle" size={13} color={colors.textSecondary} solid />
                  <Text style={styles.infoNoteText}>{t('invitationNote')}</Text>
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>

      <View style={styles.bottomBar}>
        <ActionButton
          onPress={step === 1 ? handleNext : handleEnroll}
          disabled={loading}
          icon={step === 1 ? 'arrow-right' : photoUploadPending ? 'redo' : 'check'}
          label={step === 1 ? t('next')
            : loading ? (photoUploadPending ? t('uploadingPhoto') : t('registering'))
            : photoUploadPending ? t('retryPhotoUpload') : t('register')} />
      </View>
    </SafeAreaView>
  );
}

function guardianDisplayName(guardian, t) {
  return guardian?.fullName || guardian?.full_name || t('thisGuardian');
}

function relationshipLabel(value, t) {
  const match = RELATIONSHIPS.find((item) => item.value === value);
  return match ? t(match.key) : value;
}

function guardianAccountStatus(status, guardian, t) {
  if (status?.hasAuthUser === true && status.emailConfirmed && guardian?.is_active !== false) return t('activeGuardian');
  if (status?.hasAuthUser === true && status.emailConfirmed) return t('awaitingActivation');
  if (status?.hasAuthUser === true) return t('awaitingEmailConfirmation');
  return guardian?.is_active === false ? t('invitationNeedsAttention') : t('accountStatusUnavailable');
}

function ModeButton({ icon, label, active, onPress }) {
  return (
    <TouchableOpacity style={[styles.modeButton, active && styles.modeButtonActive]} onPress={onPress}
      accessibilityRole="radio" accessibilityState={{ checked: active }} accessibilityLabel={label}>
      <FontAwesome5 name={icon} size={16} color={active ? colors.primary : colors.textSecondary} solid />
      <Text style={[styles.modeButtonText, active && styles.modeButtonTextActive]}>{label}</Text>
    </TouchableOpacity>
  );
}

function RelationshipApproval({ checked, onPress, t }) {
  return (
    <TouchableOpacity style={styles.approvalRow} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked }}
      accessibilityLabel={t('confirmGuardianAuthorized')}>
      <View style={[styles.approvalBox, checked && styles.approvalBoxChecked]}>{checked ? <FontAwesome5 name="check" size={12} color={colors.onPrimary} solid /> : null}</View>
      <Text style={styles.approvalText}>{t('confirmGuardianAuthorized')}</Text>
    </TouchableOpacity>
  );
}


const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: spacing.screen, paddingTop: 4 },
  scrollView: { flex: 1 },
  scrollContent: { padding: spacing.screen, paddingTop: 8, paddingBottom: 32 },
  progressRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  progressBar: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.border },
  progressBarActive: { backgroundColor: colors.primary },
  fieldWrap: { marginBottom: spacing.field },
  fieldLabel: { fontSize: typography.body, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 10 },
  question: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary, marginBottom: 12 },
  required: { color: colors.alertInk },
  pickerWrap: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 12, backgroundColor: colors.surfaceSunken, minHeight: spacing.control },
  dropdownPlaceholder: { fontFamily: font.regular, fontSize: typography.body, color: colors.textMuted },
  dropdownText: { fontFamily: font.regular, fontSize: typography.detail, color: colors.textPrimary },
  birthRow: { flexDirection: 'row', gap: 8 },
  birthPickerWrap: { flex: 1 },
  birthPickerWrapLast: { flex: 1.2 },
  readOnlyField: { borderRadius: 8, padding: 12, backgroundColor: colors.border, minHeight: spacing.control, justifyContent: 'center' },
  readOnlyFieldText: { fontFamily: font.regular, fontSize: typography.body, color: colors.textPrimary },
  readOnlyFieldWarning: { borderWidth: 1, borderColor: colors.warning, borderRadius: 8, padding: 12, backgroundColor: colors.warningSoft, minHeight: spacing.control },
  readOnlyFieldWarningText: { fontFamily: font.regular, fontSize: typography.caption, color: colors.warningInk },
  pendingCard: { backgroundColor: colors.warningSoft, borderRadius: radius.lg, padding: 16, marginBottom: 20, gap: 6 },
  pendingHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pendingTitle: { flex: 1, fontSize: typography.detail, fontFamily: font.semibold, color: colors.warningInk },
  pendingBody: { fontSize: typography.caption + 1, fontFamily: font.regular, color: colors.textPrimary, lineHeight: 21 },
  guardianModeRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  modeButton: { flex: 1, minHeight: 72, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  modeButtonActive: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  modeButtonText: { fontSize: typography.caption, fontFamily: font.medium, color: colors.textSecondary, textAlign: 'center' },
  modeButtonTextActive: { color: colors.primary, fontFamily: font.semibold },
  note: { fontSize: typography.caption + 1, fontFamily: font.regular, color: colors.textSecondary, marginBottom: 14, lineHeight: 21 },
  wardList: { marginBottom: 8, gap: 8 },
  wardRow: { flexDirection: 'row', alignItems: 'center', minHeight: 56, borderRadius: radius.md, padding: 12, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  wardRowSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  wardTextWrap: { flex: 1 },
  wardName: { fontSize: typography.body, fontFamily: font.medium, color: colors.textPrimary },
  wardMeta: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: colors.textMuted, marginRight: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  radioChecked: { borderColor: colors.primary },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary },
  approvalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.md, backgroundColor: colors.surface, padding: 14, marginTop: 4, marginBottom: 12, minHeight: spacing.control },
  approvalBox: { width: 24, height: 24, borderRadius: 6, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  approvalBoxChecked: { backgroundColor: colors.primary, borderColor: colors.primary },
  approvalText: { flex: 1, fontSize: typography.caption + 1, fontFamily: font.medium, color: colors.textPrimary, lineHeight: 21 },
  infoNote: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginBottom: 16 },
  infoNoteText: { flex: 1, fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, lineHeight: 20 },
  phoneRow: { flexDirection: 'row', marginBottom: spacing.field, gap: 8 },
  countryCode: { borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: colors.surfaceSunken, minHeight: spacing.control },
  countryCodeText: { fontSize: typography.body, fontFamily: font.semibold, color: colors.textPrimary },
  phoneInput: { flex: 1, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: 8, paddingHorizontal: 14, backgroundColor: colors.surfaceSunken, fontSize: typography.body, fontFamily: font.regular, minHeight: spacing.control },
  bottomBar: { paddingHorizontal: spacing.screen, paddingTop: 12, paddingBottom: 16, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  qrScroll: { padding: spacing.screen, paddingTop: 4, paddingBottom: spacing.screen + 16 },
  doneRow: { alignItems: 'center', marginBottom: 8 },
  qrPlaceholderText: { textAlign: 'center', color: colors.textMuted, fontSize: typography.caption, fontFamily: font.medium, marginBottom: 12 },
  guardianStatusCard: { width: '100%', marginTop: 12, gap: 6 },
  guardianStatusHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  guardianStatusTitle: { fontSize: typography.detail, fontFamily: font.semibold, color: colors.primary },
  guardianStatusBody: { fontSize: typography.caption, fontFamily: font.regular, color: colors.textSecondary, lineHeight: 20 },
  statusChip: { marginTop: 2 },
});
