// One short, translated line saying where a request stands. Uses only the
// stage and observations the app already has; never invents a status.
export function caseNote(alert, t) {
  if (alert.status === 'closed') return alert.outcome === 'cancelled' ? t('noteCancelled') : t('noteClosed');
  if (alert.status === 'escalated') return alert.escalationReason || t('noteEscalated');
  if (alert.officialReviewRequired) return alert.readyForReview ? t('noteAwaitingReview') : t('noteWaitingReport');
  if (!alert.responderId) return t('noteWaitingResponder');
  if (alert.assignment_status === 'pending_acceptance') return t('noteWaitingAcceptance');
  if (alert.guardianStatus === 'Safe' && alert.responderStatus === 'Safe') return alert.readyForReview ? t('noteAwaitingReview') : t('noteBothSafe');
  if (alert.guardianStatus === 'Safe') return t('noteGuardianSafe');
  if (alert.responderStatus === 'Safe') return t('noteResponderSafe');
  if (alert.guardianStatus === 'Not Safe' || alert.responderStatus === 'Not Safe') return t('noteNotSafeReported');
  return t('noteWaitingObservation');
}
