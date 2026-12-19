export const CONTACT_TYPES = Object.freeze(['phone', 'email', 'facebook', 'messenger']);

export function normalizeBarangayContact(contact) {
  const type = contact?.contactType || contact?.contact_type || (contact?.phone ? 'phone' : null);
  const value = contact?.value || contact?.contactValue || contact?.contact_value
    || (type === 'phone' ? contact?.phone : null);
  if (!CONTACT_TYPES.includes(type) || typeof value !== 'string' || !value.trim()) return null;
  const clean = value.trim();
  if (type === 'phone' && !/^\+?[0-9]{3,15}$/.test(clean.replace(/[\s()-]/g, ''))) return null;
  if (type === 'phone' && clean.replace(/[^0-9]/g, '') === '911') return null;
  if (type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(clean)) return null;
  if (type === 'facebook' && !/^https:\/\/(www\.)?(facebook\.com|fb\.com)\/\S+$/i.test(clean)) return null;
  if (type === 'messenger' && !/^https:\/\/(www\.)?(m\.me|messenger\.com)\/\S+$/i.test(clean)) return null;
  return { ...contact, contactType: type, value: clean };
}

export function buildBarangayContactUrl(type, value, action) {
  const contact = normalizeBarangayContact({ contactType: type, value });
  if (!contact) return null;
  if (action === 'copy') return contact.value;
  if (type === 'phone' && action === 'call') return `tel:${contact.value.replace(/[^+\d]/g, '')}`;
  if (type === 'phone' && action === 'sms') return `sms:${contact.value.replace(/[^+\d]/g, '')}`;
  if (type === 'email' && action === 'email') return `mailto:${contact.value}`;
  if (type === 'facebook' && action === 'open') return contact.value;
  if (type === 'messenger' && action === 'message') return contact.value;
  return null;
}
