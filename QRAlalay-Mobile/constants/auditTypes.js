// Activity Log categories. Each audit action the backend records belongs to
// exactly one category (see categoryForAction in utils/auditLog.js); the
// list order is the order shown in the filter sheet. labelKey is the
// translation key; label is the English fallback. Colours are the brand
// pastel tones from constants/theme.js.
import { brandTones } from './theme';

const NEUTRAL = { soft: '#EEF2F4', accent: '#7A8790', ink: '#53616A' };

export const AUDIT_CATEGORIES = [
  { key: 'accounts', label: 'Accounts', labelKey: 'auditAccounts', icon: 'user-plus', tone: brandTones.blue },
  { key: 'careRecipients', label: 'Recipients', labelKey: 'auditCareRecipients', icon: 'heart', tone: brandTones.green },
  { key: 'guardianLinks', label: 'Guardian links', labelKey: 'auditGuardianLinks', icon: 'link', tone: brandTones.green },
  { key: 'qrCards', label: 'QR cards', labelKey: 'auditQrCards', icon: 'qrcode', tone: brandTones.yellow },
  { key: 'assistance', label: 'Assistance requests', labelKey: 'auditAssistance', icon: 'bell', tone: brandTones.coral },
  { key: 'assignments', label: 'Responder assignments', labelKey: 'auditAssignments', icon: 'user-shield', tone: brandTones.blue },
  { key: 'observations', label: 'Safety observations', labelKey: 'auditObservations', icon: 'clipboard-check', tone: brandTones.yellow },
  { key: 'escalations', label: 'Escalations', labelKey: 'auditEscalations', icon: 'exclamation-triangle', tone: brandTones.coral },
  { key: 'closure', label: 'Case closure', labelKey: 'auditClosure', icon: 'check-circle', tone: brandTones.green },
  { key: 'reports', label: 'Reports', labelKey: 'auditReports', icon: 'file-alt', tone: brandTones.blue },
  { key: 'locationPrivacy', label: 'Location privacy', labelKey: 'auditLocationPrivacy', icon: 'user-lock', tone: brandTones.yellow },
  { key: 'system', label: 'System', labelKey: 'auditSystem', icon: 'cog', tone: NEUTRAL },
];

export const AUDIT_CATEGORY_BY_KEY = Object.fromEntries(AUDIT_CATEGORIES.map((category) => [category.key, category]));

// Who performed an action. 'public' is a bystander using a QRAlalay card
// (no account); 'system' is a scheduled or automatic routine.
export const AUDIT_ROLES = [
  { key: 'official', labelKey: 'auditRoleOfficials' },
  { key: 'responder', labelKey: 'auditRoleResponders' },
  { key: 'guardian', labelKey: 'auditRoleGuardians' },
  { key: 'public', labelKey: 'auditRolePublic' },
  { key: 'system', labelKey: 'auditRoleSystem' },
];

