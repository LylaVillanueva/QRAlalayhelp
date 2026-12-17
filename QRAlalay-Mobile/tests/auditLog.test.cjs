const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations, translate } = require('./english.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
// Bundle theme → auditTypes → auditLog into one module without a bundler.
const stripImports = (source) => source.replace(/^import [^;]+;\n/gm, '');
const bundle = [read('constants/theme.js'), stripImports(read('constants/auditTypes.js')), stripImports(read('utils/auditLog.js'))].join('\n');
const load = () => import(`data:text/javascript;base64,${Buffer.from(bundle).toString('base64')}`);
const t = (key, params) => translate('en', key, params);

// Every action name written by the backend migrations.
const BACKEND_ACTIONS = fs.readdirSync(path.join(root, '../QRAlalay-Backend/supabase/migrations'))
  .filter((name) => name.endsWith('.sql'))
  .flatMap((name) => {
    const sql = fs.readFileSync(path.join(root, '../QRAlalay-Backend/supabase/migrations', name), 'utf8');
    return [...sql.matchAll(/audit_logs[\s\S]{0,700}?;/g)].flatMap((m) => [...m[0].matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((x) => x[1]));
  });

test('every recorded backend action has a category and a human title', async () => {
  const { categoryForAction } = await load();
  const { AUDIT_ACTION_TITLE_KEYS } = await load();
  const actions = [...new Set(BACKEND_ACTIONS)];
  assert.ok(actions.length >= 55, `found ${actions.length} actions`);
  for (const action of actions) {
    assert.ok(AUDIT_ACTION_TITLE_KEYS[action], `${action} has no title`);
    assert.ok(translations.en[AUDIT_ACTION_TITLE_KEYS[action]], `${action} title key is not translated`);
    assert.ok(categoryForAction(action), action);
  }
  assert.ok(actions.includes('assistance_case.escalated'), 'the escalation event is recorded by the backend');
});

test('categories follow the approved twelve, with escalations and closure kept apart', async () => {
  const { categoryForAction, AUDIT_CATEGORIES } = await load();
  assert.deepEqual(AUDIT_CATEGORIES.map((c) => c.key), ['accounts', 'careRecipients', 'guardianLinks', 'qrCards', 'assistance',
    'assignments', 'observations', 'escalations', 'closure', 'reports', 'locationPrivacy', 'system']);
  assert.equal(categoryForAction('profile.invitation_requested'), 'accounts');
  assert.equal(categoryForAction('guardian_invitation.resend_accepted'), 'accounts');
  assert.equal(categoryForAction('resident.created'), 'careRecipients');
  assert.equal(categoryForAction('guardian_link.approved'), 'guardianLinks');
  assert.equal(categoryForAction('qr_card.issued'), 'qrCards');
  assert.equal(categoryForAction('public_assistance.requested'), 'assistance');
  assert.equal(categoryForAction('responder.assigned'), 'assignments');
  assert.equal(categoryForAction('guardian.unreachable_marked'), 'observations');
  assert.equal(categoryForAction('assistance_case.escalated'), 'escalations');
  assert.equal(categoryForAction('assistance_case.closed'), 'closure');
  assert.equal(categoryForAction('case_report.submitted'), 'reports');
  assert.equal(categoryForAction('public_location.started'), 'locationPrivacy');
  assert.equal(categoryForAction('barangay_contact.updated'), 'system');
  for (const c of AUDIT_CATEGORIES) assert.ok(translations.en[c.labelKey] && translations.fil[c.labelKey], c.labelKey);
});

test('actor roles distinguish staff, public helpers and automatic actions', async () => {
  const { actorRoleFor } = await load();
  assert.equal(actorRoleFor({ actor_id: 'a', actor_role: 'official', action: 'resident.created' }), 'official');
  assert.equal(actorRoleFor({ actor_id: null, action: 'public_assistance.requested' }), 'public');
  assert.equal(actorRoleFor({ actor_id: null, action: 'public_location.expired' }), 'system');
});

test('structured safety outcomes use bilingual labels in activity log and exports', async () => {
  const { entryOutcome } = await load();
  assert.equal(entryOutcome({ result: 'not_safe', detail: '' }, t), 'Not Safe');
  assert.equal(entryOutcome({ result: 'safe', detail: '' }, t), 'Safe');
  assert.equal(entryOutcome({ result: 'unable_to_verify', detail: '' }, t), 'Unable to verify');
  const fil = (key, params) => translate('fil', key, params);
  assert.equal(entryOutcome({ result: 'not_safe', detail: '' }, fil), 'Hindi ligtas');
});

function rows(count, start = Date.parse('2026-12-04T12:00:00Z')) {
  return Array.from({ length: count }, (_, i) => ({
    audit_id: `id-${String(i).padStart(5, '0')}`, created_at: new Date(start - Math.floor(i / 3) * 60000).toISOString(),
    action: i % 2 ? 'resident.updated' : 'public_assistance.requested', actor_id: i % 2 ? 'off-1' : null,
    actor_name: i % 2 ? 'Ana Reyes' : null, actor_role: i % 2 ? 'official' : null, subject_name: `Person ${i}`, result: 'success',
  }));
}

test('complete paging returns every record beyond 200, in pages, without gaps', async () => {
  const { fetchAllAuditRows } = await load();
  const data = rows(1234);
  const calls = [];
  const fetchPage = async ({ after, limit }) => {
    calls.push(after);
    const start = after ? data.findIndex((row) => row.audit_id === after.id) + 1 : 0;
    return data.slice(start, start + limit);
  };
  const result = await fetchAllAuditRows(fetchPage, { pageSize: 500 });
  assert.equal(result.length, 1234);
  assert.equal(new Set(result.map((r) => r.audit_id)).size, 1234);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls[1], { createdAt: data[499].created_at, id: data[499].audit_id });
});

test('a failed or inconsistent page rejects the whole load (never a partial export)', async () => {
  const { fetchAllAuditRows } = await load();
  const data = rows(700);
  let n = 0;
  await assert.rejects(fetchAllAuditRows(async () => { n += 1; if (n === 2) throw new Error('network'); return data.slice(0, 500); }), /network/);
  await assert.rejects(fetchAllAuditRows(async () => data.slice(0, 500)), /changed while loading/);
});

test('combined filters apply to the complete set and keep zero-count categories', async () => {
  const { toAuditEntry, filterAuditEntries, categoryCounts, DEFAULT_AUDIT_FILTERS } = await load();
  const entries = rows(450).map(toAuditEntry);
  const base = { ...DEFAULT_AUDIT_FILTERS };
  assert.equal(filterAuditEntries(entries, base, t).length, 450);
  assert.equal(filterAuditEntries(entries, { ...base, roles: ['official'] }, t).length, 225);
  assert.equal(filterAuditEntries(entries, { ...base, roles: ['public'], categories: ['assistance'] }, t).length, 225);
  assert.equal(filterAuditEntries(entries, { ...base, actorId: 'off-1', categories: ['assistance'] }, t).length, 0);
  assert.equal(filterAuditEntries(entries, { ...base, query: 'person 449' }, t).length, 1);
  assert.equal(filterAuditEntries(entries, { ...base, query: 'ana reyes', categories: ['careRecipients'] }, t).length, 225);
  const oldest = filterAuditEntries(entries, { ...base, oldestFirst: true }, t);
  assert.ok(oldest[0].createdAt <= oldest[oldest.length - 1].createdAt);
  const counts = categoryCounts(entries);
  assert.equal(counts.length, 12);
  assert.equal(counts.find((c) => c.key === 'escalations').count, 0);
});

test('date presets and custom ranges are inclusive of whole days', async () => {
  const { dateRangeFor, parseDateInput } = await load();
  const now = new Date(2026, 11, 4, 15, 30).getTime();
  assert.equal(dateRangeFor('today', {}, now).from, new Date(2026, 11, 4).getTime());
  assert.equal(dateRangeFor('last7', {}, now).from, new Date(2026, 10, 28).getTime());
  assert.equal(dateRangeFor('last30', {}, now).from, new Date(2026, 10, 5).getTime());
  assert.deepEqual(dateRangeFor('all', {}, now), { from: null, to: null });
  const custom = dateRangeFor('custom', { from: '2026-11-01', to: '2026-11-30' }, now);
  assert.equal(custom.from, new Date(2026, 10, 1).getTime());
  assert.equal(custom.to, new Date(2026, 11, 1).getTime());
  assert.equal(dateRangeFor('custom', { from: '2026-11-30', to: '2026-11-01' }).invalid, true);
  assert.equal(parseDateInput('2026-02-30'), null);
});

test('CSV cells cannot run spreadsheet formulas and never carry secrets', async () => {
  const { csvCell, buildAuditCsv, toAuditEntry } = await load();
  assert.equal(csvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(csvCell('+63 912'), `"'+63 912"`);
  assert.equal(csvCell('-1'), `"'-1"`);
  assert.equal(csvCell('@SUM(A1)'), `"'@SUM(A1)"`);
  assert.equal(csvCell('Lola Remedios'), '"Lola Remedios"');
  const entry = toAuditEntry({ audit_id: 'x', created_at: '2026-12-04T06:00:00Z', action: 'resident.updated', subject_name: '=cmd|calc',
    actor_id: 'a', actor_name: 'Ana', actor_role: 'official', result: 'success', correlation_id: 'secret-correlation', token_hash: 'abc' });
  const csv = buildAuditCsv([entry], t, { barangayName: 'Barangay 206', rangeLabel: 'Last 7 days', filtersLabel: 'None',
    generatedAt: Date.parse('2026-12-04T07:00:00Z'), generatedBy: 'Ana', generatedByRole: 'Barangay Official', locale: 'en-PH' });
  assert.match(csv, /"'=cmd\|calc"/);
  assert.doesNotMatch(csv, /secret-correlation|token_hash|abc"/);
  assert.match(csv, /Confidential/);
});

test('the PDF has the approved header, exact page numbers and escaped text', async () => {
  const { buildAuditPdfHtml, toAuditEntry, paginate } = await load();
  const entries = rows(260).map(toAuditEntry);
  entries[0].subject = '<script>alert(1)</script>';
  const pages = paginate(entries);
  const html = buildAuditPdfHtml(entries, t, { barangayName: 'Barangay 206', rangeLabel: 'Last 30 days', filtersLabel: 'Everyone',
    generatedAt: Date.now(), generatedBy: 'Ana Reyes', generatedByRole: 'Barangay Official', locale: 'en-PH' }, { logo: 'data:image/png;base64,AAAA' });
  assert.equal((html.match(/<section>/g) || []).length, pages.length);
  assert.match(html, new RegExp(`Page ${pages.length} of ${pages.length}`));
  assert.match(html, /Page 1 of/);
  for (const text of ['QRAlalay', 'Barangay 206', 'Activity Log', 'Last 30 days', 'Ana Reyes', 'Barangay Official', 'CONFIDENTIAL']) assert.ok(html.includes(text), text);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<script>alert'));
  assert.equal(pages.reduce((sum, page) => sum + page.length, 0), 260, 'every record appears in the PDF');
});

test('the Activity Log loads complete pages from the paginated RPC and exports what it shows', () => {
  const api = read('services/supabaseApi.js');
  assert.match(api, /rpc\('list_audit_history_page'/);
  const screen = read('screens/official/AuditLogScreen.js');
  assert.match(screen, /fetchAllAuditRows\(/);
  assert.match(screen, /const entries = scope === 'all' \? all\.entries : visible;/);
  assert.match(screen, /AppAlert\.error\(t\('auditExportFailed'\)/);
  const exporter = read('services/auditExport.js');
  assert.match(exporter, /Paths\.cache/);
  assert.match(exporter, /cleanupAuditExports\(\);/);
});
