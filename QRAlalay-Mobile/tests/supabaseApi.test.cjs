const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readEnglish } = require('./english.cjs');

const sourcePath = path.join(__dirname, '../services/supabaseApi.js');
const apiSource = fs.readFileSync(sourcePath, 'utf8');
let moduleNumber = 0;
const residentPhotoModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '../constants/residentPhoto.js'), 'utf8')).toString('base64')}`;
const locationConsentModule = `data:text/javascript;base64,${Buffer.from(
  fs.readFileSync(path.join(__dirname, '../constants/locationConsent.js'), 'utf8')).toString('base64')}`;

function asModule(source) {
  return `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
}

async function loadSupabaseApi(fixture) {
  const fixtureKey = `__qralalaySupabaseApiFixture${moduleNumber++}`;
  globalThis[fixtureKey] = fixture;
  const injected = apiSource
    .replace("import { supabase } from './supabase';", `const { supabase } = globalThis.${fixtureKey};`)
    .replace("import { getExpoPushToken } from './notifications';", `const { getExpoPushToken } = globalThis.${fixtureKey};`)
    .replace("import { sessionStorage } from './sessionStorage';", `const { sessionStorage } = globalThis.${fixtureKey};`)
    .replace("import * as Crypto from 'expo-crypto';", `const { Crypto } = globalThis.${fixtureKey};`)
    .replace("from '../constants/locationConsent';", `from '${locationConsentModule}';`)
    .replace("from '../constants/residentPhoto';", `from '${residentPhotoModule}';`);
  return import(asModule(injected));
}

function fixture() {
  const calls = [];
  return {
    calls,
    Crypto: {
      randomUUID: () => '12345678-1234-4234-8234-123456789abc',
      async getRandomBytesAsync(length) { return Uint8Array.from({ length }, (_, index) => index); },
    },
    getExpoPushToken: async () => null,
    sessionStorage: {
      async getItem() { return null; },
      async setItem() {},
      async removeItem() {},
    },
    supabase: {
      functions: {
        async invoke(name, options) {
          calls.push({ name, options });
          if (name === 'public-assistance-status') return { data: null, error: {
            message: 'Edge Function returned a non-2xx status code',
            context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } }) },
          } };
          return { data: { data: options.body?.email
            ? { profileId: 'profile-123', invitationSent: true }
            : { profileId: 'profile-123', invitationSent: false, phoneVerificationRequired: true } }, error: null };
        },
      },
      auth: {
        async verifyOtp() { return { data: { session: { access_token: 'access', refresh_token: 'refresh' } }, error: null }; },
        async getUser() { return { data: { user: { id: 'auth-123', email: null } }, error: null }; },
        async signOut() { return { error: null }; },
      },
      async rpc(name, args) {
        calls.push({ rpc: name, args });
        if (name === 'get_my_profile_with_photos') return { data: [{
          profile_id: 'profile-123', role: 'guardian', full_name: 'Guardian Example', is_active: true,
        }], error: null };
        return { data: true, error: null };
      },
    },
  };
}


// A tiny valid JPEG header, and a storage double that records uploads.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]).toString('base64');
const PHOTO_CONSENT = { source: 'resident', method: 'in_person_verbal', authorityConfirmed: true };
function withPhotoStorage(mock, { failUpload = false, unsigned = false } = {}) {
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => {
    if (name === 'list_accessible_residents_with_photos') {
      const created = mock.calls.filter((item) => item.rpc === 'create_resident_with_birth_date').length;
      return { data: [{ resident_id: mock.residentId || (created ? 'res-new' : 'res-old'), photo_path: null }], error: null };
    }
    if (name === 'set_resident_photo_path') { mock.calls.push({ rpc: name, args }); return { data: null, error: null }; }
    return rpc(name, args);
  };
  mock.supabase.storage = { from: () => ({
    async upload(pathName) { mock.calls.push({ upload: pathName }); return { error: failUpload ? { message: 'Network request failed' } : null }; },
    async remove(paths) { mock.calls.push({ remove: paths }); return { error: null }; },
    async createSignedUrl() { return { data: unsigned ? null : { signedUrl: 'https://storage.example.test/signed' }, error: null }; },
  }) };
  return mock;
}

test('Supabase adapter implements every mobile API method', async () => {
  const { supabaseApi } = await loadSupabaseApi(fixture());
  const apiText = fs.readFileSync(path.join(__dirname, '../services/api.js'), 'utf8');
  const legacyApi = apiText.match(/const legacyApi = \{([\s\S]*?)\n\};/)[1];
  const methodNames = [...legacyApi.matchAll(/^\s{2}([A-Za-z_$][\w$]*)\s*(?:\(|:)/gm)].map((match) => match[1]);
  const missing = methodNames.filter((name) => !(name in supabaseApi));
  assert.deepEqual(missing, []);
});

test('case location is retrieved only through the authorized case RPC', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [{
      share_state: 'stale', latitude: 14.6, longitude: 120.97, accuracy_meters: 18,
      last_shared_at: '2026-11-30T02:00:00Z', expires_at: '2026-11-30T02:30:00Z',
      estimated_address: 'Juan Luna Street, Barangay 206, Tondo, Manila',
      location_description: 'Near Barangay Hall',
    }], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.getCaseLiveLocation('case-1'), {
    state: 'stale', latitude: 14.6, longitude: 120.97, accuracyMeters: 18,
    lastSharedAt: '2026-11-30T02:00:00Z', expiresAt: '2026-11-30T02:30:00Z',
    estimatedAddress: 'Juan Luna Street, Barangay 206, Tondo, Manila',
    locationDescription: 'Near Barangay Hall',
  });
  assert.deepEqual(mock.calls[0], { rpc: 'get_case_live_location_with_address', args: { p_case_id: 'case-1' } });

  // Older backends without the additive address RPC fall back cleanly.
  const fallbackMock = fixture();
  fallbackMock.supabase.rpc = async (name, args) => {
    fallbackMock.calls.push({ rpc: name, args });
    if (name === 'get_case_live_location_with_address') return { data: null, error: { code: 'PGRST202', message: 'not found' } };
    return { data: [{ share_state: 'live', latitude: 14.61, longitude: 120.97, accuracy_meters: 10, last_shared_at: '2026-12-07T02:00:00Z', expires_at: '2026-12-07T02:30:00Z' }], error: null };
  };
  const { supabaseApi: fallbackApi } = await loadSupabaseApi(fallbackMock);
  const fallback = await fallbackApi.getCaseLiveLocation('case-2');
  assert.equal(fallback.state, 'live');
  assert.equal(fallback.estimatedAddress, null);
  assert.equal(fallbackMock.calls[1].rpc, 'get_case_live_location');
});

test('submitted case reports load every persisted submission with attribution and review status', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [
      { report_id: 'report-new', case_id: 'case-1', assignment_id: 'assignment-1', submitted_by: 'responder-1',
        responder_name: 'Synthetic Responder', actions_taken: 'Reason for assistance: Fell\nProvided support',
        resident_condition: 'Calm and responsive', outcome: 'assisted_independently', handover_details: null,
        submitted_at: '2026-12-03T01:00:00Z', reviewed_by: null, reviewer_name: null, reviewed_at: null },
      { report_id: 'report-old', case_id: 'case-1', assignment_id: 'assignment-1', submitted_by: 'responder-1',
        responder_name: 'Synthetic Responder', actions_taken: 'Earlier submission', resident_condition: 'Other',
        outcome: 'referred', handover_details: 'Synthetic service handover', submitted_at: '2026-12-02T01:00:00Z',
        reviewed_by: 'official-1', reviewer_name: null, reviewed_at: '2026-12-02T02:00:00Z' },
    ], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.getCaseReports('case-1'), [
    { id: 'report-new', caseId: 'case-1', assignmentId: 'assignment-1', submittedBy: 'responder-1',
      responderName: 'Synthetic Responder', actionsTaken: 'Reason for assistance: Fell\nProvided support',
      residentCondition: 'Calm and responsive', outcome: 'assisted_independently', handoverDetails: null,
      submittedAt: '2026-12-03T01:00:00Z', reviewedBy: null, reviewerName: null, reviewedAt: null },
    { id: 'report-old', caseId: 'case-1', assignmentId: 'assignment-1', submittedBy: 'responder-1',
      responderName: 'Synthetic Responder', actionsTaken: 'Earlier submission', residentCondition: 'Other',
      outcome: 'referred', handoverDetails: 'Synthetic service handover', submittedAt: '2026-12-02T01:00:00Z',
      reviewedBy: 'official-1', reviewerName: null, reviewedAt: '2026-12-02T02:00:00Z' },
  ]);
  assert.deepEqual(mock.calls, [{ rpc: 'get_case_report_details', args: { p_case_id: 'case-1' } }]);
});