// Short, human titles for every action the backend records. Unknown actions
// fall back to a readable form of the action name.
export const AUDIT_ACTION_TITLE_KEYS = {
  'profile.invitation_requested': 'actProfileInvited',
  'profile.phone_invitation_requested': 'actProfileInvited',
  'profile.auth_user_linked': 'actProfileSignInLinked',
  'profile.phone_auth_verified': 'actProfilePhoneVerified',
  'profile.activated': 'actProfileActivated',
  'profile.deactivated': 'actProfileDeactivated',
  'profile.automatically_activated': 'actProfileAutoActivated',
  'profile.account_deletion_requested': 'actProfileDeletionRequested',
  'profile.account_deleted': 'actProfileDeleted',
  'profile.details_updated': 'actProfileUpdated',
  'profile.role_changed': 'actProfileRoleChanged',
  'profile.photo_changed': 'actProfilePhotoChanged',
  'guardian_invitation.resend_requested': 'actInviteResendRequested',
  'guardian_invitation.resend_accepted': 'actInviteResent',
  'guardian_invitation.resend_failed': 'actInviteResendFailed',
  'profile_invitation.resend_requested': 'actInviteResendRequested',
  'profile_invitation.resend_accepted': 'actInviteResent',
  'profile_invitation.resend_failed': 'actInviteResendFailed',
  'resident.created': 'actRecipientRegistered',
  'resident.updated': 'actRecipientUpdated',
  'resident.archived': 'actRecipientArchived',
  'resident.photo_changed': 'actRecipientPhotoChanged',
  'resident.photo_consent_recorded': 'actRecipientPhotoConsent',
  'resident.public_disclosure_approved': 'actDisclosureApproved',
  'resident.public_disclosure_revoked': 'actDisclosureRevoked',
  'guardian_link.created': 'actGuardianLinked',
  'guardian_link.invited': 'actGuardianInvited',
  'guardian_link.approved': 'actGuardianApproved',
  'guardian_link.approved_during_registration': 'actGuardianApproved',
  'qr_card.issued': 'actQrIssued',
  'qr_card.revoked': 'actQrRevoked',
  'qr_card.export_requested': 'actQrExported',
  'qr_card.profile_viewed': 'actQrProfileViewed',
  'public_assistance.requested': 'actHelpRequested',
  'public_assistance.requester_withdrew': 'actHelpWithdrawn',
  'assistance_case.acknowledged': 'actRequestAcknowledged',
  'assistance_case.reopened': 'actRequestReopened',
  'responder.assigned': 'actResponderAssigned',
  'responder.reassigned': 'actResponderReassigned',
  'responder.location_unreachable_reported': 'actResponderCouldNotReach',
  'safety_observation.recorded': 'actObservationRecorded',
  'guardian.contact_attempt_recorded': 'actGuardianContactAttempt',
  'guardian.unreachable_marked': 'actGuardianUnreachable',
  'assistance_case.escalated': 'actRequestEscalated',
  'assistance_case.closed': 'actRequestClosed',
  'case_report.submitted': 'actReportSubmitted',
  'case_report.reviewed': 'actReportReviewed',
  'public_location.started': 'actLocationStarted',
  'public_location.initial_received': 'actLocationInitialReceived',
  'public_location.case_closed_stopped': 'actLocationStopped',
  'public_location.history_points_erased_cancelled': 'actLocationErased',
  'public_location.history_points_erased_withdrawal': 'actLocationErased',
  'public_location.history_points_expired': 'actLocationErased',
  'public_location.renewed': 'actLocationRenewed',
  'public_location.stopped': 'actLocationStopped',
  'public_location.request_cancelled_stopped': 'actLocationStopped',
  'public_location.safety_stopped': 'actLocationStopped',
  'public_location.expired': 'actLocationExpired',
  'public_location.scan_coordinates_expired': 'actLocationExpired',
  'public_location.retention_consented': 'actLocationKeepAgreed',
  'public_location.history_consented': 'actLocationKeepAgreed',
  'public_location.consent_decision_recorded': 'actLocationConsentDecisionRecorded',
  'public_location.retention_withdrawn': 'actLocationKeepWithdrawn',
  'public_location.history_consent_withdrawn': 'actLocationHistoryConsentWithdrawn',
  'public_location.history_erased_consent_withdrawn': 'actLocationErased',
  'public_location.history_erased_request_cancelled': 'actLocationErased',
  'public_location.history_expired': 'actLocationErased',
  'public_location.history_archived': 'actLocationArchived',
  'assistance_case.historical_location_viewed': 'actLocationHistoryViewed',
  'assistance_case.location_history_viewed': 'actLocationHistoryViewed',
  'assistance_case.location_preservation_hold_set': 'actLocationHoldSet',
  'assistance_case.location_preservation_hold_cleared': 'actLocationHoldCleared',
  'barangay.configuration_renamed': 'actBarangayRenamed',
  'barangay.configuration_updated': 'actBarangayUpdated',
  'barangay_contact.created': 'actContactAdded',
  'barangay_contact.updated': 'actContactUpdated',
  'barangay_contact.verification_changed': 'actContactVerification',
};

// Kept for screens that still ask for a style by category key.
export const typeStyles = Object.fromEntries(AUDIT_CATEGORIES.map((category) => [category.key, {
  label: category.label, labelKey: category.labelKey, icon: category.icon,
  color: category.tone.ink, background: category.tone.soft,
}]));
