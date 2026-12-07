import { supabase } from './supabase';
import { getExpoPushToken } from './notifications';
import { sessionStorage } from './sessionStorage';
import * as Crypto from 'expo-crypto';
import { LOCATION_CONSENT_NOTICE_VERSION } from '../constants/locationConsent';
import {
  RESIDENT_PHOTO_NOT_STORED, RESIDENT_PHOTO_NOT_STORED_MESSAGE, RESIDENT_PHOTO_REQUIRED, RESIDENT_PHOTO_REQUIRED_MESSAGE,
  RESIDENT_PHOTO_UPLOAD_FAILED, RESIDENT_PHOTO_CONSENT_REQUIRED, RESIDENT_PHOTO_CONSENT_REQUIRED_MESSAGE,
  RESIDENT_PHOTO_CONSENT_NOTICE_VERSION,
} from '../constants/residentPhoto';

const ROLE_FROM_DB = { official: 'barangay_official', guardian: 'guardian', responder: 'barangay_responder', resident: 'resident' };
const PROFILE_PHOTO_BUCKET = 'profile-photos';
const PUBLIC_REQUEST_STATUSES = new Set(['new', 'in_progress', 'escalated', 'closed']);
let profileCache = null;
const qrTokenByRequestToken = new Map();

function fail(error) {
  if (!error) return;
  // The backend refuses to issue a QR card, edit details or remove the photo
  // of an active resident with no photo on file.
  if (error.message === 'Resident photo required') {
    const required = new Error(RESIDENT_PHOTO_REQUIRED_MESSAGE);
    required.code = RESIDENT_PHOTO_REQUIRED;
    throw required;
  }
  // The database found no uploaded file behind the photo path.
  if (error.message === 'Resident photo not stored') {
    const missing = new Error(RESIDENT_PHOTO_NOT_STORED_MESSAGE);
    missing.code = RESIDENT_PHOTO_NOT_STORED;
    throw missing;
  }
  if (error.message === 'Resident photo consent required') {
    const required = new Error(RESIDENT_PHOTO_CONSENT_REQUIRED_MESSAGE);
    required.code = RESIDENT_PHOTO_CONSENT_REQUIRED;
    throw required;
  }
  const result = new Error(error.message || 'The Supabase request failed.');
  result.code = error.code === '23505' && /already used by another QRAlalay account/i.test(error.message || '')
    ? 'DUPLICATE_ACCOUNT_IDENTITY' : error.code;
  result.status = error.status;
  throw result;
}

async function rpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  fail(error);
  return data;
}

function rows(value) { return Array.isArray(value) ? value : value ? [value] : []; }

// A function requested from the backend owner but not deployed yet. See
// docs/archive/handoff/codex-backend-requests-2026-11-26.md.
export const BACKEND_UPDATE_PENDING = 'BACKEND_UPDATE_PENDING';
function isMissingFunction(error) {
  return error?.code === 'PGRST202' || error?.code === '42883' || error?.status === 404;
}
// supabase-js reports any non-2xx Edge Function reply as a generic error; read
// the function's own `{ error: { code, message } }` body so users see why.
async function functionFailure(error) {
  if (!error) return;
  let body = null;
  try { body = await error.context?.json?.(); } catch { /* not JSON */ }
  const code = body?.error?.code || error.code;
  const result = new Error(code === RESIDENT_PHOTO_REQUIRED ? RESIDENT_PHOTO_REQUIRED_MESSAGE
    : code === RESIDENT_PHOTO_NOT_STORED ? RESIDENT_PHOTO_NOT_STORED_MESSAGE
    : body?.error?.message || error.message || 'The request failed.');
  result.code = code;
  result.status = error.context?.status;
  throw result;
}

async function optionalRpc(name, args = {}) {
  const { data, error } = await supabase.rpc(name, args);
  if (isMissingFunction(error)) return { unavailable: true, data: null };
  fail(error);
  return { unavailable: false, data };
}
function pendingError(feature) {
  const error = new Error(`${feature} requires a backend update that hasn't been deployed yet.`);
  error.code = BACKEND_UPDATE_PENDING;
  return error;
}

async function signPhotoRows(sourceRows) {
  const values = rows(sourceRows).map((row) => ({ ...row }));
  const paths = values.map((row) => row.photo_path).filter(Boolean);
  if (!paths.length) return values.map((row) => ({ ...row, photo_url: null }));
  const chunks = [];
  for (let index = 0; index < paths.length; index += 50) chunks.push(paths.slice(index, index + 50));
  const results = await Promise.all(chunks.map((chunk) => supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrls(chunk, 3600)));
  for (const result of results) fail(result.error);
  const signed = results.flatMap((result) => result.data || []);
  let index = 0;
  return values.map((row) => ({ ...row, photo_url: row.photo_path ? signed[index++]?.signedUrl || null : null }));
}

function photoBytes(base64) {
  if (typeof base64 !== 'string' || !base64.length || base64.length > 960000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
    throw new Error('Choose a smaller JPEG photo and try again.');
  }
  const binary = globalThis.atob(base64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  if (bytes.length > 716800) throw new Error('Photo must be 700 KB or smaller.');
  const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!jpeg) throw new Error('The selected photo could not be processed as a JPEG. Choose it again and retry.');
  return bytes;
}

async function savePhoto(folder, targetId, image, rpcName, profileId = targetId, consent = null) {
  let currentRows = folder === 'profiles'
    ? await supabase.rpc('get_my_profile_with_photos')
    : await supabase.rpc('list_accessible_residents_with_photos');
  fail(currentRows.error);
  let current = rows(currentRows.data).find((row) => (folder === 'profiles' ? row.profile_id : row.resident_id) === targetId);
  if (!current && folder === 'profiles') {
    currentRows = await supabase.rpc('list_barangay_profiles_with_photos');
    fail(currentRows.error);
    current = rows(currentRows.data).find((row) => row.profile_id === targetId);
  }
  if (!current && folder === 'profiles') throw new Error('The profile is not available to this account.');
  if (!current && folder === 'residents') throw new Error('The care recipient is not available to this account.');
  const previousPath = current.photo_path || null;
  let nextPath = null;
  if (image) {
    const bytes = photoBytes(image);
    nextPath = `${folder}/${targetId}/${randomUuid()}.jpg`;
    if (folder === 'residents') {
      if (!consent?.authorityConfirmed || !['resident', 'authorized_representative'].includes(consent.source)
        || !['in_person_verbal', 'written_consent'].includes(consent.method)) {
        const required = new Error(RESIDENT_PHOTO_CONSENT_REQUIRED_MESSAGE);
        required.code = RESIDENT_PHOTO_CONSENT_REQUIRED;
        throw required;
      }
      await rpc('record_resident_photo_consent', {
        p_resident_id: targetId,
        p_photo_path: nextPath,
        p_consent_source: consent.source,
        p_confirmation_method: consent.method,
        p_notice_version: RESIDENT_PHOTO_CONSENT_NOTICE_VERSION,
        p_consent_confirmed: true,
        p_source_and_authority_confirmed: true,
      });
    }
    const { error } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).upload(nextPath, bytes, {
      contentType: 'image/jpeg', cacheControl: '3600', upsert: false,
    });
    fail(error);
  }
  let previous;
  try {
    previous = await rpc(rpcName, { [folder === 'profiles' ? 'p_profile_id' : 'p_resident_id']: profileId, p_path: nextPath });
  } catch (error) {
    if (nextPath) await supabase.storage.from(PROFILE_PHOTO_BUCKET).remove([nextPath]).catch(() => {});
    throw error;
  }
  if (previous || previousPath) {
    const { error } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).remove([previous || previousPath]);
    if (error) console.warn('Old private photo cleanup failed:', error.message);
  }
  if (!nextPath) return { photo_url: null };
  const { data, error } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).createSignedUrl(nextPath, 3600);
  fail(error);
  // Storage only signs objects that exist, and the database has already
  // checked the object's size and image type before accepting the path.
  if (!data?.signedUrl) {
    const missing = new Error(RESIDENT_PHOTO_NOT_STORED_MESSAGE);
    missing.code = RESIDENT_PHOTO_NOT_STORED;
    throw missing;
  }
  return { photo_url: data.signedUrl };
}

