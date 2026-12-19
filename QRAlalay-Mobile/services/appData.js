import { mapIncident, mapResident, mapUser, mapAuditLog } from '../utils/models';
import { sessionStorage } from './sessionStorage';
import { readVerifiedContacts, writeVerifiedContacts } from './barangayContactCache';

export function loadCachedBarangayContacts(account) {
  return readVerifiedContacts(sessionStorage, account?.barangayId || null);
}

export async function loadAppData(client, account) {
  const official = account.role === 'barangay_official';
  // The audit log and account list are official-only on the server; asking
  // for them as a guardian or responder fails the whole load.
  const [residentRows, incidentRows, logs, accounts, profile] = await Promise.all([
    client.listResidents(), client.listActiveIncidents({ includeClosed: true }),
    official ? client.listAuditLogs() : [],
    official ? client.listAccounts() : [], client.getMyProfile(),
  ]);
  const residents = residentRows.map(mapResident);
  const barangayId = account.barangayId || profile?.barangayId || null;
  let barangayContacts = [];
  if (typeof client.listBarangayContacts === 'function') {
    try {
      barangayContacts = await client.listBarangayContacts();
      await writeVerifiedContacts(sessionStorage, barangayId, barangayContacts, undefined, account.barangayName || profile?.barangayName || null);
    } catch {
      barangayContacts = await readVerifiedContacts(sessionStorage, barangayId);
    }
  }
  const users = official
    ? accounts.map((row) => mapUser(row, row.role, residents, account.barangayName))
    : [mapUser(account, account.role, residents, account.barangayName,
      account.role === 'guardian' ? residents.map((resident) => resident.id) : null)];
  return { residents, users, myPhotoUrl: profile?.photoUrl || null, alerts: incidentRows.map((row) => mapIncident(row, residents, users)),
    auditLogs: logs.map((row) => mapAuditLog(row, users, residents, incidentRows)), barangayContacts };
}

export const API_ROLES = { Guardian: 'guardian', 'Barangay Official': 'barangay_official', 'Barangay Responder': 'barangay_responder' };
export function normalizePhone(phone) {
  if (!phone?.trim()) return null;
  const trimmed = phone.trim();
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (trimmed.startsWith('+') && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) return `+${digits}`;
  if (digits.startsWith('63') && digits.length === 12) return `+${digits}`;
  if (digits.startsWith('09') && digits.length === 11) return `+63${digits.slice(1)}`;
  if (digits.startsWith('9') && digits.length === 10) return `+63${digits}`;
  throw new Error('Enter a valid mobile number in international or Philippine format.');
}

export function createAccount(client, user) {
  const role = API_ROLES[user.role];
  if (!role) throw new Error('Choose a valid account role.');
  const email = user.email?.trim().toLowerCase() || '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
  if (!email && !user.phone?.trim()) throw new Error('An email address or mobile number is required.');
  return client.createAccount({ fullName: user.name, phone: normalizePhone(user.phone), role,
    ...(email ? { email } : {}),
    position: role === 'barangay_official' ? user.position || null : null,
    residentIds: role === 'guardian' ? user.wardIds || [] : [],
    ...(role === 'guardian' ? { relationship: user.relationship || '' } : {}),
    ...(user.address ? { homeAddress: user.address.trim() } : {}),
  });
}

export function submitIncidentReport(client, id, report) {
  if (!id) throw new Error('Choose an incident before submitting a report.');
  return client.resolveIncident(id, report);
}
