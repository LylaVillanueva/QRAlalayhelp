import { categoryForAction } from './auditLog';
import { AUDIT_ACTION_TITLE_KEYS } from '../constants/auditTypes';
export const ROLE_LABELS = { guardian: 'Guardian', barangay_official: 'Barangay Official', barangay_responder: 'Barangay Responder' };

export function mapResident(row) {
  return { ...row, id: row.id, code: row.resident_code || '', name: row.full_name,
    type: row.resident_type || 'Resident', birthDate: row.date_of_birth?.slice(0, 10) || '',
    address: row.home_address || '', guardianId: row.guardian_id, photoUrl: row.photo_url || null,
    guardianName: row.guardian_name || '', guardianContact: row.guardian_phone || '',
    relationship: row.guardian_relationship || '' };
}

// `wardIds` overrides the guardian_id lookup. Signed-in guardians pass every
// resident the server returned, because the server only returns their
// verified wards (guardian_id names only the most recently verified one).
export function mapUser(row, role, residents, barangay, wardIds = null) {
  return { id: row.id, name: row.fullName || row.full_name, phone: row.phoneNumber || row.phone_number || row.phone || '',
    role: ROLE_LABELS[role] || role, position: row.position || '', email: row.email || '', barangay: row.barangay_name || row.barangayName || barangay || 'Not available',
    address: row.home_address || row.homeAddress || '', photoUrl: row.photo_url || row.photoUrl || null,
    status: row.is_active === false ? 'Inactive' : row.is_active === true ? 'Active' : 'Not available',
    wardIds: role === 'guardian' ? (wardIds || row.ward_ids || residents.filter((r) => r.guardianId === row.id).map((r) => r.id)) : [] };
}

export function incidentStatus(row) {
  if (['closed', 'resolved', 'confirmed_safe', 'cancelled'].includes(row.status)) return 'closed';
  if (['escalated', 'confirmed_not_safe'].includes(row.status)) return 'escalated';
  if (row.status === 'assigned' || row.assigned_responder_id || row.guardian_decision === 'safe' || row.responder_decision === 'safe') return 'pending';
  return 'open';
}

// Shortcuts the Home screens link to. They aren't filter chips (they'd
// overlap the stages); the alert list just explains what it's showing.
const ALERT_SHORTCUTS = {
  active: { matches: (alert) => alert.status !== 'closed' },
  unassigned: { matches: (alert) => alert.status !== 'closed' && !alert.responderId },
};

export function matchesAlertFilter(alert, key) {
  if (!key || key === 'all') return true;
  if (ALERT_SHORTCUTS[key]) return ALERT_SHORTCUTS[key].matches(alert);
  return alert.status === key;
}

// Safety observations, not case outcomes. 'Waiting' means no observation yet.
function decisionLabel(value) { return value === 'safe' ? 'Safe' : value === 'not_safe' ? 'Not Safe' : value === 'unable_to_verify' ? 'Unable to verify' : 'Waiting'; }

function readableLocation(address) {
  return typeof address === 'string' && address.trim() ? address.trim() : null;
}

function hasLocationCoordinates(latitude, longitude) {
  const lat = Number(latitude); const lon = Number(longitude);
  return latitude != null && longitude != null && Number.isFinite(lat) && lat >= -90 && lat <= 90
    && Number.isFinite(lon) && lon >= -180 && lon <= 180;
}