function mapProfile(row, authUser = null) {
  const role = ROLE_FROM_DB[row.role] || row.role;
  return {
    id: row.profile_id,
    authUserId: authUser?.id,
    fullName: row.full_name,
    name: row.full_name,
    email: authUser?.email || null,
    phone: row.phone || null,
    position: row.position || '',
    home_address: row.home_address || '',
    role,
    is_active: row.is_active,
    barangayId: row.barangay_id,
    barangayName: row.barangay_name || null,
    photoUrl: row.photo_url || null,
  };
}

async function getMyProfile() {
  const { data: authResult, error: authError } = await supabase.auth.getUser();
  fail(authError);
  const profiles = await signPhotoRows(await rpc('get_my_profile_with_photos'));
  if (!profiles[0]) {
    await supabase.auth.signOut().catch(() => {});
    const error = new Error('This account is not active in QRAlalay. Contact your barangay official.');
    error.code = 'ACCOUNT_INACTIVE';
    throw error;
  }
  profileCache = mapProfile(profiles[0], authResult?.user);
  return profileCache;
}

function mapResident(row) {
  return {
    id: row.resident_id,
    full_name: row.full_name,
    resident_type: row.resident_category || 'Resident',
    date_of_birth: row.date_of_birth || null,
    home_address: row.address || '',
    phone: row.phone || '',
    guardian_id: row.guardian_id || null,
    guardian_name: row.guardian_name || '',
    guardian_phone: row.guardian_phone || '',
    guardian_relationship: row.guardian_relationship || '',
    is_active: row.registration_status === 'active',
    display_name: row.display_name || null,
    photo_url: row.photo_url || null,
  };
}

function mapCase(row) {
  const status = row.status === 'new' ? 'active'
    : row.status === 'in_progress' && row.assigned_responder_id ? 'assigned'
    : row.status === 'in_progress' ? 'active' : row.status;
  return {
    ...row,
    id: row.case_id,
    status,
    resident_id: row.resident_id,
    resident_name: row.resident_name,
    responder_id: row.assigned_responder_id,
    assignment_id: row.assignment_id,
    assignment_status: row.assignment_status,
    guardian_unreachable_reason: row.guardian_unreachable_reason,
    guardian_unreachable_by: row.guardian_unreachable_by,
    guardian_decision: row.guardian_decision,
    responder_decision: row.responder_decision,
    guardian_required: row.guardian_required,
    report_submitted_at: row.report_submitted_at,
    report_submitted_by: row.report_submitted_by,
    final_action_summary: row.final_action_summary,
    live_latitude: row.live_latitude,
    live_longitude: row.live_longitude,
    live_location_updated_at: row.live_location_updated_at,
    live_location_sharing: row.live_location_sharing,
    outcome: row.outcome,
    closed_at: row.closed_at,
    responder_unreachable_at: row.responder_unreachable_at,
    responder_unreachable_reason: row.responder_unreachable_reason,
    guardian_contact_attempt_reason: row.guardian_contact_attempt_reason,
    bystander_notes: row.public_note,
    scan_latitude: row.latitude,
    scan_longitude: row.longitude,
    scan_address: row.location_description,
    report_count: row.report_count || 1,
  };
}