test('requester locations use the role-scoped RPC and map only display fields', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [
      { requester_number: 1, active_request_count: 3, sharing_status: 'live', latitude: 14.6, longitude: 120.97,
        accuracy_meters: 12, last_shared_at: '2026-12-02T02:00:00Z', expires_at: '2026-12-02T02:30:00Z' },
      { requester_number: 2, active_request_count: 3, sharing_status: 'stale', latitude: 14.61, longitude: 120.98,
        accuracy_meters: 18, last_shared_at: '2026-12-02T01:55:00Z', expires_at: '2026-12-02T02:25:00Z', request_token_hash: 'must-not-map' },
      { requester_number: 3, active_request_count: 3, sharing_status: 'unavailable', latitude: null, longitude: null,
        accuracy_meters: null, last_shared_at: null, expires_at: null },
    ], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.listCaseRequestLocations('case-1'), [
    { requesterNumber: 1, activeRequestCount: 3, state: 'live', locationStatus: 'live', latitude: 14.6, longitude: 120.97,
      accuracyMeters: 12, lastSharedAt: '2026-12-02T02:00:00Z', expiresAt: '2026-12-02T02:30:00Z', locationDescription: null },
    { requesterNumber: 2, activeRequestCount: 3, state: 'stale', locationStatus: 'stale', latitude: 14.61, longitude: 120.98,
      accuracyMeters: 18, lastSharedAt: '2026-12-02T01:55:00Z', expiresAt: '2026-12-02T02:25:00Z', locationDescription: null },
    { requesterNumber: 3, activeRequestCount: 3, state: 'unavailable', locationStatus: 'unavailable', latitude: null, longitude: null,
      accuracyMeters: null, lastSharedAt: null, expiresAt: null, locationDescription: null },
  ]);
  assert.deepEqual(mock.calls, [{ rpc: 'list_case_request_locations', args: { p_case_id: 'case-1' } }]);
});

test('historical evidence uses the dedicated scoped history RPC without exposing credentials', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [{ record_id: 'fictional-record', update_id: 'fictional-update', request_session_id: 'fictional-request',
      location_session_id: 'fictional-session', requester_number: 1, active_request_count: 0, record_type: 'legacy_snapshot',
      sequence: 1, latitude: 14.62, longitude: 120.99, accuracy_meters: 16, device_captured_at: null,
      server_received_at: '2026-12-02T02:00:00Z', source: 'legacy_current_latest', location_description: 'Fictional landmark',
      record_state: 'historical', policy_version: 'fictional-v1', retention_expires_at: '2026-12-12T02:00:00Z',
      estimated_address: '[SYNTHETIC] 12 Rizal Street, Tondo, Manila' }], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.listCaseLocationHistory('case-1');
  assert.equal(result.length, 1);
  assert.equal(result[0].record_type, 'legacy_snapshot');
  assert.equal(result[0].record_state, 'historical');
  assert.equal(result[0].estimated_address, '[SYNTHETIC] 12 Rizal Street, Tondo, Manila');
  assert.equal(JSON.stringify(result).includes('request_token_hash'), false);
  assert.deepEqual(mock.calls, [{ rpc: 'list_case_location_history_with_addresses', args: { p_case_id: 'case-1' } }]);
});

test('location history status maps only requester states from the scoped RPC', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [
      { requester_number: 1, history_status: 'history_available', location_submission_status: 'submitted' },
      { requester_number: 2, history_status: 'no_location_submitted', location_submission_status: 'not_submitted' },
      { requester_number: 3, history_status: 'retention_expired', location_submission_status: 'submitted', latitude: 14.6 },
    ], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.listCaseLocationHistoryStatus('case-1'), [
    { requesterNumber: 1, historyStatus: 'history_available', locationSubmissionStatus: 'submitted' },
    { requesterNumber: 2, historyStatus: 'no_location_submitted', locationSubmissionStatus: 'not_submitted' },
    { requesterNumber: 3, historyStatus: 'retention_expired', locationSubmissionStatus: 'submitted' },
  ]);
  assert.deepEqual(mock.calls, [{ rpc: 'list_case_location_history_status', args: { p_case_id: 'case-1' } }]);
});

test('case timeline adapter exposes lifecycle type and time only, not actor or reason', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [{ event_id: 'event-1', event_type: 'case_closed', created_at: '2026-12-06T03:20:00Z',
      actor_id: 'private-actor', reason: 'private closure details' }], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.getCaseHistory('case-1'), [
    { event_id: 'event-1', event_type: 'case_closed', created_at: '2026-12-06T03:20:00Z' },
  ]);
  assert.deepEqual(mock.calls, [{ rpc: 'get_case_history', args: { p_case_id: 'case-1' } }]);
});

test('resident QR profile resolution sends only the QR token to the JWT-protected resolver', async () => {
  const mock = exportFixture(200, { residentId: 'resident-1' });
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.resolveResidentQr('q'.repeat(40)), { residentId: 'resident-1' });
  assert.deepEqual(mock.calls.map(({ name, options }) => [name, options.body]), [['resolve-resident-qr', { token: 'q'.repeat(40) }]]);
});

test('resident QR profile resolution propagates unauthorized backend rejection', async () => {
  const mock = exportFixture(403, { error: { code: '42501', message: 'This resident is outside your authorized access.' } });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.resolveResidentQr('q'.repeat(40)), (error) => error.status === 403);
  assert.equal(mock.calls[0].name, 'resolve-resident-qr');
});

test('registerGuardian sends a scoped Auth invitation and returns the legacy-shaped profile', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.registerGuardian({
    fullName: 'Guardian Example',
    email: 'guardian@example.test',
    phone: '+639171234567',
    residentIds: ['resident-123'],
    relationship: 'Parent',
  });

  assert.deepEqual(mock.calls, [{
    name: 'invite-account',
    options: { body: {
      email: 'guardian@example.test',
      fullName: 'Guardian Example',
      phone: '+639171234567',
      role: 'guardian',
      wardIds: ['resident-123'],
      relationship: 'Parent',
      position: null,
      homeAddress: null,
    } },
  }]);
  assert.deepEqual(result, {
    id: 'profile-123',
    profileId: 'profile-123',
    full_name: 'Guardian Example',
    phone_number: '+639171234567',
    email: 'guardian@example.test',
    invitationSent: true,
    phoneVerificationRequired: false,
  });
});

