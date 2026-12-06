import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';
import { formatLocationCoordinates } from '../services/locationPresentation.js';

export function formatTime(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function Row({ tone = 'plain', icon, title, detail, badge, live = false }) {
  return (
    <div className={`loc-row loc-row--${tone}`} role={live ? 'status' : undefined} aria-live={live ? 'polite' : undefined}>
      <span className="loc-row__icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="loc-row__text">
        <span className="loc-row__title">{title}</span>
        {detail && <span className="loc-row__detail">{detail}</span>}
      </span>
      {badge && <span className={`loc-badge loc-badge--${tone}`}>{badge}</span>}
    </div>
  );
}

// "Your location" on the confirmation page: the one-time initial point and the
// separate, optional live session. Every live state is shown from
// liveLocation.js; "ON" appears only after the server accepted an update.
export default function LocationPanel({ initial, landmark, live, retainedLastPoint, onStart, onResume, onStop, onRetryStop }) {
  const { t } = useI18n();
  const status = live?.status || 'off';
  const last = live?.lastAcceptedAt ? formatTime(live.lastAcceptedAt) : null;
  const expires = live?.expiresAt ? formatTime(live.expiresAt) : null;
  const endedAt = live?.terminatedAt ? formatTime(live.terminatedAt) : null;
  const lastDetail = last
    ? (live.accuracy != null ? t('lastUpdateAccuracy', { time: last, m: live.accuracy }) : t('lastUpdate', { time: last }))
    : null;
  const reasonKeys = {
    manual_stop: 'liveEndedManual',
    session_expired: 'liveEndedExpired',
    request_cancelled: 'liveEndedCancelled',
    case_closed: 'liveEndedClosed',
    safety_stopped: 'liveEndedSafety',
    retention_withdrawal: 'liveEndedWithdrawal',
  };

  let row;
  let actions = null;
  const button = (label, onClick, kind = 'secondary', icon = null) => (
    <button type="button" className={`button button--${kind} loc-action`} onClick={onClick}>
      {icon && <Icon name={icon} size={20} />} {label}
    </button>
  );

  switch (status) {
    case 'starting':
      row = <Row tone="info" icon="broadcast" title={t('liveStartingTitle')} detail={t('liveStartingBody')} live />;
      actions = <button type="button" className="button button--neutral loc-action" disabled aria-busy="true">{t('liveStartingButton')}</button>;
      break;
    case 'active':
      row = <Row tone="success" icon="broadcast" title={t('liveActiveTitle')}
        detail={[lastDetail, expires && t('liveExpiresAt', { time: expires })].filter(Boolean).join(' · ')} badge={t('badgeOn')} live />;
      actions = button(t('stopLive'), onStop, 'neutral', 'stop');
      break;
    case 'paused':
      row = <Row tone="info" icon="pause" title={t('livePausedTitle')} detail={live?.problem === 'resumeFailed' ? t('liveResumeFailed') : t('livePausedBody')} badge={t('badgePaused')} live />;
      actions = <div className="loc-actions">{button(t('resumeLive'), onResume, 'secondary', 'broadcast')}{button(t('stop'), onStop, 'neutral')}</div>;
      break;
    case 'stale':
      row = <Row tone="warning" icon="alert" title={t('liveStaleTitle')}
        detail={live?.problem === 'out_of_order' || live?.problem === 'device_timestamp_unavailable'
          ? t('liveUpdateOutOfOrder')
          : last ? t('liveStaleBody', { time: last }) : t('liveStaleNoUpdate')} live />;
      actions = button(t('stopLive'), onStop, 'neutral', 'stop');
      break;
    case 'unavailable':
      row = <Row tone="danger" icon="locationOff" title={t('liveUnavailableTitle')} detail={live?.problem === 'denied' ? t('liveUnavailableDenied') : t('liveUnavailableFailed')} live />;
      actions = button(t('tryAgain'), onStart, 'secondary');
      break;
    case 'stopped':
      row = <Row icon="stop" title={t('liveStoppedTitle')} detail={last ? `${t('lastUpdate', { time: last })} · ${t('liveStoppedBody')}` : t('liveStoppedBody')} badge={t('badgeOff')} live />;
      actions = (
        <>
          <details className="loc-details">
            <summary>{t('whatsKept')}</summary>
            <p>{retainedLastPoint ? t('liveStoppedKept') : t('liveStoppedNotKept')}</p>
          </details>
          {button(t('startAgain'), onStart)}
        </>
      );
      break;
    case 'stopFailed':
      row = <Row tone="warning" icon="alert" title={t('liveStopFailedTitle')} detail={t('liveStopFailedBody')} live />;
      actions = button(t('retryStop'), onRetryStop, 'neutral');
      break;
    case 'ended':
      row = <Row icon="clock" title={t('liveEndedTitle')}
        detail={`${t(reasonKeys[live?.terminationReason] || 'liveEndedBody')}${endedAt ? ` · ${t('liveEndedAt', { time: endedAt })}` : ''}`}
        badge={t('badgeEnded')} live />;
      actions = button(t('startNewSession'), onStart);
      break;
    case 'limit':
      row = <Row icon="clock" title={t('liveLimitTitle')} detail={t('liveLimitBody')} badge={t('badgeEnded')} live />;
      actions = button(t('startNewSession'), onStart);
      break;
    default:
      row = <Row icon="broadcast" title={t('liveTitle')} detail={t('liveOffBody')} badge={t('badgeOff')} />;
      actions = button(t('startLive'), onStart, 'secondary', 'broadcast');
  }

  return (
    <section className="card card--tight loc-panel" aria-labelledby="your-location">
      <h2 id="your-location" className="card-eyebrow">{t('yourLocation')}</h2>
      {initial?.pending
        ? <Row tone="info-plain" icon="location" title={t('initialLocationChecking')} />
        : initial?.shared
        ? <Row tone="info-plain" icon="location" title={t('initialSent')}
            detail={[initial.estimatedAddress ? t('estimatedAddressSaved', { address: initial.estimatedAddress }) : null,
              !initial.estimatedAddress && formatLocationCoordinates(initial.latitude, initial.longitude)
                ? t('coordinatesFallback', { coords: formatLocationCoordinates(initial.latitude, initial.longitude) }) : null,
              initial.retained ? t('initialRetained') : t('initialNoLongerRetained'),
              initial.accuracy != null ? t('capturedMeta', { m: initial.accuracy, time: formatTime(initial.capturedAt) })
                : initial.capturedAt ? formatTime(initial.capturedAt) : null].filter(Boolean).join(' · ')} />
        : initial?.shared === false
          ? <Row icon="location" title={t('initialNotShared')} detail={t('initialNotSharedBody')} />
          : null}
      {initial?.shared && initial?.estimatedAddress && <a className="captured__meta" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">
        {t('locAddressAttribution')}
      </a>}
      {landmark?.trim() && <p className="helper-text"><strong>{t('reportedLandmark')}: </strong>{landmark.trim()}</p>}
      {typeof initial?.shared === 'boolean' && <div className="loc-divider" />}
      {row}
      {actions}
    </section>
  );
}
