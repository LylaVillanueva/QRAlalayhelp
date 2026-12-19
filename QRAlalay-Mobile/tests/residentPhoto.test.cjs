const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
const enroll = read('screens/official/EnrollNewResidentScreen.js');
const edit = read('screens/official/EditResidentInfoScreen.js');
const profile = read('screens/official/ProfileScreen.js');
const field = read('components/ResidentPhotoField.js');
const photos = read('utils/photos.js');

test('the resident photo field is required, offers camera and gallery, and can retake or replace', () => {
  assert.match(field, /{"Recipient photo"}<Text style=\{styles\.required\}>\*<\/Text>/);
  assert.doesNotMatch(field, /optional/i);
  assert.match(field, /choose\('camera'\)/);
  assert.match(field, /choose\('library'\)/);
  assert.match(field, /"Retake" : "Take photo"/);
  assert.match(field, /"Replace" : "Upload"/);
  assert.match(field, /accessibilityRole="alert"/);
  assert.match(field, /is not shown on the public QR page/);
  // Consent source, method and authority confirmation are required before opening the picker.
  assert.match(field, /const consentReady = !!consent && !!consentSource && !!consentMethod/);
  assert.match(field, /disabled=\{busy \|\| disabled \|\| \(onConsentChange && !consentReady\)\}/);
  assert.match(field, /authorized_representative/);
  assert.match(field, /written_consent/);
  assert.match(field, /accessibilityRole="checkbox"/);
});

test('registration cannot continue without a photo and shows the required message', () => {
  assert.match(read('constants/residentPhoto.js'), /'Please add a care recipient photo to continue\.'/);
  const ready = enroll.slice(enroll.indexOf('function photoReady()'), enroll.indexOf('function fullName()'));
  assert.match(ready, /if \(!photo\) \{\s*setPhotoError\("Please add a care recipient photo to continue\."\)/);
  assert.match(ready, /if \(!photoConsent\)/);
  const next = enroll.slice(enroll.indexOf('function handleNext()'), enroll.indexOf('setStep(2);'));
  assert.match(next, /if \(!photoReady\(\)\) return;/);
  const submit = enroll.slice(enroll.indexOf('function handleEnroll()'), enroll.indexOf('void submitEnrollment();'));
  assert.match(submit, /if \(!photoReady\(\)\)/);
});

test('registration confirms the stored photo before issuing the QR card', () => {
  const complete = enroll.slice(enroll.indexOf('async function completeRegistration'), enroll.indexOf('async function retryPhotoUpload'));
  assert.ok(complete.indexOf('attachPhoto(resident.id)') < complete.indexOf('generateQrForResident(resident.id)'));
  assert.ok(complete.indexOf("holdForPhoto(resident, 'photo', err)") < complete.indexOf('generateQrForResident'));
  assert.ok(complete.indexOf('generateQrForResident') < complete.indexOf('setStep(3)'));
  assert.match(enroll, /if \(!result\?\.photo_url\) throw/);
  // The photo is sent with the registration and stored before any guardian link.
  assert.match(enroll, /api\.enrollResident\(\{\s*existingResidentId,\s*photo,/);
  assert.match(enroll, /photoConsent:\s*\{/);
});

test('resident-photo consent is recorded before private upload and links to the exact photo path', () => {
  const api = read('services/supabaseApi.js');
  const save = api.slice(api.indexOf('async function savePhoto'), api.indexOf('function mapProfile'));
  assert.ok(save.indexOf("rpc('record_resident_photo_consent'") < save.indexOf(".upload(nextPath"));
  assert.match(api, /p_photo_path: nextPath/);
  assert.match(api, /p_notice_version: RESIDENT_PHOTO_CONSENT_NOTICE_VERSION/);
  assert.match(api, /p_consent_confirmed: true/);
  assert.match(api, /p_source_and_authority_confirmed: true/);
});

test('a failed photo upload resumes the saved resident instead of registering twice', () => {
  assert.match(enroll, /if \(photoUploadPending && createdResident\) \{ void retryPhotoUpload\(\); return; \}/);
  assert.match(enroll, /if \(pendingStage === 'enroll'\) \{ void submitEnrollment\(createdResident\.id\); return; \}/);
  assert.match(enroll, /err\.code === RESIDENT_PHOTO_UPLOAD_FAILED/);
  // The pending card says registration is not complete and how to finish later.
  assert.match(enroll, /registration is not complete/);
});

test('registering a name and birthday that already exists offers the existing record', () => {
  const next = enroll.slice(enroll.indexOf('function handleNext()'), enroll.indexOf('setStep(2);'));
  assert.match(next, /findMatchingResident\(residents, fullName\(\), form\.birthdate\)/);
  assert.match(next, /Resume registration/);
  assert.match(next, /navigation\.replace\('ProfileScreen', \{ residentId: match\.id \}\)/);
});

test('duplicate matching ignores case, spacing and accents but needs the same birthday', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../constants/residentPhoto.js'), 'utf8');
  const { findMatchingResident } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  const residents = [{ id: 'r1', name: 'José  Dela Cruz', birthDate: '1950-02-03' }];
  assert.equal(findMatchingResident(residents, 'jose dela cruz', '1950-02-03')?.id, 'r1');
  assert.equal(findMatchingResident(residents, 'Jose Dela Cruz', '1950-02-04'), null);
  assert.equal(findMatchingResident(residents, 'Jose Cruz', '1950-02-03'), null);
  assert.equal(findMatchingResident(residents, 'Jose Dela Cruz', ''), null);
});

test('editing a resident without a photo requires one, uploaded before the details', () => {
  assert.match(edit, /if \(!resident\.photoUrl && !photo\)/);
  assert.ok(edit.indexOf('api.setResidentPhoto(resident.id, photo)') < edit.indexOf('api.updateResident('));
});

test('resident photos can be replaced but not removed, and a new QR card needs a photo', () => {
  assert.match(photos, /hasPhoto, allowRemove: false/);
  assert.match(profile, /requestResidentPhotoConsent/);
  assert.match(photos, /hasPhoto && allowRemove \?/);
  const issue = profile.slice(profile.indexOf('async function issueCard()'), profile.indexOf('api.generateQr('));
  assert.match(issue, /if \(!resident\.photoUrl\)/);
});