test('official account status includes server eligibility and pending-removal state', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'list_barangay_account_management_status') return { data: [
      { profile_id: 'eligible-profile', email_confirmed: false, phone_confirmed: false, has_auth_user: false,
        activation_verification_satisfied: false,
        activation_preauthorized: true, can_delete: true, delete_block_reason: null, deletion_pending: false },
      { profile_id: 'blocked-profile', email_confirmed: true, phone_confirmed: false, has_auth_user: true,
        activation_verification_satisfied: true,
        activation_preauthorized: false, can_delete: false,
        delete_block_reason: 'This account has signed in; keep it and deactivate it instead', deletion_pending: false },
      { profile_id: 'phone-profile', email_confirmed: false, phone_confirmed: true, has_auth_user: true,
        activation_verification_satisfied: true, activation_preauthorized: false, can_delete: false,
        delete_block_reason: 'This account has signed in; keep it and deactivate it instead', deletion_pending: false },
    ], error: null };
    return { data: true, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.listAccountStatus();
  assert.deepEqual(result.get('eligible-profile'), { emailConfirmed: false, phoneConfirmed: false,
    hasAuthUser: false, activationPreauthorized: true, activationVerificationSatisfied: false,
    canDelete: true, deleteBlockReason: null, deletionPending: false });
  assert.equal(result.get('blocked-profile').canDelete, false);
  assert.equal(result.get('phone-profile').activationVerificationSatisfied, true);
  assert.equal(result.get('phone-profile').phoneConfirmed, true);
  assert.deepEqual(mock.calls, [{ rpc: 'list_barangay_account_management_status', args: {} }]);
});

test('account details cannot bypass the verified email flow, and mobile edits use the protected profile RPC', async () => {
  const mock = fixture();
  let authEmailUpdateCalled = false;
  mock.supabase.auth.updateUser = async () => { authEmailUpdateCalled = true; return { error: null }; };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.updateAccount('profile-123', {
    fullName: 'Synthetic Official', email: 'another@example.test', phone: '+639171234567',
  }), (error) => error.code === 'EMAIL_CHANGE_REQUIRES_VERIFICATION');
  assert.equal(authEmailUpdateCalled, false);
  assert.equal(mock.calls.some((call) => call.rpc === 'update_profile_details_with_work_info'), false);

  await supabaseApi.updateAccount('profile-123', { fullName: 'Synthetic Official', phone: '+639171234567' });
  assert.equal(mock.calls.some((call) => call.rpc === 'update_profile_details_with_work_info'
    && call.args.p_phone === '+639171234567'), true);
});

test('account removal uses the protected function and requires a confirmed server result', async () => {
  const mock = fixture();
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    return { data: { data: { removed: true } }, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.deleteAccount('unused-profile', 'unused synthetic invite'), { removed: true });
  assert.deepEqual(mock.calls[0], { name: 'delete-account', options: { body: {
    profileId: 'unused-profile', reason: 'unused synthetic invite',
  } } });
  await assert.rejects(() => supabaseApi.deleteAccount('unused-profile', '  '), /enter a reason/i);
});

test('the shared app context exposes account removal to the official details screen', () => {
  const context = fs.readFileSync(path.join(__dirname, '../contexts/AppDataContext.js'), 'utf8');
  const screen = fs.readFileSync(path.join(__dirname, '../screens/official/UserDetailsScreen.js'), 'utf8');
  assert.match(context, /deleteUser:\s*\(id,\s*reason\)\s*=>\s*mutate\(\(\)\s*=>\s*api\.deleteAccount\(id,\s*reason\)\)/);
  assert.match(screen, /deleteUser\(user\.id,\s*reason\)/);
});

test('duplicate account identity is returned as a consistent actionable error', async () => {
  const mock = fixture();
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: {
      status: 409, json: async () => ({ error: { code: '23505', message: 'The request was rejected.' } }),
    } } };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.createAccount({ email: 'duplicate@example.test', fullName: 'Synthetic', role: 'responder' }),
    (error) => error.code === 'DUPLICATE_ACCOUNT_IDENTITY' && /already used/i.test(error.message));
});

test('phone-only guardian registration creates a pending phone-verification invitation', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.registerGuardian({ fullName: 'Guardian Example', phone: '+639171234567' });
  assert.equal(result.profileId, 'profile-123');
  assert.equal(result.invitationSent, false);
  assert.equal(result.phoneVerificationRequired, true);
  assert.deepEqual(mock.calls[0], { name: 'invite-account', options: { body: {
    email: null,
    fullName: 'Guardian Example',
    phone: '+639171234567',
    role: 'guardian',
    wardIds: [],
    position: null,
    homeAddress: null,
  } } });
});

test('phone OTP verifies and claims the phone invitation before loading the profile', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.verifyOtp({ channel: 'phone', identifier: '+639171234567', otp: '123456' });
  assert.equal(result.user.id, 'profile-123');
  assert.deepEqual(mock.calls.filter((call) => call.rpc).map((call) => call.rpc), [
    'claim_phone_invitation',
    'get_my_profile_with_photos',
  ]);
});

test('revokeQr calls the protected QR revocation RPC with card ID and reason', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.equal(await supabaseApi.revokeQr({ id: 'card-1' }, 'lost card'), true);
  assert.deepEqual(mock.calls[0], {
    rpc: 'revoke_qr_card',
    args: { p_card_id: 'card-1', p_reason: 'lost card' },
  });
  await assert.rejects(() => supabaseApi.revokeQr({ token: 'opaque-token' }), /QR card ID is not available/);
});

test('barangay contact adapter uses typed scoped list/save and official confirmation RPCs', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'list_my_barangay_contact_methods') return { data: [{
      contact_id: 'contact-1', label: 'Barangay 206', contact_type: 'phone', contact_value: '+639284166000',
      availability: null, is_primary: false, is_active: true, verified_at: '2026-12-07T00:00:00Z',
      zone_number: 19, district_number: 2, locality: 'Tondo, Manila, Philippines',
    }, {
      contact_id: 'contact-2', label: 'Barangay 206', contact_type: 'email', contact_value: 'oskee75@gmail.com',
      availability: null, is_primary: false, is_active: false, verified_at: null,
    }], error: null };
    return { data: name === 'save_barangay_contact_method' ? 'contact-2' : true, error: null };
  };

  assert.deepEqual(await supabaseApi.listBarangayContacts(), [{
    id: 'contact-1', label: 'Barangay 206', contactType: 'phone', value: '+639284166000', phone: '+639284166000',
    availability: '', isPrimary: false, isActive: true, verifiedAt: '2026-12-07T00:00:00Z',
    zoneNumber: 19, districtNumber: 2, locality: 'Tondo, Manila, Philippines',
  }, {
    id: 'contact-2', label: 'Barangay 206', contactType: 'email', value: 'oskee75@gmail.com', phone: null,
    availability: '', isPrimary: false, isActive: false, verifiedAt: null,
    zoneNumber: null, districtNumber: null, locality: null,
  }]);
  assert.equal(await supabaseApi.saveBarangayContactMethod({ id: 'contact-2', label: 'Barangay 206', contactType: 'email', value: 'oskee75@gmail.com' }), 'contact-2');
  assert.equal(await supabaseApi.verifyBarangayContact('contact-1', true), true);
  assert.deepEqual(mock.calls.filter((call) => call.rpc).map(({ rpc, args }) => [rpc, args]), [
    ['list_my_barangay_contact_methods', {}],
    ['save_barangay_contact_method', { p_contact_id: 'contact-2', p_label: 'Barangay 206', p_contact_type: 'email', p_contact_value: 'oskee75@gmail.com', p_availability: null, p_is_primary: false }],
    ['verify_barangay_contact', { p_contact_id: 'contact-1', p_confirmed: true }],
  ]);
});

