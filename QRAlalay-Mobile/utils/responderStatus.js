export function responderTeamStatus(alert, t, { unassignedKey = 'waitingForOfficial' } = {}) {
  const assigned = Boolean(alert?.responderName || alert?.responderId);
  const reportSubmitted = Boolean(alert?.report_submitted_at && alert?.final_action_summary?.trim());
  let text;
  let tone;
  if (!assigned) {
    text = t(unassignedKey);
    tone = 'neutral';
  } else if (alert.assignment_status === 'pending_acceptance') {
    text = t('assignmentPendingAcceptance');
    tone = 'pending';
  } else if (alert.assignment_status === 'accepted' && alert.responderStatus === 'Not Safe') {
    text = t('responderNotSafeRecorded');
    tone = 'danger';
  } else if (alert.assignment_status === 'accepted' && alert.responderStatus === 'Safe') {
    text = t('responderSafeRecorded');
    tone = 'success';
  } else if (alert.assignment_status === 'accepted' && alert.responderStatus === 'Unable to verify') {
    text = t('observationRecorded', { status: t('unableToVerify') });
    tone = 'pending';
  } else {
    text = t('assignmentAccepted');
    tone = alert.assignment_status === 'accepted' ? 'info' : 'neutral';
  }
  if (reportSubmitted && alert.assignment_status === 'accepted') {
    text = `${text} · ${t('responderReportSubmitted')}`;
  }

  const reason = String(alert?.responderUnreachableReason || '').trim();
  const note = reason
    ? t(alert.responderStatus && alert.responderStatus !== 'Waiting' ? 'responderEarlierLocationNote' : 'couldNotReachLocation', { reason })
    : null;
  return { text, tone, note, reportSubmitted };
}
