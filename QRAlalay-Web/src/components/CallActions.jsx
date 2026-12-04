import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';

function telHref(phone) {
  return `tel:${String(phone).replace(/[^+\d]/g, '')}`;
}

// Call Barangay (only a barangay-confirmed number, never a guess) and Call 911.
// Tapping opens the phone's own dialer, which asks before placing the call.
// `compact` puts the two buttons side by side for the request pages.
export default function CallActions({ contacts, contactLoadFailed = false, showBarangay = true, heading = true, compact = false }) {
  const { t } = useI18n();
  // The public view orders confirmed contacts primary-first; show that one.
  const contact = (contacts || []).find((item) => item?.phone);
  const missing = showBarangay && !contact && contacts !== undefined
    ? <p className="helper-text">{contactLoadFailed ? t('barangayContactLoadError') : t('noBarangayContact')}</p>
    : null;

  if (compact) {
    return (
      <section className="call-actions call-actions--compact" aria-label={t('needHelpNow')}>
        <div className="call-actions__row">
          {showBarangay && contact && (
            <a className="button button--secondary call-chip" href={telHref(contact.phone)}
              aria-label={`${t('callBarangay')}: ${contact.label}, ${contact.phone}`}>
              <Icon name="phone" size={20} /> <span>{t('callBarangay')}</span>
            </a>
          )}
          <a className="button button--danger call-chip" href="tel:911" aria-label={`${t('call911')}: ${t('call911Note')}`}>
            <Icon name="phone" size={20} /> <span>{t('call911')}</span>
          </a>
        </div>
        {missing}
        <p className="helper-text call-actions__note">{t('notDispatch')}</p>
      </section>
    );
  }

  return (
    <section className="call-actions" aria-labelledby={heading ? 'call-actions-heading' : undefined}>
      {heading && <h2 id="call-actions-heading" className="section-title">{t('needHelpNow')}</h2>}
      {showBarangay && contact && (
        <a className="button button--secondary call-button" href={telHref(contact.phone)}>
          <Icon name="phone" />
          <span className="call-button__text">
            <span className="call-button__label">{t('callBarangay')}</span>
            <span className="call-button__detail">{contact.label} · {contact.phone}{contact.availability ? ` · ${contact.availability}` : ''}</span>
          </span>
        </a>
      )}
      {missing}
      <a className="button button--danger call-button" href="tel:911">
        <Icon name="phone" />
        <span className="call-button__text">
          <span className="call-button__label">{t('call911')}</span>
          <span className="call-button__detail">{t('call911Note')}</span>
        </span>
      </a>
      <p className="helper-text call-actions__note"><Icon name="info" size={18} /> {t('notDispatch')}</p>
    </section>
  );
}