test('notification inbox adapter reads only the authenticated profile and marks its own item read', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'list_my_notifications') return { data: [{
      notification_id: 'notification-1', case_id: 'case-1', event_id: 'event-1',
      event_type: 'case_report_submitted', created_at: '2026-12-03T00:00:00Z', read_at: null,
    }], error: null };
    return { data: true, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.listMyNotifications(500), [{
    id: 'notification-1', caseId: 'case-1', eventId: 'event-1', eventType: 'case_report_submitted',
    createdAt: '2026-12-03T00:00:00Z', readAt: null,
  }]);
  assert.equal(await supabaseApi.markMyNotificationRead('notification-1'), true);
  assert.deepEqual(mock.calls.filter((call) => call.rpc).map(({ rpc, args }) => [rpc, args]), [
    ['list_my_notifications', { p_limit: 100 }],
    ['mark_my_notification_read', { p_notification_id: 'notification-1' }],
  ]);
  await assert.rejects(() => supabaseApi.markMyNotificationRead(''), /Choose a notification/);
});

test('printable QR card includes the QR image but omits resident personal information', async () => {
  const source = fs.readFileSync(path.join(__dirname, '../utils/qrCardHtml.js'), 'utf8');
  const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const { buildQrCardHtml } = await import(moduleUrl);
  const html = buildQrCardHtml('data:image/png;base64,SGVsbG8=');
  assert.match(html, /QRAlalay/);
  assert.match(html, /data:image\/png;base64,SGVsbG8=/);
  assert.doesNotMatch(html, /resident|address|guardian|birth date/i);
  assert.throws(() => buildQrCardHtml('https://example.test/qr.png'), /valid QR image/);
});

test('private Realtime profile subscription forwards data-free invalidations and removes its channel', async () => {
  const mock = fixture();
  let broadcastHandler;
  let removedChannel;
  const channel = {
    on(type, filter, handler) {
      assert.equal(type, 'broadcast');
      assert.deepEqual(filter, { event: 'case_event' });
      broadcastHandler = handler;
      return this;
    },
    subscribe() { return this; },
  };
  mock.supabase.channel = (topic, options) => {
    assert.equal(topic, 'qralalay:profile:profile-123');
    assert.deepEqual(options, { config: { private: true } });
    return channel;
  };
  mock.supabase.removeChannel = async (value) => { removedChannel = value; };
  const { supabaseApi } = await loadSupabaseApi(mock);
  let received;
  const unsubscribe = supabaseApi.subscribeToUpdates('profile-123', (payload) => { received = payload; });
  const payload = { eventId: 'event-1', eventType: 'case.updated', caseId: 'case-1' };
  broadcastHandler({ payload });
  assert.deepEqual(received, payload);
  unsubscribe();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(removedChannel, channel);
});

function caseFixture({ assignmentStatus = null, responderId = null } = {}) {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.storage = { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) };
  mock.supabase.rpc = async (name, args) => {
    if (name === 'get_assistance_case') { mock.calls.push({ rpc: name, args }); return { data: [{ case_id: 'case-1', status: 'in_progress', version: 4 }], error: null }; }
    if (name === 'list_assistance_cases') return { data: [{ case_id: 'case-1', status: 'in_progress', version: 4,
      assigned_responder_id: responderId, assignment_id: responderId ? 'asg-1' : null, assignment_status: assignmentStatus }], error: null };
    if (name === 'list_accessible_case_responder_photos') return { data: [], error: null };
    return rpc(name, args);
  };
  return mock;
}

test('assigning a case without an active assignment uses assign_responder', async () => {
  const mock = caseFixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.assignResponder('case-1', 'resp-2');
  const call = mock.calls.find((item) => item.rpc === 'assign_responder');
  assert.deepEqual(call.args, { p_case_id: 'case-1', p_responder_id: 'resp-2', p_expected_version: 4 });
});

test('replacing a pending or accepted responder uses reassign_responder with a reason', async () => {
  for (const status of ['pending_acceptance', 'accepted']) {
    const mock = caseFixture({ assignmentStatus: status, responderId: 'resp-1' });
    const { supabaseApi } = await loadSupabaseApi(mock);
    await assert.rejects(() => supabaseApi.assignResponder('case-1', 'resp-2'), /reason is required/);
    await assert.rejects(() => supabaseApi.assignResponder('case-1', 'resp-1', 'same person'), /already assigned/);
    await supabaseApi.assignResponder('case-1', 'resp-2', '  Cannot reach the area  ');
    assert.equal(mock.calls.some((item) => item.rpc === 'assign_responder'), false);
    const call = mock.calls.find((item) => item.rpc === 'reassign_responder');
    assert.deepEqual(call.args, { p_case_id: 'case-1', p_responder_id: 'resp-2', p_reason: 'Cannot reach the area', p_expected_version: 4 });
  }
});

test('responder acceptance uses the assignment ID from the authorized case-list row', async () => {
  const mock = caseFixture({ assignmentStatus: 'pending_acceptance', responderId: 'resp-1' });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.respondToAssignment('case-1', 'accepted');
  assert.ok(mock.calls.some((item) => item.rpc === 'respond_to_assignment'
    && item.args.p_assignment_id === 'asg-1' && item.args.p_decision === 'accepted'));
});

test('responder decline uses the same assignment ID and preserves its required reason', async () => {
  const mock = caseFixture({ assignmentStatus: 'pending_acceptance', responderId: 'resp-1' });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.respondToAssignment('case-1', 'declined', 'Cannot reach the location');
  assert.ok(mock.calls.some((item) => item.rpc === 'respond_to_assignment'
    && item.args.p_assignment_id === 'asg-1'
    && item.args.p_decision === 'declined'
    && item.args.p_reason === 'Cannot reach the location'));
});

test('guardian linking records approval in one audited backend action', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => { mock.calls.push({ rpc: name, args }); return { data: 'link-1', error: null }; };
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.linkGuardianToResident({ residentId: 'resident-1', guardianId: 'guardian-1', relationship: 'Parent' }), { linkId: 'link-1', status: 'verified' });
  assert.deepEqual(mock.calls[0], { rpc: 'approve_guardian_relationship', args: {
    p_resident_id: 'resident-1', p_guardian_profile_id: 'guardian-1', p_relationship: 'Parent', p_context: 'linking',
  } });
  assert.equal(mock.calls.some((call) => call.rpc === 'create_guardian_link' || call.rpc === 'review_guardian_link'), false);
});

test('historical pending guardian relationships are approved in place for review', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => { mock.calls.push({ rpc: name, args }); return { data: 'existing-link', error: null }; };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.approveGuardianRelationship({ residentId: 'resident-1', guardianId: 'guardian-1', relationship: 'Parent', context: 'pending_review' });
  assert.equal(mock.calls[0].rpc, 'approve_guardian_relationship');
  assert.equal(mock.calls[0].args.p_context, 'pending_review');
});

test('unlinking retains the backend reason audit action', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.unlinkGuardianRelationship('link-1', 'Resident has a new authorized guardian');
  assert.deepEqual(mock.calls.find((call) => call.rpc === 'review_guardian_link').args, {
    p_link_id: 'link-1', p_decision: 'revoked', p_reason: 'Resident has a new authorized guardian',
  });
});

test('pending account resend targets the existing profile through the authorized Edge Function', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  mock.supabase.functions.invoke = async (name, options) => { mock.calls.push({ name, options }); return { data: { data: { resent: true } }, error: null }; };
  assert.deepEqual(await supabaseApi.resendAccountInvitation('account-1'), { authAccepted: true, deliveryConfirmed: false });
  assert.deepEqual(await supabaseApi.resendGuardianInvitation('guardian-1'), { authAccepted: true, deliveryConfirmed: false });
  assert.deepEqual(mock.calls[0], { name: 'resend-guardian-invitation', options: { body: { profileId: 'account-1' } } });
  assert.deepEqual(mock.calls[1], { name: 'resend-guardian-invitation', options: { body: { profileId: 'guardian-1' } } });
});

