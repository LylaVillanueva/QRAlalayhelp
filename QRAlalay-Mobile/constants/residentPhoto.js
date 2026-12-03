// Every active resident needs a photo on file (enforced again by the backend:
// supabase/migrations/20261203180000_require_resident_photo.sql). Residents
// registered before the rule keep working; a photo is requested the next
// time their details are edited or a new QR card is issued.
export const RESIDENT_PHOTO_REQUIRED = 'RESIDENT_PHOTO_REQUIRED';
export const RESIDENT_PHOTO_REQUIRED_MESSAGE = 'Please add a care recipient photo to continue.';
export const RESIDENT_PHOTO_NOT_STORED = 'RESIDENT_PHOTO_NOT_STORED';
export const RESIDENT_PHOTO_NOT_STORED_MESSAGE = 'The photo did not finish uploading. Please try again.';
export const RESIDENT_PHOTO_CONSENT_REQUIRED = 'RESIDENT_PHOTO_CONSENT_REQUIRED';
export const RESIDENT_PHOTO_CONSENT_REQUIRED_MESSAGE = 'Record confirmed consent before uploading this photo.';
// The resident record exists but the photo step failed. The screen keeps the
// resident id so a retry attaches the photo instead of creating a duplicate.
export const RESIDENT_PHOTO_UPLOAD_FAILED = 'RESIDENT_PHOTO_UPLOAD_FAILED';
export const RESIDENT_PHOTO_CONSENT_NOTICE_VERSION = 'resident-photo-consent-v1';

// Translation key for a known photo error, so screens can show it in the
// user's language. Other errors keep the server's message.
export function photoErrorKey(code) {
  if (code === RESIDENT_PHOTO_REQUIRED) return 'photoRequired';
  if (code === RESIDENT_PHOTO_NOT_STORED) return 'photoNotStored';
  if (code === RESIDENT_PHOTO_CONSENT_REQUIRED) return 'photoConsentNeeded';
  return null;
}

// Same person registered twice: matching name (case, spacing and accents
// ignored) and the same birthday.
export function normalizeResidentName(name) {
  return String(name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
export function findMatchingResident(residents, fullName, birthDate) {
  const wanted = normalizeResidentName(fullName);
  if (!wanted || !birthDate) return null;
  return (residents || []).find((resident) => resident.birthDate === birthDate && normalizeResidentName(resident.name) === wanted) || null;
}
