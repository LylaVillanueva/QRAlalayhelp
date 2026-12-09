const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english, translations } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, file), 'utf8'));

test('notification inbox fetches server-scoped rows and rechecks authorization before opening a case', () => {
  const screen = read('../screens/shared/NotificationInboxScreen.js');
  const api = read('../services/supabaseApi.js');
  const registry = read('../navigation/screenRegistry.js');
  assert.match(screen, /refreshNotifications/);
  assert.match(screen, /markNotificationRead\(item\.id\)/);
  assert.match(screen, /api\.getIncident\(item\.caseId\)/);
  assert.match(api, /rpc\('list_my_notifications'/);
  assert.match(api, /rpc\('mark_my_notification_read'/);
  assert.match(registry, /NotificationInbox: NotificationInboxScreen/g);
});

test('push previews stay generic and account notifications do not claim email delivery', () => {
  const worker = read('../../QRAlalay-Backend/supabase/functions/notification-worker/handler.ts');
  const screen = read('../screens/shared/NotificationInboxScreen.js');
  assert.match(worker, /There is an update to a case you can access/);
  assert.doesNotMatch(worker, /resident_name|coordinates|requestToken|medical/i);
  assert.match(screen, /full: 'notifInvitationFull'/);
  assert.match(translations.en.notifInvitationFull, /does not confirm email delivery/);
  assert.match(translations.en.notifRelationshipFull, /account eligibility/);
});

test('native notification response opens the authenticated inbox, never an unvalidated deep link', () => {
  const navigator = read('../navigation/AppNavigator.js');
  assert.match(navigator, /NotificationInbox/);
  assert.match(navigator, /eventId/);
  assert.match(navigator, /session\?\.user\?\.id/);
  assert.doesNotMatch(navigator, /caseId.*navigate\('AlertDetails'/);
});

test('notification schedule is single-job, five-minute, secret-only, and separate from location cleanup', () => {
  const workflow = read('../../.github/workflows/notification-worker.yml');
  const handler = read('../../QRAlalay-Backend/supabase/functions/notification-worker/handler.ts');
  const supabaseConfig = read('../../QRAlalay-Backend/supabase/config.toml');
  assert.match(workflow, /cron: '2-57\/5 \* \* \* \*'/);
  assert.match(workflow, /secrets\.NOTIFICATION_WORKER_SECRET/);
  assert.match(workflow, /group: qralalay-notification-worker/);
  assert.match(workflow, /configured=false/);
  assert.match(workflow, /steps\.worker-secret\.outputs\.configured == 'true'/);
  assert.match(handler, /NOTIFICATION_WORKER_SECRET/);
  assert.match(handler, /cleanup_public_request_buckets/);
  assert.doesNotMatch(handler, /cleanup_expired_location_shares/);
  assert.match(supabaseConfig, /\[functions\.notification-worker\][\s\S]*?verify_jwt = false/);
});

test('in-flight inbox reads are discarded when the authenticated account changes', () => {
  const context = read('../contexts/AppDataContext.js');
  assert.match(context, /notificationGeneration\.current \+= 1/);
  assert.match(context, /activeNotificationAccountId\.current !== accountId/);
});