test('guardian relationship idempotency and link races are delegated to the backend approval transaction', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: 'link-race', error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.linkGuardianToResident({ residentId: 'resident-1', guardianId: 'guardian-1', relationship: 'Parent' });
  assert.equal(result.linkId, 'link-race');
  assert.equal(result.status, 'verified');
  assert.equal(mock.calls.filter((call) => call.rpc === 'approve_guardian_relationship').length, 1);
  assert.equal(mock.calls.some((call) => call.rpc === 'create_guardian_link'), false);
});

test('profile photo uses Expo cryptographic UUIDs and the private upload/path RPC flow', async () => {
  const mock = fixture();
  const uploads = [];
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'get_my_profile_with_photos') return { data: [{ profile_id: 'profile-123', role: 'guardian', full_name: 'Guardian Example', photo_path: null }], error: null };
    if (name === 'set_profile_photo_path') return { data: null, error: null };
    return { data: true, error: null };
  };
  mock.supabase.storage = { from(bucket) { return {
    async upload(path, bytes, options) { uploads.push({ bucket, path, bytes, options }); return { error: null }; },
    async createSignedUrl(path) { return { data: { signedUrl: `https://private.test/${path}?signed` }, error: null }; },
    async remove() { return { error: null }; },
  }; } };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const base64Jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]).toString('base64');
  const result = await supabaseApi.setMyPhoto(base64Jpeg);
  assert.match(uploads[0].path, /^profiles\/profile-123\/12345678-1234-4234-8234-123456789abc\.jpg$/);
  assert.equal(uploads[0].bucket, 'profile-photos');
  assert.equal(uploads[0].options.contentType, 'image/jpeg');
  assert.deepEqual(mock.calls.find((call) => call.rpc === 'set_profile_photo_path').args, {
    p_profile_id: 'profile-123', p_path: uploads[0].path,
  });
  assert.equal(result.photo_url, `https://private.test/${uploads[0].path}?signed`);
});

test('a declined assignment can be assigned again without a reason', async () => {
  // Declined assignments are not returned as active by list_assistance_cases.
  const mock = caseFixture({ assignmentStatus: null, responderId: null });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.assignResponder('case-1', 'resp-2');
  assert.ok(mock.calls.some((item) => item.rpc === 'assign_responder'));
});

test('new guardian registration records approved relationship and sends an invitation request', async () => {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => {
    if (name === 'create_resident_with_birth_date') { mock.calls.push({ rpc: name, args }); return { data: 'res-1', error: null }; }
    return rpc(name, args);
  };
  mock.residentId = 'res-1';
  withPhotoStorage(mock);
  const { supabaseApi } = await loadSupabaseApi(mock);
  const resident = await supabaseApi.enrollResident({
    photo: JPEG, fullName: 'Fictional Resident', residentType: 'Senior Citizen', relationshipApproved: true,
    photoConsent: PHOTO_CONSENT,
    newGuardian: { fullName: 'Fictional Guardian', email: 'guardian@example.test', relation: 'Child' },
  });
  const invite = mock.calls.find((item) => item.name === 'invite-account');
  assert.deepEqual(invite.options.body, {
    email: 'guardian@example.test', fullName: 'Fictional Guardian', phone: null, role: 'guardian',
    wardIds: ['res-1'], relationship: 'Child', relationshipApproved: true,
  });
  assert.equal(resident.guardianRelationshipStatus, 'verified');
  assert.equal(resident.guardianInvitationStatus, 'auth_accepted');
  assert.equal(mock.calls.some((item) => item.rpc === 'create_guardian_link' || item.rpc === 'review_guardian_link'), false);
});

test('existing guardian registration uses the approval RPC at registration time', async () => {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => {
    if (name === 'create_resident_with_birth_date') return { data: 'res-2', error: null };
    if (name === 'approve_guardian_relationship') { mock.calls.push({ rpc: name, args }); return { data: 'link-2', error: null }; }
    return rpc(name, args);
  };
  mock.residentId = 'res-2';
  withPhotoStorage(mock);
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.enrollResident({ photo: JPEG, photoConsent: PHOTO_CONSENT, fullName: 'Fictional Resident', guardianId: 'guardian-9', guardianName: 'Fictional Guardian', relationship: 'Spouse', relationshipApproved: true });
  assert.deepEqual(mock.calls.find((item) => item.rpc === 'approve_guardian_relationship').args, {
    p_resident_id: 'res-2', p_guardian_profile_id: 'guardian-9', p_relationship: 'Spouse', p_context: 'registration',
  });
});

test('registration does not create a guardian link without official approval', async () => {
  const mock = fixture();
  mock.residentId = true;
  withPhotoStorage(mock);
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(
    () => supabaseApi.enrollResident({ photo: JPEG, photoConsent: PHOTO_CONSENT, fullName: 'Fictional Resident', guardianId: 'guardian-1', relationship: 'Parent', relationshipApproved: false }),
    (error) => error.residentId === true && error.photoUrl === 'https://storage.example.test/signed' && /Confirm the guardian relationship/.test(error.message),
  );
  assert.equal(mock.calls.some((item) => item.rpc === 'create_guardian_link'), false);
});

test('guardian screens use one explicit approval action and show honest account states', () => {
  const enrollmentScreen = readEnglish('screens/official/EnrollNewResidentScreen.js');
  const residentProfile = readEnglish('screens/official/ProfileScreen.js');
  const guardianAccount = readEnglish('screens/official/UserDetailsScreen.js');
  const approvalLabel = "I confirm that this person is authorized to act as the care recipient's guardian.";
  assert.ok(enrollmentScreen.includes(approvalLabel));
  assert.ok(residentProfile.includes(approvalLabel));
  assert.ok(residentProfile.includes('Review & confirm'));
  assert.ok(residentProfile.includes('Guardian linked'));
  assert.ok(residentProfile.includes('Awaiting email confirmation'));
  assert.ok(residentProfile.includes('Awaiting account activation'));
  assert.ok(guardianAccount.includes('Resend invitation'));
  assert.ok(guardianAccount.includes("['Guardian', 'Barangay Responder', 'Barangay Official'].includes(user.role)"));
  assert.ok(guardianAccount.includes('activationVerificationSatisfied'));
  assert.ok(guardianAccount.includes('Awaiting phone confirmation'));
  assert.ok(guardianAccount.includes('Phone confirmed'));
  assert.ok(guardianAccount.includes("user.role !== 'Guardian' || (user.wardIds || []).length > 0"));
  for (const screen of [enrollmentScreen, residentProfile]) {
    assert.equal(screen.includes('Verify Relationship'), false);
    assert.equal(screen.includes('confirmVerify'), false);
    assert.equal(screen.includes('verifyTarget'), false);
  }
});

function exportFixture(status, body) {
  const mock = fixture();
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (status === 200) return { data: { data: body }, error: null };
    return { data: null, error: { message: 'Edge Function returned a non-2xx status code', context: { status, json: async () => body } } };
  };
  return mock;
}

test('QR re-export returns the existing card and never issues a replacement', async () => {
  const mock = exportFixture(200, { cardId: 'card-1', publicUrl: 'https://www.qralalay.app/scan/abc' });
  const { supabaseApi } = await loadSupabaseApi(mock);
  const card = await supabaseApi.exportExistingQr({ cardId: 'card-1' });
  assert.deepEqual(card, { id: 'card-1', publicUrl: 'https://www.qralalay.app/scan/abc', publicScanUrl: 'https://www.qralalay.app/scan/abc' });
  assert.deepEqual(mock.calls.map((call) => [call.name, call.options.body]), [['export-qr-card', { cardId: 'card-1' }]]);
});

