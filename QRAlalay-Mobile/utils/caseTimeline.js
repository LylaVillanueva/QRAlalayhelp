// A compact activity timeline for one assistance case, built only from events
// that actually happened:
//   - timestamps the case itself carries (created, guardian/responder
//     unreachable, report submitted, closed), and
//   - audit rows for this exact case, which the backend only returns to
//     accounts allowed to see them (officials of the barangay).
// An audit row that records the same action as a case timestamp replaces it,
// so nothing is listed twice. Events without a valid time are left out, and
// nothing here invents a status or changes how a case moves between stages.

const CASE_TARGETS = ['assistance_case', 'incident'];

// Derived events, the audit actions that record the same thing, and their
// English titles (screens pass `t` to show them in the chosen language).
const DERIVED = [
  { id: 'created', key: 'timelineCreated', en: 'Request created', audit: /creat|submit.*request|request.*submit/ },
  { id: 'guardian-unreachable', key: 'timelineGuardianUnreachable', en: 'Guardian marked unreachable', audit: /guardian.*unreachable/ },
  { id: 'responder-unreachable', key: 'timelineResponderUnreachable', en: 'Responder could not reach the location', audit: /responder.*unreachable|location.*unreachable/ },
  { id: 'report', key: 'timelineReport', en: 'Assistance report submitted', audit: /report/ },
  { id: 'closed', key: 'timelineClosed', en: 'Case closed', audit: /clos|resolv/ },
  { id: 'withdrawn', key: 'timelineWithdrawn', en: 'Request withdrawn', audit: /cancel|withdr/ },
];
const ENGLISH = {
  ...Object.fromEntries(DERIVED.map((item) => [item.key, item.en])),
  qrRequester: 'Person who scanned the QR card',
  timelineObservationSafe: 'Safe observation recorded',
  timelineObservationNotSafe: 'Not Safe observation recorded',
  timelineObservationUnable: 'Unable to verify recorded',
  timelineObservationGeneric: 'Safety observation recorded',
};
const english = (key) => ENGLISH[key] || key;

function tone(text) {
  const value = String(text || '').toLowerCase();
  if (/escalat|\bnot[\s_-]?safe\b|unreachable|declin/.test(value)) return 'danger';
  if (/\b(closed|resolved|safe|approved|reviewed|withdrawn|cancel)\b/.test(value)) return 'success';
  return 'info';
}

function observationForAudit(log) {
  const action = String(log.action || '').toLowerCase();
  if (!action.includes('safety_observation')) return null;
  const values = [log.result, log.observation, log.detail, log.metadata?.observation, log.metadata?.result]
    .map((value) => String(value || '').toLowerCase().trim().replace(/^.*:/, '').replace(/[\s-]+/g, '_'));
  if (values.includes('not_safe')) return 'not_safe';
  if (values.includes('safe')) return 'safe';
  if (values.includes('unable_to_verify')) return 'unable_to_verify';
  return null; // Legacy generic "success" rows remain neutral and explicit.
}

function stamp(value) {
  const time = Date.parse(value || '');
  return Number.isNaN(time) ? null : time;
}

export function formatClock(time) {
  return new Date(time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function buildCaseTimeline(alert, auditLogs = [], t = english) {
  if (!alert) return [];
  const caseRows = auditLogs.filter((log) => CASE_TARGETS.includes(log.target_type || log.entity_type)
    && (log.target_id || log.entity_id) === alert.id);
  const fromAudit = caseRows
    .map((log) => {
      const action = String(log.action || log.title || '').toLowerCase();
      const observation = observationForAudit(log);
      const observationKeys = {
        safe: ['timelineObservationSafe', 'Safe observation recorded', 'success'],
        not_safe: ['timelineObservationNotSafe', 'Not Safe observation recorded', 'danger'],
        unable_to_verify: ['timelineObservationUnable', 'Unable to verify recorded', 'pending'],
      };
      const presentation = observationKeys[observation];
      return {
        id: `audit-${log.id}`,
        title: presentation ? t(presentation[0])
          : action.includes('safety_observation') ? t('timelineObservationGeneric') : log.title,
        titleEn: presentation?.[1] || null,
        tone: presentation?.[2] || null,
        subtitle: log.actor && log.actor !== 'System' ? log.actor : '',
        at: stamp(log.created_at),
        action,
      };
    })
    .filter((item) => item.at !== null);

  const withdrawn = alert.outcome === 'cancelled';
  const derivedTimes = {
    created: alert.created_at,
    'guardian-unreachable': alert.guardianUnreachableAt || alert.guardian_unreachable_at,
    'responder-unreachable': alert.responderUnreachableAt || alert.responder_unreachable_at,
    report: alert.report_submitted_at,
    closed: withdrawn ? null : alert.closed_at,
    withdrawn: withdrawn ? alert.closed_at : null,
  };
  const subtitles = {
    created: alert.scannedBy ? t('qrRequester') : '',
    'guardian-unreachable': alert.guardianUnreachableReason || '',
    'responder-unreachable': alert.responderUnreachableReason || '',
    report: alert.responderName || '',
  };
  const derived = DERIVED
    .map((item) => ({ id: item.id, title: t(item.key), titleEn: item.en, subtitle: subtitles[item.id] || '', at: stamp(derivedTimes[item.id]), audit: item.audit }))
    .filter((item) => item.at !== null && !fromAudit.some((row) => item.audit.test(row.action)));

  return [...derived, ...fromAudit]
    .sort((left, right) => left.at - right.at)
    .map(({ audit, action, titleEn, tone: explicitTone, ...item }) => ({ ...item, tone: explicitTone || tone(titleEn || item.title), time: formatClock(item.at) }));
}