async function randomCapability() {
  const bytes = await Crypto.getRandomBytesAsync(32);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomUuid() {
  return Crypto.randomUUID();
}

function requestKey(token) { return `qralalay.public-request.${String(token).replace(/[^a-zA-Z0-9._-]/g, '_')}`; }
function requestOwnerKey(token) { return `qralalay.public-request-owner.${String(token).replace(/[^a-zA-Z0-9_-]/g, '_')}`; }

async function publicCapabilities(token, forceNew = false) {
  const key = requestKey(token);
  const stored = forceNew ? null : await sessionStorage.getItem(key);
  if (stored) {
    try {
      const parsed = JSON.parse(stored);
      if (parsed?.idempotencyKey && parsed?.requestToken && parsed?.locationToken) return parsed;
    } catch { /* Replace malformed local state with fresh capabilities. */ }
  }
  const [requestToken, locationToken] = await Promise.all([randomCapability(), randomCapability()]);
  const created = { idempotencyKey: randomUuid(), requestToken, locationToken };
  await sessionStorage.setItem(key, JSON.stringify(created));
  return created;
}

export const supabaseApi = {
  async getPublicQrView(token) {
    const { data, error } = await supabase.functions.invoke('public-qr-view', { body: { token } });
    await functionFailure(error);
    return data?.data;
  },

  async resolveResidentQr(token) {
    const { data, error } = await supabase.functions.invoke('resolve-resident-qr', { body: { token } });
    await functionFailure(error);
    const residentId = data?.data?.residentId;
    if (typeof residentId !== 'string') throw new Error('This QR code is not available to this account.');
    return { residentId };
  },

  async getPublicAssistanceStatus(requestToken) {
    const { data, error } = await supabase.functions.invoke('public-assistance-status', { body: { requestToken } });
    await functionFailure(error);
    const status = data?.data;
    if (!status || !PUBLIC_REQUEST_STATUSES.has(status.status) || typeof status.cancelled !== 'boolean') {
      throw new Error('The server returned an invalid request status. Keep the existing request and retry before submitting again.');
    }
    for (const key of ['initialLocationSubmitted', 'initialLocationRetained']) {
      if (key in status && typeof status[key] !== 'boolean') {
        throw new Error('The server returned an invalid request status. Keep the existing request and retry before submitting again.');
      }
    }
    return status;
  },

  async recordQrScan(token, body = {}) {
    let capability = await publicCapabilities(token);
    let existing = null;
    try {
      existing = await this.getPublicAssistanceStatus(capability.requestToken);
    } catch (error) {
      if (error?.status !== 404 || error?.code !== 'REQUEST_NOT_FOUND') throw error;
    }
    if (existing && !existing.cancelled && existing.status !== 'closed') {
      return {
        status: existing.status,
        joined: false,
        cancelToken: capability.requestToken,
        cancellableUntil: existing.cancellableUntil,
        locationShareToken: capability.locationToken,
        recovered: true,
        ...(capability.historyPolicyVersion ? {
          historyRetentionConsented: true,
          historyPolicyVersion: capability.historyPolicyVersion,
          historyRetentionDays: capability.historyRetentionDays,
        } : {}),
      };
    }
    if (existing) {
      await sessionStorage.removeItem(requestKey(token)).catch(() => {});
      await sessionStorage.removeItem(requestOwnerKey(capability.requestToken)).catch(() => {});
      capability = await publicCapabilities(token, true);
    }
    qrTokenByRequestToken.set(capability.requestToken, token);
    await sessionStorage.setItem(requestOwnerKey(capability.requestToken), token);
    const { data, error } = await supabase.functions.invoke('submit-assistance-request', {
      body: {
        token,
        idempotencyKey: capability.idempotencyKey,
        requestToken: capability.requestToken,
        locationToken: capability.locationToken,
        publicNote: body.bystanderNotes || null,
        latitude: body.latitude ?? null,
        longitude: body.longitude ?? null,
        accuracyMeters: body.accuracyMeters ?? null,
        ...(body.deviceCapturedAt ? { deviceCapturedAt: body.deviceCapturedAt } : {}),
        locationDescription: body.locationDescription ?? null,
        initialEstimatedAddress: body.initialEstimatedAddress ?? null,
      },
    });
    await functionFailure(error);
    const result = data?.data;
    try {
      await sessionStorage.setItem(requestKey(token), JSON.stringify({
        ...capability,
        submitted: true,
        ...(result?.historyRetentionConsented === true && body.historyPolicyVersion
          && Number.isInteger(body.historyRetentionDays) && body.historyRetentionDays > 0 ? {
            historyPolicyVersion: body.historyPolicyVersion,
            historyRetentionDays: body.historyRetentionDays,
          } : {}),
      }));
    } catch { /* Non-fatal: the server remains authoritative. */ }
    return {
      status: result?.status,
      joined: result?.joinedExisting,
      cancelToken: result?.requestToken,
      cancellableUntil: result?.cancellableUntil,
      locationShareToken: result?.locationToken,
      historyRetentionConsented: result?.historyRetentionConsented === true,
      ...(typeof result?.initialLocationSubmitted === 'boolean'
        ? { initialLocationSubmitted: result.initialLocationSubmitted } : {}),
      ...(typeof result?.initialLocationRetained === 'boolean'
        ? { initialLocationRetained: result.initialLocationRetained } : {}),
    };
  },

  async recordLocationConsentDecision(qrToken, consentType, granted, policyVersion = LOCATION_CONSENT_NOTICE_VERSION) {
    let capability = await publicCapabilities(qrToken);
    if (capability.submitted === true) {
      let existing = null;
      try {
        existing = await this.getPublicAssistanceStatus(capability.requestToken);
      } catch (error) {
        if (error?.status !== 404 || error?.code !== 'REQUEST_NOT_FOUND') throw error;
      }
      if (existing && (existing.cancelled || existing.status === 'closed')) {
        await sessionStorage.removeItem(requestKey(qrToken)).catch(() => {});
        await sessionStorage.removeItem(requestOwnerKey(capability.requestToken)).catch(() => {});
        capability = await publicCapabilities(qrToken, true);
      }
    }
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'consent', token: qrToken, idempotencyKey: capability.idempotencyKey,
      requestToken: capability.requestToken, locationToken: capability.locationToken,
      eventId: Crypto.randomUUID(), consentType, granted: granted === true, policyVersion,
    } });
    await functionFailure(error);
    return data?.data;
  },

  // Called only after the requester confirms "Share live location"; request
  // submission never starts sharing. retainLastKnown is the separate consent
  // to keep the last point until this 30-minute session ends.
  async startLocationShare(locationToken, { retainLastKnown = false, historyConsent = null } = {}) {
    const { data, error } = await supabase.functions.invoke('location-share', {
      body: {
        action: 'start', locationToken, explicitConsent: true,
        retainLastKnown: retainLastKnown === true,
        consentPolicyVersion: LOCATION_CONSENT_NOTICE_VERSION,
        ...(historyConsent && typeof historyConsent.granted === 'boolean' ? {
          historyConsent: historyConsent.granted,
          historyPolicyVersion: historyConsent.policyVersion,
        } : {}),
      },
    });
    await functionFailure(error);
    return data?.data;
  },
  async getLocationRetentionPolicy() {
    const { data, error } = await supabase.functions.invoke('location-share', { body: { action: 'policy' } });
    await functionFailure(error);
    const policy = data?.data?.policy;
    if (!policy || typeof policy.enabled !== 'boolean'
      || (policy.enabled && (typeof policy.policyVersion !== 'string' || !Number.isInteger(policy.retentionDays) || policy.retentionDays < 1))) {
      throw new Error('The location retention policy could not be verified. Continue without sharing your location.');
    }
    return policy;
  },
  async consentLocationHistory(locationToken, policyVersion) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'history_consent', locationToken, policyVersion,
    } });
    await functionFailure(error);
    return data?.data;
  },
  async withdrawLocationHistoryConsent(locationToken, requestToken = null) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'history_withdraw', locationToken,
    } });
    await functionFailure(error);
    if (data?.data?.withdrawn === true && requestToken) {
      const qrToken = qrTokenByRequestToken.get(requestToken)
        || await sessionStorage.getItem(requestOwnerKey(requestToken)).catch(() => null);
      if (qrToken) {
        const key = requestKey(qrToken);
        try {
          const capability = JSON.parse(await sessionStorage.getItem(key) || 'null');
          if (capability?.requestToken === requestToken && capability.locationToken === locationToken) {
            await sessionStorage.setItem(key, JSON.stringify({
              ...capability, historyPolicyVersion: null, historyRetentionDays: null,
            }));
          }
        } catch { /* The server remains authoritative; the owner can retry. */ }
      }
    }
    return data?.data;
  },
  async checkLocationShare(locationToken) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: { action: 'status', locationToken } });
    await functionFailure(error);
    return data?.data;
  },
  // One GPS fix = one update ID; retries of the same fix reuse it so the
  // server acknowledges a repeat instead of recording the point twice.
  async updateLocationShare(locationToken, position) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'update', locationToken, updateId: position.updateId,
      latitude: position.latitude, longitude: position.longitude,
      accuracyMeters: typeof position.accuracy === 'number' && Number.isFinite(position.accuracy) && position.accuracy >= 0 ? position.accuracy : null,
      ...(position.capturedAt ? { deviceCapturedAt: position.capturedAt } : {}),
      ...(position.estimatedAddress ? { estimatedAddress: position.estimatedAddress } : {}),
    } });
    await functionFailure(error);
    return data?.data;
  },
  async saveInitialLocationAddress(locationToken, estimatedAddress) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'address', locationToken, estimatedAddress,
    } });
    await functionFailure(error);
    return data?.data;
  },
  async resolveInitialLocationAddress(locationToken) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'resolve_initial_address', locationToken,
    } });
    await functionFailure(error);
    return data?.data;
  },
  async saveLocationAddress(locationToken, updateId, estimatedAddress) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: {
      action: 'address', locationToken, updateId, estimatedAddress,
    } });
    await functionFailure(error);
    return data?.data;
  },
  newLocationUpdateId() {
    return Crypto.randomUUID();
  },
  async stopLocationShare(locationToken) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: { action: 'stop', locationToken } });
    await functionFailure(error);
    return data?.data;
  },
  async withdrawLocationRetention(locationToken) {
    const { data, error } = await supabase.functions.invoke('location-share', { body: { action: 'withdraw', locationToken } });
    await functionFailure(error);
    return data?.data;
  },
  async renewLocationShare(qrToken, requestToken) {
    const key = requestKey(qrToken);
    let capability;
    try { capability = JSON.parse(await sessionStorage.getItem(key) || 'null'); } catch { /* create no replacement without proving request ownership */ }
    if (!capability?.requestToken || capability.requestToken !== requestToken) throw new Error('This request session is unavailable.');
    const locationToken = await randomCapability();
    const { data, error } = await supabase.functions.invoke('location-share', { body: { action: 'renew', requestToken, locationToken, explicitConsent: true } });
    await functionFailure(error);
    if (data?.data?.sharing) await sessionStorage.setItem(key, JSON.stringify({ ...capability, locationToken }));
    return { ...data?.data, locationToken: data?.data?.sharing ? locationToken : null };
  },

  async cancelQrScan(cancelToken, { historyPolicyVersion = null } = {}) {
    const { data, error } = await supabase.functions.invoke('cancel-assistance-request', { body: { requestToken: cancelToken } });
    await functionFailure(error);
    if (data?.data?.cancelled === true && !historyPolicyVersion) {
      const qrToken = qrTokenByRequestToken.get(cancelToken)
        || await sessionStorage.getItem(requestOwnerKey(cancelToken)).catch(() => null);
      if (qrToken) {
        const key = requestKey(qrToken);
        try {
          const capability = JSON.parse(await sessionStorage.getItem(key) || 'null');
          if (capability?.requestToken === cancelToken && !capability.historyPolicyVersion) {
            await sessionStorage.removeItem(key).catch(() => {});
            await sessionStorage.removeItem(requestOwnerKey(cancelToken)).catch(() => {});
            qrTokenByRequestToken.delete(cancelToken);
          }
        } catch { /* Keep an unreadable receipt; the server remains authoritative. */ }
      }
    }
    return data?.data;
  },

  async forgetPublicRequest(requestToken) {
    const token = qrTokenByRequestToken.get(requestToken) || await sessionStorage.getItem(requestOwnerKey(requestToken));
    if (token) await sessionStorage.removeItem(requestKey(token)).catch(() => {});
    await sessionStorage.removeItem(requestOwnerKey(requestToken)).catch(() => {});
    qrTokenByRequestToken.delete(requestToken);
  },
  async sendOtp({ channel, identifier }) {
    const credentials = channel === 'email' ? { email: identifier } : channel === 'phone' ? { phone: identifier } : null;
    if (!credentials) throw new Error('Choose email or phone sign-in.');
    const { error } = await supabase.auth.signInWithOtp({
      ...credentials,
      options: { shouldCreateUser: false },
    });
    // shouldCreateUser:false rejects unknown addresses. Answer the same way as
    // for a real account so the screen never reveals whether an account exists.
    if (error && /signups? not allowed|user not found/i.test(error.message || '')) return { sent: true };
    fail(error);
    return { sent: true };
  },

  async verifyOtp({ channel, identifier, otp }) {
    const credentials = channel === 'email'
      ? { email: identifier, token: otp, type: 'email' }
      : { phone: identifier, token: otp, type: 'sms' };
    const { data, error } = await supabase.auth.verifyOtp(credentials);
    fail(error);
    if (!data.session) throw new Error('The verification code did not create a session.');
    try {
      if (channel === 'phone') await rpc('claim_phone_invitation');
      const user = await getMyProfile();
      return { accessToken: data.session.access_token, refreshToken: data.session.refresh_token, user };
    } catch (profileError) {
      await supabase.auth.signOut().catch(() => {});
      throw profileError;
    }
  },

  async restoreSession() {
    const { data, error } = await supabase.auth.getSession();
    fail(error);
    if (!data.session) return false;
    await getMyProfile();
    return true;
  },

  async logout() {
    profileCache = null;
    const { error } = await supabase.auth.signOut();
    fail(error);
  },

  getMyProfile,

  async listBarangayContacts() {
    return rows(await rpc('list_my_barangay_contact_methods')).map((row) => ({
      id: row.contact_id,
      label: row.label,
      contactType: row.contact_type,
      value: row.contact_value,
      phone: row.phone || (row.contact_type === 'phone' ? row.contact_value : null),
      availability: row.availability || '',
      isPrimary: row.is_primary,
      isActive: row.is_active,
      verifiedAt: row.verified_at || null,
      zoneNumber: row.zone_number ?? null,
      districtNumber: row.district_number ?? null,
      locality: row.locality || null,
    }));
  },

  async saveBarangayContact(contact) {
    return rpc('save_barangay_contact', {
      p_contact_id: contact.id || null,
      p_label: contact.label,
      p_phone: contact.phone,
      p_availability: contact.availability || null,
      p_is_primary: Boolean(contact.isPrimary),
    });
  },

  async saveBarangayContactMethod(contact) {
    return rpc('save_barangay_contact_method', {
      p_contact_id: contact.id || null,
      p_label: contact.label,
      p_contact_type: contact.contactType,
      p_contact_value: contact.value,
      p_availability: contact.availability || null,
      p_is_primary: Boolean(contact.isPrimary),
    });
  },

  async verifyBarangayContact(contactId, confirmed) {
    return rpc('verify_barangay_contact', { p_contact_id: contactId, p_confirmed: Boolean(confirmed) });
  },

  async listMyNotifications(limit = 100) {
    const safeLimit = Number.isInteger(limit) ? Math.max(1, Math.min(100, limit)) : 100;
    return rows(await rpc('list_my_notifications', { p_limit: safeLimit })).map((row) => ({
      id: row.notification_id,
      caseId: row.case_id || null,
      eventId: row.event_id,
      eventType: row.event_type,
      createdAt: row.created_at,
      readAt: row.read_at || null,
    }));
  },

  async markMyNotificationRead(notificationId) {
    if (typeof notificationId !== 'string' || !notificationId) throw new Error('Choose a notification to mark as read.');
    return rpc('mark_my_notification_read', { p_notification_id: notificationId });
  },

  async listResidents() {
    return (await signPhotoRows(await rpc('list_accessible_residents_with_photos'))).map(mapResident);
  },

  async getResident(residentId) {
    return (await this.listResidents()).find((resident) => resident.id === residentId) || null;
  },

  async listAccounts() {
    return (await signPhotoRows(await rpc('list_barangay_profiles_with_photos'))).map((row) => ({
      id: row.profile_id,
      fullName: row.full_name,
      phoneNumber: row.phone,
      email: row.email,
      position: row.position || '',
      home_address: row.home_address || '',
      role: ROLE_FROM_DB[row.role] || row.role,
      is_active: row.is_active,
      barangay_id: row.barangay_id,
      photo_url: row.photo_url || null,
    }));
  },

  async listGuardians() { return (await this.listAccounts()).filter((row) => row.role === 'guardian'); },
  async listResponders() { return (await this.listAccounts()).filter((row) => row.role === 'barangay_responder'); },

  async listActiveIncidents({ includeClosed = false } = {}) {
    const [caseResult, photoResult] = await Promise.all([
      rpc('list_assistance_cases', { p_include_closed: includeClosed }),
      rpc('list_accessible_case_responder_photos'),
    ]);
    const photos = await signPhotoRows(photoResult);
    const photoByProfile = new Map(photos.map((row) => [row.profile_id, row.photo_url]));
    return rows(caseResult).map((row) => mapCase({
      ...row,
      assigned_responder_photo_url: row.assigned_responder_photo_url || photoByProfile.get(row.assigned_responder_id) || null,
    }));
  },

  async listResidentHistory(residentId) {
    // History rows carry only the backend status; translate it the same way as
    // the case list so "in_progress" doesn't read as a new, unassigned alert.
    return rows(await rpc('list_resident_case_history', { p_resident_id: residentId })).map((row) => ({
      ...row, id: row.case_id, status: row.status === 'in_progress' ? 'assigned' : row.status === 'new' ? 'active' : row.status,
    }));
  },

  async getIncident(caseId) {
    const [result, overview] = await Promise.all([
      rpc('get_assistance_case', { p_case_id: caseId }),
      this.listActiveIncidents({ includeClosed: true }),
    ]);
    const detail = rows(result)[0];
    if (!detail) return null;
    const row = rows(overview).find((item) => item.case_id === caseId);
    // The detail RPC intentionally omits assignment identity. Merge the
    // authorized case-list row so accept/decline can send its assignment ID.
    return mapCase({ ...row, ...detail, assigned_responder_photo_url: row?.assigned_responder_photo_url || detail.assigned_responder_photo_url });
  },

  async getCaseReports(caseId) {
    if (!caseId) throw new Error('Choose a case before viewing its report.');
    return rows(await rpc('get_case_report_details', { p_case_id: caseId })).map((row) => ({
      id: row.report_id,
      caseId: row.case_id,
      assignmentId: row.assignment_id,
      submittedBy: row.submitted_by,
      responderName: row.responder_name || 'Assigned responder',
      actionsTaken: row.actions_taken,
      residentCondition: row.resident_condition,
      outcome: row.outcome,
      handoverDetails: row.handover_details || null,
      submittedAt: row.submitted_at,
      reviewedBy: row.reviewed_by || null,
      reviewerName: row.reviewer_name || null,
      reviewedAt: row.reviewed_at || null,
    }));
  },

  async getCaseLiveLocation(caseId) {
    const withAddress = await optionalRpc('get_case_live_location_with_address', { p_case_id: caseId });
    const result = withAddress.unavailable
      ? await rpc('get_case_live_location', { p_case_id: caseId })
      : withAddress.data;
    const row = rows(result)[0];
    if (!row) return null;
    return {
      state: row.share_state,
      latitude: row.latitude,
      longitude: row.longitude,
      accuracyMeters: row.accuracy_meters,
      lastSharedAt: row.last_shared_at,
      expiresAt: row.expires_at,
      estimatedAddress: row.estimated_address || null,
      locationDescription: row.location_description || null,
    };
  },

  async listCaseRequestLocations(caseId) {
    const result = await rpc('list_case_request_locations', { p_case_id: caseId });
    return rows(result).map((row) => {
      // The deployed RPC contract exposes `sharing_status`; newer optional
      // columns may refine the point state, but must not make a valid current
      // coordinate disappear when that column is absent.
      const locationStatus = row.location_status || row.sharing_status || 'unavailable';
      return {
        requesterNumber: row.requester_number == null ? null : Number(row.requester_number),
        activeRequestCount: Number(row.active_request_count || 0),
        state: row.sharing_status || locationStatus,
        locationStatus,
        latitude: row.latitude,
        longitude: row.longitude,
        accuracyMeters: row.accuracy_meters,
        lastSharedAt: row.last_shared_at,
        expiresAt: row.expires_at,
        ...(row.estimated_address ? { estimatedAddress: row.estimated_address } : {}),
        locationDescription: row.location_description || null,
      };
    });
  },

  // Initial, retained and latest points per requester, in server order. Only
  // same-barangay officials, assigned responders and verified linked
  // guardians may call it; each read is audited by the server.
  // Rows are returned as the server sent them; utils/locationHistory.js
  // normalizes, groups and orders them.
  async listCaseLocationHistory(caseId) {
    return rows(await rpc('list_case_location_history_with_addresses', { p_case_id: caseId }));
  },

  async listCaseLocationHistoryStatus(caseId) {
    return rows(await rpc('list_case_location_history_status', { p_case_id: caseId })).map((row) => ({
      requesterNumber: row.requester_number == null ? null : Number(row.requester_number),
      historyStatus: row.history_status || 'history_unavailable',
      locationSubmissionStatus: row.location_submission_status || 'unknown',
    }));
  },

  // Case lifecycle events are fetched only when an authorized viewer opens
  // location history. The database applies the same case authorization as
  // get_case_history; the UI uses event type/time only, never reason or actor ID.
  async getCaseHistory(caseId) {
    return rows(await rpc('get_case_history', { p_case_id: caseId })).map((event) => ({
      event_id: event.event_id,
      event_type: event.event_type,
      created_at: event.created_at,
    }));
  },

  async listAuditLogs() {
    return rows(await rpc('list_my_audit_history', { p_limit: 100 }));
  },

  // One page of the official's barangay activity history, newest first by
  // default. `after` is the last row of the previous page. Returns display
  // fields only (no metadata, tokens or coordinates).
  async listAuditHistoryPage({ from = null, to = null, after = null, oldestFirst = false, limit = 500 } = {}) {
    const iso = (value) => (value == null ? null : new Date(value).toISOString());
    return rows(await rpc('list_audit_history_page', {
      p_from: iso(from), p_to: iso(to),
      p_after_created_at: after ? after.createdAt : null, p_after_id: after ? after.id : null,
      p_oldest_first: !!oldestFirst, p_limit: limit,
    }));
  },

  // assign_responder refuses a case that still has a pending or accepted
  // assignment; replacing that responder must go through reassign_responder
  // with a recorded reason. A declined assignment has ended, so plain assign works.
  async assignResponder(caseId, responderId, reason = null) {
    const [current, listed] = await Promise.all([
      this.getIncident(caseId),
      this.listActiveIncidents({ includeClosed: false }),
    ]);
    if (!current) throw new Error('This alert is no longer available. Refresh and try again.');
    const active = rows(listed).find((item) => item.case_id === caseId);
    const hasActiveAssignment = ['pending_acceptance', 'accepted'].includes(active?.assignment_status);
    if (hasActiveAssignment) {
      if (active.assigned_responder_id === responderId) throw new Error('This responder is already assigned to the alert.');
      if (!reason || !reason.trim()) throw new Error('A reason is required to reassign the responder.');
      return rpc('reassign_responder', {
        p_case_id: caseId, p_responder_id: responderId, p_reason: reason.trim(), p_expected_version: current.version,
      });
    }
    return rpc('assign_responder', { p_case_id: caseId, p_responder_id: responderId, p_expected_version: current.version });
  },

  async submitIncidentConfirmation(caseId, body) {
    const profile = profileCache || await getMyProfile();
    if (!['guardian', 'barangay_responder', 'barangay_official'].includes(profile.role)) throw new Error('This account cannot record a safety observation.');
    return rpc('record_safety_observation', {
      p_case_id: caseId,
      p_observation: body.decision,
      p_basis: body.basis || 'unknown',
      p_note: body.note || null,
    });
  },

  async markGuardianUnreachable(caseId, reason) {
    const profile = profileCache || await getMyProfile();
    if (profile.role === 'barangay_responder') {
      return rpc('record_guardian_contact_attempt', { p_case_id: caseId, p_reason: reason });
    }
    return rpc('mark_guardian_unreachable', { p_case_id: caseId, p_reason: reason });
  },

  async markResponderUnreachable(caseId, reason) {
    return rpc('record_responder_unreachable', { p_case_id: caseId, p_reason: reason });
  },

  async closeIncident(caseId, reason) {
    if (!reason || !reason.trim()) throw new Error('A closure reason is required.');
    const current = await this.getIncident(caseId);
    if (!current) throw new Error('Case not found.');
    return rpc('close_assistance_case', {
      p_case_id: caseId,
      p_closure_reason: reason.trim(),
      p_expected_version: current.version,
    });
  },

  async respondToAssignment(caseId, decision, reason = null) {
    const current = await this.getIncident(caseId);
    if (!current?.assignment_id) throw new Error('No responder assignment is available.');
    return rpc('respond_to_assignment', {
      p_assignment_id: current.assignment_id, p_decision: decision, p_reason: reason,
    });
  },

  async reopenIncident(caseId, reason) {
    const current = await this.getIncident(caseId);
    if (!current) throw new Error('Case not found.');
    return rpc('reopen_assistance_case', { p_case_id: caseId, p_reason: reason, p_expected_version: current.version });
  },

  async getDashboardStats() {
    const cases = await this.listActiveIncidents({ includeClosed: true });
    return {
      total: cases.length,
      open: cases.filter((item) => item.status === 'active').length,
      escalated: cases.filter((item) => item.status === 'escalated').length,
      closed: cases.filter((item) => item.status === 'closed').length,
    };
  },

  subscribeToUpdates(profileId, onUpdate) {
    if (!profileId || typeof onUpdate !== 'function') return () => {};
    const channel = supabase.channel(`qralalay:profile:${profileId}`, { config: { private: true } })
      .on('broadcast', { event: 'case_event' }, (message) => onUpdate(message?.payload || {}))
      .subscribe();
    return () => { supabase.removeChannel(channel).catch(() => {}); };
  },

  async registerPushToken({ pushToken }) {
    return rpc('register_my_device_token', { p_expo_token: pushToken });
  },

  async unregisterPushToken() {
    const pushToken = await getExpoPushToken();
    if (pushToken) return rpc('unregister_my_device_token', { p_expo_token: pushToken });
    return true;
  },

  async generateQr({ residentId }) {
    const { data, error } = await supabase.functions.invoke('issue-qr-card', { body: { residentId } });
    await functionFailure(error);
    const publicScanUrl = data?.data?.publicUrl;
    return { id: data?.data?.cardId, token: data?.data?.token, publicUrl: publicScanUrl, publicScanUrl };
  },

  async revokeQr(card, reason = 'QR card revoked by an authorized official.') {
    const cardId = typeof card === 'string' ? card : card?.id;
    if (!cardId) throw new Error('The QR card ID is not available to revoke this card.');
    return rpc('revoke_qr_card', { p_card_id: cardId, p_reason: reason });
  },

  // Guardian relationships for one resident, including pending ones.
  async listResidentGuardianLinks(residentId) {
    const result = await optionalRpc('list_resident_guardian_links', { p_resident_id: residentId });
    if (result.unavailable) return { unavailable: true, links: [] };
    return {
      unavailable: false,
      links: rows(result.data).filter((row) => row.status !== 'revoked').map((row) => ({
        id: row.link_id, guardianId: row.guardian_profile_id, guardianName: row.guardian_name,
        guardianPhone: row.guardian_phone || '', guardianEmail: row.guardian_email || '',
        guardianActive: row.guardian_is_active === true, emailConfirmed: row.guardian_email_confirmed === true,
        relationship: row.relationship, status: row.status, verifiedAt: row.verified_at,
      })),
    };
  },

  // The official's explicit confirmation is recorded as approval in one
  // audited transaction. Historical pending links are approved in place.
  async approveGuardianRelationship({ residentId, guardianId, relationship, context = 'linking' }) {
    if (!residentId || !guardianId || !relationship) throw new Error('Choose a guardian and relationship before confirming.');
    const result = await optionalRpc('approve_guardian_relationship', {
      p_resident_id: residentId,
      p_guardian_profile_id: guardianId,
      p_relationship: relationship,
      p_context: context,
    });
    if (result.unavailable) throw pendingError('Approving a guardian relationship');
    return { linkId: result.data, status: 'verified' };
  },

  async linkGuardianToResident({ residentId, guardianId, relationship }) {
    return this.approveGuardianRelationship({ residentId, guardianId, relationship, context: 'linking' });
  },

  async unlinkGuardianRelationship(linkId, reason) {
    if (!linkId || !reason?.trim()) throw new Error('A relationship and reason are required to unlink a guardian.');
    return rpc('review_guardian_link', { p_link_id: linkId, p_decision: 'revoked', p_reason: reason.trim() });
  },

  async resendAccountInvitation(profileId) {
    if (!profileId) throw new Error('Choose a pending account to resend its invitation.');
    const { data, error } = await supabase.functions.invoke('resend-guardian-invitation', { body: { profileId } });
    await functionFailure(error);
    return {
      authAccepted: data?.data?.authAccepted === true || data?.data?.resent === true,
      deliveryConfirmed: data?.data?.deliveryConfirmed === true,
    };
  },

  // Keep the legacy method name for screens and clients that still call it.
  async resendGuardianInvitation(profileId) {
    return this.resendAccountInvitation(profileId);
  },

  // Email-confirmed status per profile, when the backend provides it.
  async listAccountStatus() {
    const result = await optionalRpc('list_barangay_account_management_status');
    const rowsResult = result.unavailable ? await optionalRpc('list_barangay_profiles_with_status') : result;
    if (rowsResult.unavailable) return null;
    return new Map(rows(rowsResult.data).map((row) => [row.profile_id, {
      emailConfirmed: row.email_confirmed === true,
      phoneConfirmed: row.phone_confirmed === true,
      hasAuthUser: row.has_auth_user === true,
      activationPreauthorized: row.activation_preauthorized === true,
      activationVerificationSatisfied: row.activation_verification_satisfied === true,
      canDelete: row.can_delete === true,
      deleteBlockReason: row.delete_block_reason || null,
      deletionPending: row.deletion_pending === true,
    }]));
  },

  // Active card metadata only; never a token.
  async getResidentQrCard(residentId) {
    const result = await optionalRpc('get_resident_edit_details', { p_resident_id: residentId });
    if (result.unavailable) return { unavailable: true, card: null };
    const row = rows(result.data)[0];
    return { unavailable: false, card: row?.qr_card_id
      ? { id: row.qr_card_id, issuedAt: row.qr_card_issued_at, reexportable: row.qr_card_reexportable === true } : null };
  },

  // Re-exports the existing card without replacing it (authorized, audited).
  // Re-exports the active card without rotating it. Failures never replace the
  // card: QR_EXPORT_UNAVAILABLE (409) marks an older card that still works but
  // cannot be shown again; a gateway 404 means the function is not deployed.
  async exportExistingQr({ cardId }) {
    if (!cardId) throw pendingError('Re-exporting an existing QR card');
    const { data, error } = await supabase.functions.invoke('export-qr-card', { body: { cardId } });
    if (error) {
      const failure = await functionFailure(error).catch((reason) => reason);
      if (failure.status === 404 && failure.code !== 'QR_CARD_NOT_FOUND') throw pendingError('Re-exporting an existing QR card');
      throw failure;
    }
    const publicScanUrl = data?.data?.publicUrl;
    return { id: data?.data?.cardId, publicUrl: publicScanUrl, publicScanUrl };
  },

  // Registration order: create the resident, store and verify the photo,
  // then link the guardian. If the photo step fails the error carries the
  // resident id so the screen can retry the photo on the same record (no
  // duplicate) and the guardian is not linked to an incomplete registration.
  // A QR card is only issued after this resolves, and the backend refuses
  // one without a stored photo.
  async enrollResident(input) {
    if (!input.photo) {
      const required = new Error(RESIDENT_PHOTO_REQUIRED_MESSAGE);
      required.code = RESIDENT_PHOTO_REQUIRED;
      throw required;
    }
    if (!input.photoConsent?.authorityConfirmed || !['resident', 'authorized_representative'].includes(input.photoConsent.source)
      || !['in_person_verbal', 'written_consent'].includes(input.photoConsent.method)) {
      const required = new Error(RESIDENT_PHOTO_CONSENT_REQUIRED_MESSAGE);
      required.code = RESIDENT_PHOTO_CONSENT_REQUIRED;
      throw required;
    }
    const residentId = input.existingResidentId || await rpc('create_resident_with_birth_date', {
      p_full_name: input.fullName,
      p_phone: input.phone || null,
      p_address: input.homeAddress || null,
      p_resident_category: input.residentType || null,
      p_display_name: null,
      p_assistance_instructions: null,
      p_public_disclosure_approved: false,
      p_disclosure_reference: null,
      p_date_of_birth: input.dateOfBirth || null,
    });
    let photoUrl;
    try {
      ({ photo_url: photoUrl } = await this.setResidentPhoto(residentId, input.photo, input.photoConsent));
    } catch (photoError) {
      photoError.photoCode = photoError.code;
      photoError.code = RESIDENT_PHOTO_UPLOAD_FAILED;
      photoError.residentId = residentId;
      photoError.residentName = input.fullName;
      throw photoError;
    }
    try {
      const linked = await this.linkEnrollmentGuardian(residentId, input);
      return { ...linked, photo_url: photoUrl };
    } catch (guardianError) {
      // The photo is stored; the screen issues the QR card without uploading again.
      guardianError.photoUrl = photoUrl;
      throw guardianError;
    }
  },

  async linkEnrollmentGuardian(residentId, input) {
    try {
      if (input.guardianId) {
        if (input.relationshipApproved !== true) throw new Error('Confirm the guardian relationship before saving.');
        await this.approveGuardianRelationship({
          residentId, guardianId: input.guardianId,
          relationship: input.relationship || 'Guardian', context: 'registration',
        });
        return {
          id: residentId, full_name: input.fullName, resident_category: input.residentType || null,
          guardianName: input.guardianName || null, relationship: input.relationship || 'Guardian',
          guardianRelationshipStatus: 'verified', guardianAccountState: 'existing',
        };
      }
      if (input.newGuardian) {
        // Email only: phone sign-in is not configured, so a phone-only
        // guardian could never sign in.
        if (!input.newGuardian.email) throw new Error('The care recipient was registered, but a guardian invitation needs an email address.');
        if (input.relationshipApproved !== true) throw new Error('Confirm the guardian relationship before saving.');
        // The backend records approval with the invitation. Account activation
        // and confirmed email remain independent access requirements.
        const { data, error } = await supabase.functions.invoke('invite-account', {
          body: {
            email: input.newGuardian.email,
            fullName: input.newGuardian.fullName,
            phone: input.newGuardian.phone || null,
            role: 'guardian',
            wardIds: [residentId],
            relationship: input.newGuardian.relation || 'Guardian',
            relationshipApproved: true,
          },
        });
        if (error) {
          const detailed = await functionFailure(error).catch((reason) => reason);
          if (detailed?.code === '23505') {
            detailed.code = 'DUPLICATE_ACCOUNT_IDENTITY';
            detailed.message = 'This email address or mobile number is already used by another QRAlalay account.';
          }
          detailed.code = detailed.code || 'GUARDIAN_INVITATION_FAILED';
          detailed.message = `Care recipient registered, but the guardian invitation could not be sent: ${detailed.message}`;
          if (detailed.code === 'INVITATION_DELIVERY_FAILED') {
            detailed.guardianRelationshipStatus = 'verified';
            detailed.guardianInvitationStatus = 'not_accepted';
            detailed.guardianName = input.newGuardian.fullName;
            detailed.relationship = input.newGuardian.relation || 'Guardian';
          }
          throw detailed;
        }
        const guardianId = data?.data?.profileId;
        if (!guardianId) throw new Error('The guardian invitation did not return an account.');
        return {
          id: residentId, full_name: input.fullName, resident_category: input.residentType || null,
          guardianId, guardianName: input.newGuardian.fullName, relationship: input.newGuardian.relation || 'Guardian',
          guardianRelationshipStatus: 'verified',
          guardianInvitationStatus: data?.data?.invitationSent === true ? 'auth_accepted' : 'not_sent',
        };
      }
    } catch (guardianError) {
      // The resident already exists; let the screen continue with it.
      guardianError.residentId = residentId;
      guardianError.residentName = input.fullName;
      if (!/^Resident created/.test(guardianError.message || '')) {
        guardianError.message = `Care recipient registered, but the guardian could not be linked: ${guardianError.message}`;
      }
      throw guardianError;
    }
    return { id: residentId, full_name: input.fullName, resident_category: input.residentType || null,
      guardianRelationshipStatus: 'none' };
  },


  // Partial update only. The older full-row RPC overwrote every column,
  // including fields this app never edits (assistance instructions and the
  // public-disclosure approval), so it is deliberately not used as a fallback.
  async updateResident(residentId, input) {
    const FIELD_MAP = { fullName: 'full_name', phone: 'phone', homeAddress: 'address', residentType: 'resident_category',
      displayName: 'display_name', assistanceInstructions: 'assistance_instructions', dateOfBirth: 'date_of_birth' };
    const changes = {};
    for (const [key, column] of Object.entries(FIELD_MAP)) {
      if (input[key] !== undefined) changes[column] = typeof input[key] === 'string' ? (input[key].trim() || null) : input[key];
    }
    if (changes.full_name === null) throw new Error('Full name is required.');
    if (!Object.keys(changes).length) throw new Error('There are no changes to save.');
    const patched = await optionalRpc('update_resident_fields', { p_resident_id: residentId, p_changes: changes });
    if (patched.unavailable) throw pendingError('Editing resident information');
    return this.getResident(residentId);
  },

  async createAccount(input) {
    const email = input.email?.trim().toLowerCase() || null;
    const phone = input.phone?.trim() || null;
    if (!email && !phone) throw new Error('An email address or phone number is required to create an account.');
    const role = input.role === 'barangay_official' ? 'official'
      : input.role === 'barangay_responder' ? 'responder' : input.role;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    const { data, error } = await supabase.functions.invoke('invite-account', {
      body: {
        email,
        fullName: input.fullName,
        phone,
        role,
        wardIds: input.residentIds || input.wardIds || [],
        ...(input.relationship ? { relationship: input.relationship } : {}),
        position: input.position || null,
        homeAddress: input.homeAddress || null,
      },
    });
    try { await functionFailure(error); }
    catch (failure) {
      if (failure?.code === '23505') {
        const duplicate = new Error('This email address or mobile number is already used by another QRAlalay account.');
        duplicate.code = 'DUPLICATE_ACCOUNT_IDENTITY';
        throw duplicate;
      }
      throw failure;
    }
    return {
      id: data?.data?.profileId,
      profileId: data?.data?.profileId,
      invitationSent: data?.data?.invitationSent,
      phoneVerificationRequired: data?.data?.phoneVerificationRequired || false,
    };
  },

  async registerGuardian(input) {
    const result = await this.createAccount({
      ...input,
      role: 'guardian',
      residentIds: input.residentIds || [],
    });
    return {
      id: result.profileId,
      profileId: result.profileId,
      full_name: input.fullName,
      phone_number: input.phone || null,
      email: input.email,
      invitationSent: result.invitationSent,
      phoneVerificationRequired: result.phoneVerificationRequired,
    };
  },

  async updateAccount(profileId, input) {
    const requestedEmail = input.email?.trim().toLowerCase();
    if (requestedEmail && requestedEmail !== profileCache?.email?.toLowerCase()) {
      if (profileId !== profileCache?.id) {
        const error = new Error('A linked user must change their sign-in email through their own verified account.');
        error.code = 'EMAIL_CHANGE_REQUIRES_VERIFICATION';
        throw error;
      }
      const { error } = await supabase.auth.updateUser({ email: requestedEmail });
      fail(error);
    }
    try {
      await rpc('update_profile_details_with_work_info', {
        p_profile_id: profileId,
        p_full_name: input.fullName || input.name,
        p_phone: input.phone || input.phoneNumber || null,
        p_position: input.position || null,
        p_home_address: input.homeAddress || input.address || null,
      });
    } catch (error) {
      if (error?.code === '23505' && /already used by another QRAlalay account/i.test(error.message || '')) {
        error.code = 'DUPLICATE_ACCOUNT_IDENTITY';
      }
      throw error;
    }
    return true;
  },

  async deleteAccount(profileId, reason) {
    if (!profileId || !reason?.trim()) throw new Error('Choose an eligible account and enter a reason.');
    const { data, error } = await supabase.functions.invoke('delete-account', {
      body: { profileId, reason: reason.trim() },
    });
    await functionFailure(error);
    if (data?.data?.removed !== true) throw new Error('The account removal was not confirmed. Check the account status before retrying.');
    return { removed: true };
  },

  async changeAccountRole(profileId, input) {
    const roleValue = input.role === 'Barangay Official' || input.role === 'barangay_official' ? 'official'
      : input.role === 'Barangay Responder' || input.role === 'barangay_responder' ? 'responder' : input.role;
    return rpc('change_profile_role', {
      p_profile_id: profileId, p_role: roleValue, p_reason: input.reason || 'Role updated by authorized official.',
    });
  },

  async setAccountActive(profileId, isActive) {
    return rpc('set_profile_active', {
      p_profile_id: profileId, p_active: isActive,
      p_reason: isActive ? 'Account activated by authorized official.' : 'Account deactivated by authorized official.',
    });
  },

  async resolveIncident(caseId, report) {
    if (!report || typeof report !== 'object') throw new Error('An explicit responder report and outcome are required.');
    const actions = `Reason for assistance: ${report.natureOfEmergency}\n${report.actionsTaken}`;
    return rpc('submit_case_report', {
      p_case_id: caseId,
      p_actions_taken: actions,
      p_resident_condition: report.conditionOfResident,
      p_outcome: report.outcome,
      p_handover_details: report.handoverDetails || null,
    });
  },

  async getMyProfilePhoto() { return (await getMyProfile()).photoUrl || null; },
  async setMyPhoto(image) {
    const profile = profileCache || await getMyProfile();
    const result = await savePhoto('profiles', profile.id, image, 'set_profile_photo_path');
    profileCache = { ...profile, photoUrl: result.photo_url };
    return result;
  },
  async setAccountPhoto(profileId, image) {
    const result = await savePhoto('profiles', profileId, image, 'set_profile_photo_path');
    return result;
  },
  async setResidentPhoto(residentId, image, consent) {
    return savePhoto('residents', residentId, image, 'set_resident_photo_path', residentId, consent);
  },
  resetCache() {
    profileCache = null;
  },
};