test('QR re-export failures are reported separately and never replace the card', async () => {
  const cases = [
    [409, { error: { code: 'QR_EXPORT_UNAVAILABLE', message: 'This QR card predates secure re-export.' } }, 'QR_EXPORT_UNAVAILABLE'],
    [404, { error: { code: 'QR_CARD_NOT_FOUND', message: 'The active QR card was not found.' } }, 'QR_CARD_NOT_FOUND'],
    [404, { code: 'NOT_FOUND', message: 'Requested function was not found' }, 'BACKEND_UPDATE_PENDING'],
  ];
  for (const [status, body, code] of cases) {
    const mock = exportFixture(status, body);
    const { supabaseApi } = await loadSupabaseApi(mock);
    await assert.rejects(() => supabaseApi.exportExistingQr({ cardId: 'card-1' }), (error) => error.code === code);
    assert.deepEqual(mock.calls.map((call) => call.name), ['export-qr-card']);
  }
});

test('a new guardian without an email is refused but the resident is kept', async () => {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => (name === 'create_resident_with_birth_date' ? { data: 'res-9', error: null } : rpc(name, args));
  mock.residentId = 'res-9';
  withPhotoStorage(mock);
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(
    () => supabaseApi.enrollResident({ photo: JPEG, photoConsent: PHOTO_CONSENT, fullName: 'Fictional Resident', newGuardian: { fullName: 'No Email', phone: '+639170000000' } }),
    (error) => error.residentId === 'res-9' && /email address/.test(error.message),
  );
  assert.equal(mock.calls.some((item) => item.name === 'invite-account'), false);
});

test('resident history translates backend statuses for the alert stages', async () => {
  const mock = fixture();
  mock.supabase.rpc = async () => ({ data: [
    { case_id: 'c1', status: 'new' }, { case_id: 'c2', status: 'in_progress' }, { case_id: 'c3', status: 'closed' },
  ], error: null });
  const { supabaseApi } = await loadSupabaseApi(mock);
  const history = await supabaseApi.listResidentHistory('res-1');
  assert.deepEqual(history.map((row) => [row.id, row.status]), [['c1', 'active'], ['c2', 'assigned'], ['c3', 'closed']]);
});

test('an invalid or revoked QR card shows the server message, not a generic HTTP error', async () => {
  const mock = fixture();
  mock.supabase.functions.invoke = async () => ({ data: null, error: {
    message: 'Edge Function returned a non-2xx status code',
    context: { status: 404, json: async () => ({ error: { code: 'QR_NOT_ACTIVE', message: 'This QR code is not available.' } }) },
  } });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.getPublicQrView('revoked-token'), (error) => error.code === 'QR_NOT_ACTIVE' && error.message === 'This QR code is not available.');
});

test('an unregistered sign-in email is answered like a registered one', async () => {
  const mock = fixture();
  mock.supabase.auth.signInWithOtp = async () => ({ error: { message: 'Signups not allowed for otp', status: 422 } });
  const { supabaseApi } = await loadSupabaseApi(mock);
  assert.deepEqual(await supabaseApi.sendOtp({ channel: 'email', identifier: 'unknown@example.test' }), { sent: true });
  mock.supabase.auth.signInWithOtp = async () => ({ error: { message: 'Email rate limit exceeded', status: 429 } });
  await assert.rejects(() => supabaseApi.sendOtp({ channel: 'email', identifier: 'someone@example.test' }), /rate limit/);
});

test('a bystander request sends the landmark and one-time location, and status uses the request token', async () => {
  const mock = fixture();
  let statusCalls = 0;
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (name === 'public-assistance-status' && statusCalls++ === 0) return { data: null, error: {
      message: 'Edge Function returned a non-2xx status code',
      context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } }) },
    } };
    if (name === 'submit-assistance-request') return { data: { data: {
      status: 'new', joinedExisting: false, requestToken: options.body.requestToken,
      cancellableUntil: '2026-11-26T02:00:00Z', locationToken: options.body.locationToken,
      initialLocationSubmitted: true, initialLocationRetained: true,
    } }, error: null };
    return { data: { data: {
      status: 'in_progress', cancelled: false,
      initialLocationSubmitted: true, initialLocationRetained: false,
    } }, error: null };
  };
  globalThis.crypto ??= require('node:crypto').webcrypto;
  const { supabaseApi } = await loadSupabaseApi(mock);
  const result = await supabaseApi.recordQrScan('card-token', { latitude: 14.5, longitude: 121.0, accuracyMeters: 12, bystanderNotes: 'Sitting near the gate', locationDescription: 'Barangay hall gate' });
  assert.equal(result.initialLocationSubmitted, true);
  assert.equal(result.initialLocationRetained, true);
  const body = mock.calls.find((call) => call.name === 'submit-assistance-request').options.body;
  assert.equal(body.locationDescription, 'Barangay hall gate');
  assert.equal(body.publicNote, 'Sitting near the gate');
  assert.equal(body.accuracyMeters, 12);
  const status = await supabaseApi.getPublicAssistanceStatus(result.cancelToken);
  const statusCall = mock.calls.filter((call) => call.name === 'public-assistance-status')[1];
  assert.equal(statusCall.options.body.requestToken, result.cancelToken);
  assert.equal(status.status, 'in_progress');
  assert.equal(status.initialLocationSubmitted, true);
  assert.equal(status.initialLocationRetained, false);
});

test('a retry recovers an active request by capability before submitting again', async () => {
  const mock = fixture();
  let statusCalls = 0;
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (name === 'public-assistance-status') {
      statusCalls += 1;
      if (statusCalls === 1) return { data: null, error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } }) },
      } };
      return { data: { data: { status: 'new', cancellableUntil: '2030-01-01T00:00:00Z', cancelled: false } }, error: null };
    }
    if (name === 'submit-assistance-request') return { data: { data: {
      status: 'new', joinedExisting: false, requestToken: options.body.requestToken,
      cancellableUntil: '2030-01-01T00:00:00Z', locationToken: options.body.locationToken,
    } }, error: null };
    throw new Error(`Unexpected function ${name}`);
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const first = await supabaseApi.recordQrScan('same-qr-token');
  const retry = await supabaseApi.recordQrScan('same-qr-token', { bystanderNotes: 'must not become a second request' });
  assert.equal(retry.recovered, true);
  assert.equal(retry.cancelToken, first.cancelToken);
  assert.equal(mock.calls.filter((call) => call.name === 'submit-assistance-request').length, 1);
  assert.equal(mock.calls.filter((call) => call.name === 'public-assistance-status').length, 2);
});

test('request cancellation after app reload clears the persisted QR capability mapping', async () => {
  globalThis.crypto ??= require('node:crypto').webcrypto;
  const store = new Map();
  let byteSeed = 3;
  const makeMock = () => {
    const mock = fixture();
    mock.Crypto.getRandomBytesAsync = async (length) => Uint8Array.from({ length }, (_, index) => (index + byteSeed++) % 256);
    mock.sessionStorage = {
      async getItem(key) { return store.get(key) ?? null; },
      async setItem(key, value) { store.set(key, value); },
      async removeItem(key) { store.delete(key); },
    };
    mock.supabase.functions.invoke = async (name, options) => {
      mock.calls.push({ name, options });
      if (name === 'public-assistance-status') return { data: null, error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } }) },
      } };
      if (name === 'submit-assistance-request') return { data: { data: { requestToken: options.body.requestToken, locationToken: options.body.locationToken } }, error: null };
      if (name === 'cancel-assistance-request') return { data: { data: { cancelled: true } }, error: null };
      return { data: { data: { ok: true } }, error: null };
    };
    return mock;
  };
  const first = await loadSupabaseApi(makeMock());
  const request = await first.supabaseApi.recordQrScan('qr-token-for-recovery');
  assert.ok(store.has(`qralalay.public-request-owner.${request.cancelToken}`));
  const afterReload = await loadSupabaseApi(makeMock());
  await afterReload.supabaseApi.cancelQrScan(request.cancelToken);
  assert.equal(store.has('qralalay.public-request.qr-token-for-recovery'), false);
  assert.equal(store.has(`qralalay.public-request-owner.${request.cancelToken}`), false);
});

