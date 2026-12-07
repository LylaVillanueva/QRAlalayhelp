import { useState } from 'react';
import { useI18n } from '../i18n.jsx';
import Icon from './Icon.jsx';

function contactType(contact) {
  return contact?.contactType || contact?.contact_type || (contact?.phone ? 'phone' : null);
}

function contactValue(contact, type) {
  return contact?.value || contact?.contactValue || contact?.contact_value || (type === 'phone' ? contact?.phone : null);
}

function validContact(type, value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  if (type === 'phone') return /^\+?[0-9\s().-]{3,24}$/.test(value) && value.replace(/[^0-9]/g, '') !== '911';
  if (type === 'email') return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);
  if (type === 'facebook') return /^https:\/\/(www\.)?(facebook\.com|fb\.com)\/\S+$/i.test(value);
  if (type === 'messenger') return /^https:\/\/(www\.)?(m\.me|messenger\.com)\/\S+$/i.test(value);
  return false;
}

function actionsFor(type, value) {
  if (type === 'phone') {
    const phone = value.replace(/[^+\d]/g, '');
    return [
      { label: 'call', icon: 'phone', href: `tel:${phone}` },
      { label: 'sendText', icon: 'message', href: `sms:${phone}` },
    ];
  }
  if (type === 'email') return [{ label: 'sendEmail', icon: 'mail', href: `mailto:${value}` }];
  if (type === 'facebook') return [{ label: 'openFacebook', icon: 'facebook', href: value, external: true }];
  if (type === 'messenger') return [{ label: 'sendMessage', icon: 'messenger', href: value, external: true }];
  return [];
}

async function copyText(value) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const field = document.createElement('textarea');
  field.value = value;
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Clipboard unavailable');
}

// Contacts shown here come only from the backend's verified public projection.
// 911 remains a separate, explicitly labelled emergency-service action.
export default function CallActions({ contacts, barangayInfo = null, contactLoadFailed = false, showBarangay = true, heading = true, compact = false }) {
  const { t } = useI18n();
  const [copyStatus, setCopyStatus] = useState('');
  const methods = (contacts || []).map((contact) => {
    const type = contactType(contact);
    const value = contactValue(contact, type);
    return validContact(type, value) ? { ...contact, type, value } : null;
  }).filter(Boolean);
  const area = barangayInfo || methods[0] || {};
  const zoneNumber = area.zoneNumber ?? area.barangayZoneNumber ?? area.zone_number;
  const districtNumber = area.districtNumber ?? area.barangayDistrictNumber ?? area.district_number;
  const locality = area.locality || area.barangayLocality || null;
  const locationSummary = [area.barangayName, zoneNumber != null ? `${t('zone')} ${zoneNumber}` : null,
    districtNumber != null ? `${t('district')} ${districtNumber}` : null, locality].filter(Boolean).join(' · ');
  const missing = showBarangay && !methods.length && contacts !== undefined
    ? <p className="helper-text">{contactLoadFailed ? t('barangayContactLoadError') : t('noBarangayContact')}</p>
    : null;

  const copy = async (value, label) => {
    try {
      await copyText(value);
      setCopyStatus(t('contactCopied', { label }));
    } catch {
      setCopyStatus(t('copyUnavailable'));
    }
  };

  const renderMethods = () => showBarangay && methods.map((contact, index) => (
    <article className="contact-method" key={contact.id || `${contact.type}-${contact.value}-${index}`}>
      <div className="contact-method__heading">
        <Icon name={contact.type === 'phone' ? 'phone' : contact.type === 'email' ? 'mail' : contact.type} size={20} />
        <div className="contact-method__text">
          <h3 className="contact-method__label">{t(`contactType_${contact.type}`)}{contact.label ? ` · ${contact.label}` : ''}</h3>
          <p className="contact-method__value">{contact.value}</p>
          {contact.availability && <p className="contact-method__availability">{contact.availability}</p>}
        </div>
      </div>
      <div className="contact-method__actions">
        {actionsFor(contact.type, contact.value).map((action) => (
          <a className="contact-method__action" key={action.label} href={action.href}
            target={action.external ? '_blank' : undefined} rel={action.external ? 'noopener noreferrer' : undefined}
            aria-label={`${t(action.label)} ${contact.value}`}>
            <Icon name={action.icon} size={17} /> {t(action.label)}
          </a>
        ))}
        <button className="contact-method__action" type="button" onClick={() => void copy(contact.value, t(`contactType_${contact.type}`))}
          aria-label={`${t('copy')} ${contact.value}`}>
          <Icon name="copy" size={17} /> {t('copy')}
        </button>
      </div>
    </article>
  ));

  if (compact) {
    return (
      <section className="call-actions call-actions--compact" aria-label={t('needHelpNow')}>
        {showBarangay && locationSummary && <p className="contact-location">{locationSummary}</p>}
        {renderMethods()}
        <div className="call-actions__row">
          <a className="button button--danger call-chip" href="tel:911" aria-label={`${t('call911')}: ${t('call911Note')}`}>
            <Icon name="phone" size={20} /> <span>{t('call911')}</span>
          </a>
        </div>
        {missing}
        <p className="helper-text call-actions__note">{t('notDispatch')}</p>
        <span className="visually-hidden" role="status" aria-live="polite">{copyStatus}</span>
      </section>
    );
  }

  return (
    <section className="call-actions" aria-labelledby={heading ? 'call-actions-heading' : undefined}>
      {heading && <h2 id="call-actions-heading" className="section-title">{t('contactInformation')}</h2>}
      {showBarangay && locationSummary && <p className="contact-location">{locationSummary}</p>}
      {renderMethods()}
      {missing}
      <a className="button button--danger call-button" href="tel:911">
        <Icon name="phone" />
        <span className="call-button__text">
          <span className="call-button__label">{t('call911')}</span>
          <span className="call-button__detail">{t('call911Note')}</span>
        </span>
      </a>
      <p className="helper-text call-actions__note"><Icon name="info" size={18} /> {t('notDispatch')}</p>
      <span className="visually-hidden" role="status" aria-live="polite">{copyStatus}</span>
    </section>
  );
}