function liveLocationNote(row) {
  const updated = row.live_location_updated_at ? new Date(row.live_location_updated_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const where = readableLocation(row.live_address);
  if (row.live_location_sharing) return `Bystander is sharing a live location${where ? ` near ${where}` : ''}${updated ? ` · updated ${updated}` : ''}`;
  return `Bystander stopped sharing${where ? ` · last reported near ${where}` : ' · last location is available in case details'}${updated ? ` · ${updated}` : ''}`;
}

// Dashboard summaries show only a requester-reported address. Coordinates
// are resolved on the authorized case-details screen, never formatted as a
// fake address here. The registered home address is intentionally ignored.
export function incidentLocationSummary(alert, t) {
  if (alert?.location) return t('locReportedAddressSummary', { address: alert.location });
  if (alert?.locationHasCoordinates) return t('locationAddressInDetails');
  return t('locationUnavailable');
}

function escalationReason(row) {
  if (row.escalation_reason) return row.escalation_reason;
  const reasons = [];
  if (row.report_count > 1) reasons.push(`${row.report_count} separate reports for this care recipient`);
  if (row.status === 'confirmed_not_safe') reasons.push('A party reported Not Safe');
  return reasons.join(' · ');
}

export function mapIncident(row, residents = [], users = []) {
  const resident = residents.find((r) => r.id === row.resident_id);
  const responder = users.find((user) => user.id === row.assigned_responder_id);
  // A bystander may keep sharing their live position after the scan; when
  // they have, the map opens that newer position instead of the scan spot.
  const hasLiveLocation = hasLocationCoordinates(row.live_latitude, row.live_longitude);
  return { ...row, status: incidentStatus(row), backendStatus: row.status,
    residentId: row.resident_id, residentName: row.resident_name || resident?.name || 'Care recipient',
    residentType: row.resident_type || resident?.type || 'Resident', residentCode: row.resident_code || resident?.code || '', guardianName: resident?.guardianName || '',
    responderId: row.assigned_responder_id, responderName: row.assigned_responder_name,
    residentPhotoUrl: row.resident_photo_url || resident?.photoUrl || null,
    responderPhotoUrl: row.assigned_responder_photo_url || responder?.photoUrl || null,
    officialReviewRequired: row.guardian_required === false || !!row.guardian_unreachable_at,
    readyForReview: row.assignment_status === 'accepted'
      && (row.guardian_required === false || !!row.guardian_unreachable_at || row.guardian_decision === 'safe')
      && row.responder_decision === 'safe' && row.guardian_decision !== 'not_safe'
      && !!row.report_submitted_at && !!row.final_action_summary?.trim() && row.report_submitted_by === row.assigned_responder_id,
    guardianStatus: row.guardian_unreachable_at ? 'Unreachable' : row.guardian_required === false ? 'Not registered' : decisionLabel(row.guardian_decision),
    responderStatus: decisionLabel(row.responder_decision),
    // True the moment guardian and responder actually disagree (one Safe,
    // one Not Safe) — surfaced distinctly so it reads as "these two
    // conflict" rather than just another Not Safe.
    hasDiscrepancy: !!row.guardian_decision && !!row.responder_decision && row.guardian_decision !== row.responder_decision,
    guardianUnreachableAt: row.guardian_unreachable_at || null,
    guardianUnreachableReason: row.guardian_unreachable_reason || '',
    guardianUnreachableBySystem: !!row.guardian_unreachable_at && !row.guardian_unreachable_by,
    responderUnreachableAt: row.responder_unreachable_at || null,
    responderUnreachableReason: row.responder_unreachable_reason || '',
    cancelledReason: row.cancelled_reason || '',
    scannedAt: row.created_at ? new Date(row.created_at).toLocaleString() : '',
    // Every assistance case starts from a public QR card scan.
    scannedBy: 'Public bystander (QR card)',
    location: readableLocation(row.scan_address),
    locationHasCoordinates: hasLocationCoordinates(row.scan_latitude, row.scan_longitude) || hasLiveLocation,
    liveAddress: hasLiveLocation ? readableLocation(row.live_address) || '' : '',
    reportCount: row.report_count || 1,
    mapLatitude: hasLiveLocation ? row.live_latitude : row.scan_latitude,
    mapLongitude: hasLiveLocation ? row.live_longitude : row.scan_longitude,
    liveLocationNote: hasLiveLocation ? liveLocationNote(row) : '',
    bystanderNote: row.bystander_notes || '',
    escalationReason: escalationReason(row),
    incidentReport: row.final_action_summary || null,
  };
}

// Supabase audit rows: { audit_id, actor_id, actor_name, action, target_type,
// target_id, result, created_at }. Legacy rows used entity_* and metadata.
const CASE_TARGETS = ['assistance_case', 'incident'];
const USER_TARGETS = ['profile', 'user'];

export function mapAuditLog(row, users = [], residents = [], incidents = []) {
  const targetType = row.target_type || row.entity_type || '';
  const targetId = row.target_id || row.entity_id || null;
  const actor = users.find((user) => user.id === row.actor_id);
  const incident = CASE_TARGETS.includes(targetType) ? incidents.find((item) => item.id === targetId) : null;
  const residentId = targetType === 'resident' ? targetId : incident?.resident_id || null;
  const resident = residents.find((item) => item.id === residentId);
  const targetUser = USER_TARGETS.includes(targetType) ? users.find((user) => user.id === targetId) : null;
  const action = row.action || '';
  const category = categoryForAction(action);
  const readable = action.replace(/[._]/g, ' ').trim();
  const result = row.result && row.result !== 'success' ? row.result : '';
  const metadata = Object.entries(row.metadata || {}).map(([key, value]) => `${key}: ${String(value)}`).join(' • ');
  return { ...row, id: row.audit_id || row.id, category, residentId,
    title: readable ? readable.charAt(0).toUpperCase() + readable.slice(1) : 'Activity',
    titleKey: AUDIT_ACTION_TITLE_KEYS[action] || null,
    subject: resident?.name || targetUser?.name || (targetType ? targetType.replace(/_/g, ' ') : 'System'),
    detail: result || metadata,
    actor: row.actor_name || actor?.name || 'System', actorRole: actor?.role || ROLE_LABELS[row.actor_role] || '',
    date: new Date(row.created_at).toLocaleDateString(), time: new Date(row.created_at).toLocaleTimeString(),
  };
}

// Prioritize actionable alerts without mutating shared context data.
export function sortAlertsByPriority(alerts) {
  const priority = { escalated: 0, open: 1, pending: 2, closed: 3 };
  const timestamp = (alert) => Date.parse(alert.created_at || '') || 0;
  return [...alerts].sort((a, b) =>
    (priority[a.status] ?? 2) - (priority[b.status] ?? 2) || timestamp(b) - timestamp(a));
}