test('request cancellation preserves its capability when separate history consent must still be withdrawn', async () => {
  globalThis.crypto ??= require('node:crypto').webcrypto;
  const store = new Map();
  const mock = fixture();
  mock.sessionStorage = {
    async getItem(key) { return store.get(key) ?? null; },
    async setItem(key, value) { store.set(key, value); },
    async removeItem(key) { store.delete(key); },
  };
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (name === 'cancel-assistance-request') return { data: { data: { cancelled: true } }, error: null };
    return { data: { data: { ok: true } }, error: null };
  };
  store.set('qralalay.public-request.qr-with-history', JSON.stringify({
    idempotencyKey: 'synthetic-session', requestToken: 'synthetic-request', locationToken: 'synthetic-location',
    historyPolicyVersion: 'synthetic-policy-v1', historyRetentionDays: 7,
  }));
  store.set('qralalay.public-request-owner.synthetic-request', 'qr-with-history');
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.cancelQrScan('synthetic-request', { historyPolicyVersion: 'synthetic-policy-v1' });
  assert.equal(store.has('qralalay.public-request.qr-with-history'), true);
  assert.equal(store.has('qralalay.public-request-owner.synthetic-request'), true);
});

test('history withdrawal clears only the local history marker after the server confirms erasure', async () => {
  const store = new Map([
    ['qralalay.public-request.qr-with-history', JSON.stringify({
      idempotencyKey: 'synthetic-session', requestToken: 'synthetic-request', locationToken: 'synthetic-location',
      historyPolicyVersion: 'synthetic-policy-v1', historyRetentionDays: 7,
    })],
    ['qralalay.public-request-owner.synthetic-request', 'qr-with-history'],
  ]);
  const mock = fixture();
  mock.sessionStorage = {
    async getItem(key) { return store.get(key) ?? null; },
    async setItem(key, value) { store.set(key, value); },
    async removeItem(key) { store.delete(key); },
  };
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    return { data: { data: { withdrawn: true } }, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.withdrawLocationHistoryConsent('synthetic-location', 'synthetic-request');
  const saved = JSON.parse(store.get('qralalay.public-request.qr-with-history'));
  assert.equal(saved.historyPolicyVersion, null);
  assert.equal(saved.locationToken, 'synthetic-location');
});

test('resident edits never fall back to the full-row overwrite', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'update_resident_fields') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
    return { data: [], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.updateResident('res-1', { fullName: 'Fictional Resident', homeAddress: 'Purok 1' }),
    (error) => error.code === 'BACKEND_UPDATE_PENDING');
  assert.deepEqual(mock.calls.map((call) => call.rpc), ['update_resident_fields']);
});

test('resident edits send only the edited fields', async () => {
  const mock = fixture();
  mock.supabase.storage = { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) };
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'update_resident_fields') return { data: [{ resident_id: 'res-1' }], error: null };
    return { data: [{ resident_id: 'res-1', full_name: 'Fictional Resident' }], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.updateResident('res-1', { fullName: ' Fictional Resident ', dateOfBirth: '1950-01-31' });
  const call = mock.calls.find((item) => item.rpc === 'update_resident_fields');
  assert.deepEqual(call.args, { p_resident_id: 'res-1', p_changes: { full_name: 'Fictional Resident', date_of_birth: '1950-01-31' } });
  assert.equal(mock.calls.some((item) => /update_resident_with_birth_date|^update_resident$/.test(item.rpc)), false);
});

test('barangay officials can record safety observations in Supabase mode', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'get_my_profile_with_photos') {
      return { data: [{ profile_id: 'official-1', role: 'official', full_name: 'Official Example', is_active: true }], error: null };
    }
    return { data: 'obs-1', error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.submitIncidentConfirmation('case-1', { decision: 'safe', basis: 'in_person' });
  const call = mock.calls.find((item) => item.rpc === 'record_safety_observation');
  assert.deepEqual(call?.args, { p_case_id: 'case-1', p_observation: 'safe', p_basis: 'in_person', p_note: null });
});

test('closeIncident and reopenIncident fail cleanly when the case is not found', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    if (name === 'get_assistance_case' || name === 'list_assistance_cases') return { data: [], error: null };
    return { data: true, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(() => supabaseApi.closeIncident('missing-case', 'Verified safe'), /Case not found/);
  await assert.rejects(() => supabaseApi.reopenIncident('missing-case', 'Follow-up needed'), /Case not found/);
});

