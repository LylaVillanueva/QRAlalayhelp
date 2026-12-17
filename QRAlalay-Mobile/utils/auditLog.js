// Activity Log: categories, filters, complete paging and export documents.
// Pure functions (no React, no network) so tests can run them directly.
import { AUDIT_ACTION_TITLE_KEYS, AUDIT_CATEGORIES, AUDIT_CATEGORY_BY_KEY } from '../constants/auditTypes';

// ---------- Categories and roles ----------

const PREFIX_CATEGORY = [
  ['profile.', 'accounts'], ['guardian_invitation.', 'accounts'],
  ['resident.', 'careRecipients'], ['guardian_link.', 'guardianLinks'], ['qr_card.', 'qrCards'],
  ['public_assistance.', 'assistance'], ['responder.', 'assignments'], ['safety_observation.', 'observations'],
  ['guardian.', 'observations'], ['case_report.', 'reports'], ['public_location.', 'locationPrivacy'],
  ['barangay.', 'system'], ['barangay_contact.', 'system'],
];
const EXACT_CATEGORY = {
  'assistance_case.acknowledged': 'assistance',
  'assistance_case.reopened': 'assistance',
  'assistance_case.escalated': 'escalations',
  'assistance_case.closed': 'closure',
  'assistance_case.historical_location_viewed': 'locationPrivacy',
  'assistance_case.location_preservation_hold_set': 'locationPrivacy',
  'assistance_case.location_preservation_hold_cleared': 'locationPrivacy',
};

export function categoryForAction(action = '') {
  if (EXACT_CATEGORY[action]) return EXACT_CATEGORY[action];
  const match = PREFIX_CATEGORY.find(([prefix]) => action.startsWith(prefix));
  return match ? match[1] : 'system';
}

// Actions a bystander takes without an account. Other actions without an
// actor are automatic (expiry, archiving, safety stops).
const PUBLIC_ACTIONS = new Set([
  'public_assistance.requested', 'public_assistance.requester_withdrew',
  'public_location.started', 'public_location.renewed', 'public_location.stopped',
  'public_location.retention_consented', 'public_location.history_consented', 'public_location.retention_withdrawn',
  'public_location.history_erased_consent_withdrawn', 'public_location.history_erased_request_cancelled',
]);

export function actorRoleFor(row) {
  if (row.actor_id) return ['official', 'responder', 'guardian'].includes(row.actor_role) ? row.actor_role : 'system';
  return PUBLIC_ACTIONS.has(row.action) ? 'public' : 'system';
}

const ROLE_LABEL_KEYS = { official: 'roleOfficial', responder: 'roleResponder', guardian: 'roleGuardian', public: 'auditPublicHelper', system: 'auditRoleSystem' };

function readableAction(action) {
  const text = String(action || '').split('.').pop().replace(/_/g, ' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : 'Activity';
}

// One server row → one display entry. Language-independent: labels are
// resolved later with t(), so switching language needs no reload.
export function toAuditEntry(row) {
  const createdAt = Date.parse(row.created_at);
  return {
    id: row.audit_id || row.id,
    createdAt: Number.isFinite(createdAt) ? createdAt : 0,
    action: row.action || '',
    category: categoryForAction(row.action || ''),
    titleKey: AUDIT_ACTION_TITLE_KEYS[row.action] || null,
    fallbackTitle: readableAction(row.action),
    subject: row.subject_name || '',
    actorId: row.actor_id || null,
    actorName: row.actor_name || '',
    actorRole: actorRoleFor(row),
    result: row.result && row.result !== 'success' ? String(row.result) : '',
    detail: row.detail ? String(row.detail) : '',
  };
}

export function entryTitle(entry, t) { return entry.titleKey ? t(entry.titleKey) : entry.fallbackTitle; }
export function entryActor(entry, t) { return entry.actorName || t(ROLE_LABEL_KEYS[entry.actorRole] || 'auditRoleSystem'); }
export function entryRoleLabel(entry, t) { return t(ROLE_LABEL_KEYS[entry.actorRole] || 'auditRoleSystem'); }
export function categoryLabel(key, t) { const category = AUDIT_CATEGORY_BY_KEY[key] || AUDIT_CATEGORY_BY_KEY.system; return t(category.labelKey); }
// The backend's result column holds 'success' or a short outcome/reason
// (e.g. 'updated', 'pending', a typed reason). Single-word codes are made
// readable; free text is shown as written.
function readableResult(result, t) {
  const outcomeKey = { safe: 'auditOutcomeSafe', not_safe: 'auditOutcomeNotSafe', unable_to_verify: 'auditOutcomeUnableToVerify' }[result];
  if (outcomeKey) return t(outcomeKey);
  return /^[a-z_]+$/.test(result) ? result.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : result;
}
export function entryOutcome(entry, t) {
  return [entry.result ? readableResult(entry.result, t) : t('auditResultDone'), entry.detail].filter(Boolean).join(' · ');
}

// ---------- Dates ----------

const DAY = 24 * 60 * 60 * 1000;
function startOfDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }

// 'YYYY-MM-DD' → local midnight (ms), or null when not a real date.
export function parseDateInput(text) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || '').trim());
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date.getTime();
}

export function formatDateInput(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Returns { from, to } in ms: from inclusive, to exclusive; null = open.
// Custom ranges include the whole of their last day.
export function dateRangeFor(preset, custom = {}, now = Date.now()) {
  const today = startOfDay(now);
  switch (preset) {
    case 'today': return { from: today, to: null };
    case 'last7': return { from: today - 6 * DAY, to: null };
    case 'last30': return { from: today - 29 * DAY, to: null };
    case 'custom': {
      const from = parseDateInput(custom.from);
      const toStart = parseDateInput(custom.to);
      // Advance to the next local midnight (DST-safe).
      const to = toStart == null ? null : (() => { const d = new Date(toStart); d.setDate(d.getDate() + 1); return d.getTime(); })();
      if (from == null || to == null || from >= to) return { from: null, to: null, invalid: true };
      return { from, to };
    }
    default: return { from: null, to: null };
  }
}

// ---------- Filtering ----------

export const DEFAULT_AUDIT_FILTERS = { preset: 'last30', custom: { from: '', to: '' }, roles: [], actorId: null, categories: [], query: '', oldestFirst: false };

export function activeFilterCount(filters) {
  return (filters.preset !== DEFAULT_AUDIT_FILTERS.preset ? 1 : 0) + (filters.roles.length ? 1 : 0)
    + (filters.actorId ? 1 : 0) + (filters.categories.length ? 1 : 0) + (filters.oldestFirst ? 1 : 0);
}

// Date range is applied by the server; everything else here, over the
// complete set of records for that range.
export function filterAuditEntries(entries, filters, t) {
  const query = String(filters.query || '').trim().toLowerCase();
  const roles = new Set(filters.roles || []);
  const categories = new Set(filters.categories || []);
  const matched = entries.filter((entry) => {
    if (roles.size && !roles.has(entry.actorRole)) return false;
    if (filters.actorId && entry.actorId !== filters.actorId) return false;
    if (categories.size && !categories.has(entry.category)) return false;
    if (!query) return true;
    const haystack = [entryTitle(entry, t), entry.subject, entryActor(entry, t), entryRoleLabel(entry, t),
      categoryLabel(entry.category, t), entry.detail, entry.result].join(' ').toLowerCase();
    return haystack.includes(query);
  });
  const direction = filters.oldestFirst ? 1 : -1;
  return matched.sort((a, b) => direction * (a.createdAt - b.createdAt) || direction * String(a.id).localeCompare(String(b.id)));
}

// Every category with its count, zero included, in display order.
export function categoryCounts(entries) {
  const counts = Object.fromEntries(AUDIT_CATEGORIES.map((category) => [category.key, 0]));
  for (const entry of entries) counts[entry.category] = (counts[entry.category] || 0) + 1;
  return AUDIT_CATEGORIES.map((category) => ({ ...category, count: counts[category.key] }));
}

// People who appear as actors, for the "Specific person" picker.
export function actorOptions(entries) {
  const seen = new Map();
  for (const entry of entries) if (entry.actorId && !seen.has(entry.actorId)) seen.set(entry.actorId, { id: entry.actorId, name: entry.actorName, role: entry.actorRole });
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// ---------- Complete paging ----------

export const AUDIT_PAGE_SIZE = 500;

// Reads every page for the range. Any failure rejects the whole read, so a
// partial set is never shown or exported as complete.
export async function fetchAllAuditRows(fetchPage, { from = null, to = null, pageSize = AUDIT_PAGE_SIZE } = {}) {
  const all = [];
  const seen = new Set();
  let after = null;
  for (;;) {
    const page = await fetchPage({ from, to, after, oldestFirst: false, limit: pageSize });
    if (!Array.isArray(page)) throw new Error('The activity history could not be read.');
    for (const row of page) {
      const id = row.audit_id || row.id;
      if (seen.has(id)) throw new Error('The activity history changed while loading. Try again.');
      seen.add(id);
      all.push(row);
    }
    if (page.length < pageSize) return all;
    const last = page[page.length - 1];
    after = { createdAt: last.created_at, id: last.audit_id || last.id };
  }
}

// ---------- Export documents ----------

function pad2(n) { return String(n).padStart(2, '0'); }
export function formatDate(ms, locale = 'en-PH') {
  try { return new Date(ms).toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric' }); }
  catch { const d = new Date(ms); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
}
export function formatTime(ms, locale = 'en-PH') {
  try { return new Date(ms).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' }); }
  catch { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
}

// A spreadsheet treats a cell starting with = + - @ (or a tab/return) as a
// formula. Prefix those with an apostrophe so they stay plain text.
export function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function buildAuditCsv(entries, t, meta) {
  const header = [t('auditColDate'), t('auditColTime'), t('auditColActivity'), t('auditColCategory'), t('auditColSubject'),
    t('auditColDoneBy'), t('auditColRole'), t('auditColResult')];
  const lines = [
    [t('auditExportTitle'), meta.barangayName].map(csvCell).join(','),
    [t('auditDateRange'), meta.rangeLabel].map(csvCell).join(','),
    [t('auditFilters'), meta.filtersLabel].map(csvCell).join(','),
    [t('auditGenerated'), `${formatDate(meta.generatedAt, meta.locale)} ${formatTime(meta.generatedAt, meta.locale)}`].map(csvCell).join(','),
    [t('auditGeneratedBy'), `${meta.generatedBy} (${meta.generatedByRole})`].map(csvCell).join(','),
    [t('auditRecords'), String(entries.length)].map(csvCell).join(','),
    [t('auditConfidentialShort')].map(csvCell).join(','),
    '',
    header.map(csvCell).join(','),
    ...entries.map((entry) => [formatDate(entry.createdAt, meta.locale), formatTime(entry.createdAt, meta.locale), entryTitle(entry, t),
      categoryLabel(entry.category, t), entry.subject, entryActor(entry, t), entryRoleLabel(entry, t), entryOutcome(entry, t)]
      .map(csvCell).join(',')),
  ];
  // BOM so spreadsheet apps read Filipino characters correctly.
  return `﻿${lines.join('\r\n')}\r\n`;
}

export function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export const PDF_ROWS_FIRST_PAGE = 11;
export const PDF_ROWS_PER_PAGE = 15;

export function paginate(entries, first = PDF_ROWS_FIRST_PAGE, rest = PDF_ROWS_PER_PAGE) {
  const pages = [entries.slice(0, first)];
  for (let i = first; i < entries.length; i += rest) pages.push(entries.slice(i, i + rest));
  return pages;
}

// A4 portrait, one fixed-size <section> per page so "Page X of Y" is exact.
export function buildAuditPdfHtml(entries, t, meta, assets = {}) {
  const pages = paginate(entries);
  const e = escapeHtml;
  const fonts = assets.fonts ? `@font-face { font-family: 'Poppins'; font-weight: 400; src: url(${assets.fonts[400]}) format('woff'); }
    @font-face { font-family: 'Poppins'; font-weight: 600; src: url(${assets.fonts[600]}) format('woff'); }
    @font-face { font-family: 'Poppins'; font-weight: 700; src: url(${assets.fonts[700]}) format('woff'); }` : '';
  const wave = `<svg class="wave" viewBox="0 0 400 44" preserveAspectRatio="none" aria-hidden="true"><path d="M0 14C60 6 120 6 190 16S320 30 400 12V44H0Z" fill="#7CC2E8" opacity="0.6"/><path d="M0 24C70 14 130 14 200 24S330 36 400 22V44H0Z" fill="#FFFFFF"/></svg>`;
  const row = (entry) => `<tr>
      <td>${e(formatDate(entry.createdAt, meta.locale))}<br/><span class="muted">${e(formatTime(entry.createdAt, meta.locale))}</span></td>
      <td><b>${e(entryTitle(entry, t))}</b><br/><span class="cat">${e(categoryLabel(entry.category, t))}</span></td>
      <td>${e(entry.subject || '—')}</td>
      <td>${e(entryActor(entry, t))}<br/><span class="muted">${e(entryRoleLabel(entry, t))}</span></td>
      <td>${e(entryOutcome(entry, t))}</td>
    </tr>`;
  const table = (items) => items.length ? `<table>
      <thead><tr><th style="width:15%">${e(t('auditColDateTime'))}</th><th style="width:27%">${e(t('auditColActivity'))}</th>
      <th style="width:19%">${e(t('auditColSubject'))}</th><th style="width:20%">${e(t('auditColDoneBy'))}</th><th>${e(t('auditColResult'))}</th></tr></thead>
      <tbody>${items.map(row).join('')}</tbody></table>` : `<p class="empty">${e(t('auditExportEmpty'))}</p>`;
  const footer = (index) => `<div class="footer"><span>${e(t('auditConfidentialFooter'))}</span>
      <b>${e(t('auditPageOf', { page: index + 1, total: pages.length }))}</b></div>`;
  const header = `<header>
      <div class="brand">${assets.logo ? `<img src="${assets.logo}" alt=""/>` : ''}
        <div><div class="eyebrow">QRAlalay · ${e(meta.barangayName)}</div><div class="title">${e(t('auditExportTitle'))}</div></div>
        <div class="conf">${e(t('auditConfidentialBadge'))}</div></div>${wave}</header>
    <div class="meta">
      <div><span>${e(t('auditDateRange'))}</span><b>${e(meta.rangeLabel)}</b></div>
      <div><span>${e(t('auditGenerated'))}</span><b>${e(`${formatDate(meta.generatedAt, meta.locale)}, ${formatTime(meta.generatedAt, meta.locale)}`)}</b></div>
      <div><span>${e(t('auditFilters'))}</span><b>${e(meta.filtersLabel)}</b></div>
      <div><span>${e(t('auditGeneratedBy'))}</span><b>${e(`${meta.generatedBy} · ${meta.generatedByRole}`)}</b></div>
      <div><span>${e(t('auditRecords'))}</span><b>${e(String(entries.length))}</b></div>
    </div>`;
  const small = `<div class="small"><b>QRAlalay · ${e(t('auditExportTitle'))}</b><span>${e(meta.barangayName)} · ${e(meta.rangeLabel)}</span></div>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${e(t('auditExportTitle'))}</title><style>
    ${fonts}
    @page { size: A4; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Poppins', Arial, sans-serif; color: #103B66; font-size: 10px; }
    section { width: 210mm; height: 296mm; position: relative; overflow: hidden; page-break-after: always; }
    section:last-child { page-break-after: auto; }
    header { background: #087DB8; color: #fff; padding: 9mm 12mm 0; }
    .brand { display: flex; align-items: center; gap: 4mm; }
    .brand img { width: 14mm; height: 14mm; background: #fff; border-radius: 3mm; padding: 1mm; object-fit: contain; }
    .brand > div:nth-child(2) { flex: 1; }
    .eyebrow { font-size: 8.5px; letter-spacing: 1.4px; text-transform: uppercase; }
    .title { font-size: 22px; font-weight: 700; }
    .conf { background: #fff; color: #A83232; font-weight: 700; font-size: 8.5px; letter-spacing: 1px; padding: 1.5mm 3mm; border-radius: 10mm; }
    .wave { display: block; width: calc(100% + 24mm); height: 7mm; margin: 3mm -12mm 0; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 2mm 8mm; padding: 2mm 12mm 0; }
    .meta span { display: block; color: #53616A; font-size: 8.5px; } .meta b { font-weight: 600; }
    .small { display: flex; justify-content: space-between; padding: 8mm 12mm 3mm; border-bottom: 2px solid #087DB8; }
    .small span { color: #53616A; }
    table { width: calc(100% - 24mm); margin: 5mm 12mm 0; border-collapse: collapse; table-layout: fixed; }
    th { background: #E7F3FA; color: #056BA3; text-align: left; font-weight: 600; padding: 2mm; }
    td { padding: 2mm; border-top: 1px solid #DCE5EA; vertical-align: top; word-wrap: break-word; }
    tbody tr:nth-child(even) td { background: #FAFBFC; }
    .muted { color: #53616A; } .cat { color: #056BA3; font-size: 9px; }
    .empty { margin: 10mm 12mm; color: #53616A; }
    .footer { position: absolute; left: 12mm; right: 12mm; bottom: 7mm; border-top: 1px solid #DCE5EA; padding-top: 2.5mm;
      display: flex; justify-content: space-between; gap: 6mm; font-size: 8px; color: #53616A; }
    .footer b { white-space: nowrap; color: #103B66; }
  </style></head><body>
  ${pages.map((items, index) => `<section>${index === 0 ? header : small}${table(items)}${footer(index)}</section>`).join('\n')}
  </body></html>`;
}

// Safe, dated file name such as qralalay-activity-log-2026-12-04-1530.pdf
export function exportFileName(generatedAt, extension) {
  const d = new Date(generatedAt);
  return `qralalay-activity-log-${formatDateInput(generatedAt)}-${pad2(d.getHours())}${pad2(d.getMinutes())}.${extension}`;
}