test('mobile location-sharing lifecycle starts, updates, checks, stops, and rotates token on renewal', async () => {
  const store = new Map();
  const mock = fixture();
  let byteSeed = 1;
  mock.Crypto.getRandomBytesAsync = async (length) => Uint8Array.from({ length }, (_, index) => (index + byteSeed++) % 256);
  mock.sessionStorage = {
    async getItem(key) { return store.get(key) ?? null; },
    async setItem(key, value) { store.set(key, value); },
    async removeItem(key) { store.delete(key); },
  };
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (name === 'public-assistance-status') return { data: null, error: {
      message: 'Edge Function returned a non-2xx status code',
      context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND', message: 'Request not found.' } }) },
    } };
    if (name === 'submit-assistance-request') {
      return { data: { data: { status: 'new', joinedExisting: false, requestToken: options.body.requestToken, cancellableUntil: null, locationToken: options.body.locationToken } }, error: null };
    }
    return { data: { data: { ok: true, sharing: options.body.action !== 'stop' } }, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const created = await supabaseApi.recordQrScan('qr-token-1', { locationDescription: 'Near plaza' });
  await supabaseApi.startLocationShare(created.locationShareToken, { retainLastKnown: true });
  await supabaseApi.updateLocationShare(created.locationShareToken, {
    updateId: 'fix-1', latitude: 14.62, longitude: 120.97, accuracy: -5, capturedAt: '2026-12-05T01:00:00.000Z',
  });
  await supabaseApi.checkLocationShare(created.locationShareToken);
  await supabaseApi.stopLocationShare(created.locationShareToken);
  const renewed = await supabaseApi.renewLocationShare('qr-token-1', created.cancelToken);
  await supabaseApi.withdrawLocationRetention(renewed.locationToken);

  assert.equal(renewed.sharing, true);
  assert.ok(renewed.locationToken && renewed.locationToken !== created.locationShareToken);
  const updateCall = mock.calls.find((c) => c.name === 'location-share' && c.options.body.action === 'update');
  assert.deepEqual(updateCall.options.body, {
    action: 'update', locationToken: created.locationShareToken, updateId: 'fix-1', latitude: 14.62, longitude: 120.97,
    accuracyMeters: null, deviceCapturedAt: '2026-12-05T01:00:00.000Z',
  });
  const startCall = mock.calls.find((c) => c.name === 'location-share' && c.options.body.action === 'start');
  assert.equal(startCall.options.body.retainLastKnown, true);
  assert.equal(startCall.options.body.explicitConsent, true);
  const renewCall = mock.calls.find((c) => c.name === 'location-share' && c.options.body.action === 'renew');
  assert.equal(renewCall.options.body.explicitConsent, true);
  // Submitting the request never starts sharing on its own.
  assert.equal(mock.calls.filter((c) => c.name === 'location-share' && c.options.body.action === 'start').length, 1);
  const withdrawCall = mock.calls.find((c) => c.name === 'location-share' && c.options.body.action === 'withdraw');
  assert.deepEqual(withdrawCall.options.body, { action: 'withdraw', locationToken: renewed.locationToken });
  const stored = JSON.parse(store.get('qralalay.public-request.qr-token-1'));
  assert.equal(stored.locationToken, renewed.locationToken);
});

test('mobile history retention reads the policy and binds explicit consent to its version', async () => {
  const mock = fixture();
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    return options.body.action === 'policy'
      ? { data: { data: { policy: { enabled: true, policyVersion: 'fictional-v1', retentionDays: 30 } } }, error: null }
      : { data: { data: { ok: true, consented: true } }, error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  const policy = await supabaseApi.getLocationRetentionPolicy();
  assert.deepEqual(policy, { enabled: true, policyVersion: 'fictional-v1', retentionDays: 30 });
  assert.deepEqual(await supabaseApi.consentLocationHistory('location-proof', policy.policyVersion), {
    ok: true, consented: true,
  });
  assert.deepEqual(mock.calls.map(({ name, options }) => [name, options.body]), [
    ['location-share', { action: 'policy' }],
    ['location-share', { action: 'history_consent', locationToken: 'location-proof', policyVersion: 'fictional-v1' }],
  ]);
});

test('backend photo-required refusals reach the official as the resident photo message', async () => {
  const mock = fixture();
  mock.supabase.rpc = async () => ({ data: null, error: { code: '22023', message: 'Resident photo required' } });
  mock.supabase.functions.invoke = async () => ({ data: null, error: {
    message: 'Edge Function returned a non-2xx status code',
    context: { status: 400, json: async () => ({ error: { code: 'RESIDENT_PHOTO_REQUIRED', message: 'The request was rejected.' } }) },
  } });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(supabaseApi.updateResident('resident-1', { homeAddress: 'New address' }),
    { code: 'RESIDENT_PHOTO_REQUIRED', message: 'Please add a care recipient photo to continue.' });
  await assert.rejects(supabaseApi.generateQr({ residentId: 'resident-1' }),
    { code: 'RESIDENT_PHOTO_REQUIRED', message: 'Please add a care recipient photo to continue.' });
});

test('registration stores the photo before linking a guardian', async () => {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => {
    if (name === 'create_resident_with_birth_date') { mock.calls.push({ rpc: name, args }); return { data: 'res-new', error: null }; }
    if (name === 'approve_guardian_relationship') { mock.calls.push({ rpc: name, args }); return { data: 'link-1', error: null }; }
    return rpc(name, args);
  };
  withPhotoStorage(mock);
  const { supabaseApi } = await loadSupabaseApi(mock);
  const resident = await supabaseApi.enrollResident({ photo: JPEG, photoConsent: PHOTO_CONSENT, fullName: 'Fictional Resident', guardianId: 'guardian-1', relationship: 'Parent', relationshipApproved: true });
  const order = mock.calls.map((item) => item.rpc || (item.upload && 'upload')).filter(Boolean)
    .filter((name) => ['create_resident_with_birth_date', 'record_resident_photo_consent', 'upload', 'set_resident_photo_path', 'approve_guardian_relationship'].includes(name));
  assert.deepEqual(order, ['create_resident_with_birth_date', 'record_resident_photo_consent', 'upload', 'set_resident_photo_path', 'approve_guardian_relationship']);
  assert.equal(resident.photo_url, 'https://storage.example.test/signed');
});

test('registration without a photo is refused before anything is saved', async () => {
  const mock = fixture();
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(supabaseApi.enrollResident({ fullName: 'Fictional Resident' }), { code: 'RESIDENT_PHOTO_REQUIRED' });
  assert.equal(mock.calls.length, 0);
});

test('a failed photo upload keeps the saved resident, links no guardian and can be resumed without a duplicate', async () => {
  const mock = fixture();
  const rpc = mock.supabase.rpc;
  mock.supabase.rpc = async (name, args) => {
    if (name === 'create_resident_with_birth_date') { mock.calls.push({ rpc: name, args }); return { data: 'res-new', error: null }; }
    if (name === 'approve_guardian_relationship') { mock.calls.push({ rpc: name, args }); return { data: 'link-1', error: null }; }
    return rpc(name, args);
  };
  withPhotoStorage(mock, { failUpload: true });
  const { supabaseApi } = await loadSupabaseApi(mock);
  const input = { photo: JPEG, photoConsent: PHOTO_CONSENT, fullName: 'Fictional Resident', guardianId: 'guardian-1', relationship: 'Parent', relationshipApproved: true };
  await assert.rejects(supabaseApi.enrollResident(input),
    (error) => error.code === 'RESIDENT_PHOTO_UPLOAD_FAILED' && error.residentId === 'res-new');
  assert.equal(mock.calls.some((item) => item.rpc === 'approve_guardian_relationship'), false);
  assert.equal(mock.calls.some((item) => item.rpc === 'set_resident_photo_path'), false);

  withPhotoStorage(mock);
  await supabaseApi.enrollResident({ ...input, existingResidentId: 'res-new' });
  assert.equal(mock.calls.filter((item) => item.rpc === 'create_resident_with_birth_date').length, 1);
  assert.ok(mock.calls.some((item) => item.rpc === 'approve_guardian_relationship'));
});

test('a photo the database reports as not stored is shown as an upload problem', async () => {
  const mock = fixture();
  mock.supabase.rpc = async (name) => (name === 'set_resident_photo_path'
    ? { data: null, error: { code: '22023', message: 'Resident photo not stored' } }
    : { data: [{ resident_id: 'res-1', photo_path: null }], error: null });
  withPhotoStorage(mock);
  mock.supabase.rpc = async (name) => (name === 'set_resident_photo_path'
    ? { data: null, error: { code: '22023', message: 'Resident photo not stored' } }
    : { data: [{ resident_id: 'res-1', photo_path: null }], error: null });
  const { supabaseApi } = await loadSupabaseApi(mock);
  await assert.rejects(supabaseApi.setResidentPhoto('res-1', JPEG, PHOTO_CONSENT),
    { code: 'RESIDENT_PHOTO_NOT_STORED', message: 'The photo did not finish uploading. Please try again.' });
  assert.ok(mock.calls.some((item) => item.remove), 'the orphaned upload is removed');
});

test('request submission forwards the one-time fix time and the history RPC is called with the case id', async () => {
  const mock = fixture();
  const store = new Map();
  mock.sessionStorage = {
    async getItem(key) { return store.get(key) ?? null; },
    async setItem(key, value) { store.set(key, value); },
    async removeItem(key) { store.delete(key); },
  };
  mock.supabase.functions.invoke = async (name, options) => {
    mock.calls.push({ name, options });
    if (name === 'public-assistance-status') {
      return { data: null, error: { message: 'non-2xx', context: { status: 404, json: async () => ({ error: { code: 'REQUEST_NOT_FOUND' } }) } } };
    }
    return { data: { data: { status: 'new', joinedExisting: false, requestToken: options.body.requestToken, locationToken: options.body.locationToken } }, error: null };
  };
  mock.supabase.rpc = async (name, args) => {
    mock.calls.push({ rpc: name, args });
    return { data: [{ record_type: 'initial', requester_number: 1, latitude: 14.6, longitude: 120.9 }], error: null };
  };
  const { supabaseApi } = await loadSupabaseApi(mock);
  await supabaseApi.recordQrScan('qr-token-2', { latitude: 14.6, longitude: 120.9, accuracyMeters: 12, deviceCapturedAt: '2026-12-05T01:00:00.000Z' });
  const submit = mock.calls.find((c) => c.name === 'submit-assistance-request');
  assert.equal(submit.options.body.deviceCapturedAt, '2026-12-05T01:00:00.000Z');
  assert.equal(mock.calls.some((c) => c.name === 'location-share'), false);
  const history = await supabaseApi.listCaseLocationHistory('case-1');
  assert.deepEqual(mock.calls.find((c) => c.rpc === 'list_case_location_history_with_addresses').args, { p_case_id: 'case-1' });
  assert.equal(history.length, 1);
});
