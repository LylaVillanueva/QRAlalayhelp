const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations } = require('./english.cjs');

const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'services/dialog.js'), 'utf8');
const load = () => import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

test('no screen uses the native Alert dialog any more', () => {
  const files = ['screens', 'components', 'utils', 'services', 'contexts', 'hooks', 'navigation']
    .flatMap((dir) => sourceFiles(path.join(root, dir)));
  const offenders = files.filter((file) => /(?<![\w.])Alert\.(alert|prompt)\(/.test(
    fs.readFileSync(file, 'utf8').split('\n').filter((line) => !line.trim().startsWith('//')).join('\n')));
  assert.deepEqual(offenders.map((file) => path.relative(root, file)), []);
});

test('the dialog host is mounted once at the app root', () => {
  const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
  assert.equal((app.match(/<DialogHost \/>/g) || []).length, 1);
});

test('dialogs show one at a time, in order, and never twice', async () => {
  const { AppAlert, subscribeDialogs, pressDialogButton, resetDialogsForTests } = await load();
  resetDialogsForTests();
  let current = null;
  const stop = subscribeDialogs((dialog) => { current = dialog; });
  AppAlert.error('Couldn\'t connect', 'Try again');
  AppAlert.error('Couldn\'t connect', 'Try again');
  AppAlert.success('Saved!', 'Done');
  assert.equal(current.title, 'Couldn\'t connect');
  assert.equal(current.tone, 'error');
  pressDialogButton(current, { text: 'OK' });
  assert.equal(current.title, 'Saved!', 'the duplicate was not queued');
  pressDialogButton(current, { text: 'OK' });
  assert.equal(current, null);
  stop();
});

test('a button runs its callback exactly once, after the dialog closes', async () => {
  const { AppAlert, subscribeDialogs, pressDialogButton, resetDialogsForTests } = await load();
  resetDialogsForTests();
  let current = null; let calls = 0; let openDuringCall = null;
  subscribeDialogs((dialog) => { current = dialog; });
  const confirm = { text: 'Deactivate', style: 'destructive', onPress: () => { calls += 1; openDuringCall = current; } };
  AppAlert.alert('Deactivate account?', 'They cannot sign in.', [{ text: 'Cancel', style: 'cancel' }, confirm]);
  const shown = current;
  assert.equal(shown.tone, 'warning', 'a destructive confirmation is a warning');
  assert.equal(pressDialogButton(shown, confirm), true);
  assert.equal(pressDialogButton(shown, confirm), false, 'a double tap does nothing');
  assert.equal(calls, 1);
  assert.equal(openDuringCall, null, 'the dialog closed before the action ran');
});

test('Android back runs Cancel, closes cancelable dialogs and keeps critical ones', async () => {
  const { AppAlert, subscribeDialogs, dismissDialog, pressDialogButton, resetDialogsForTests } = await load();
  resetDialogsForTests();
  let current = null; let cancelled = 0; let dismissed = 0;
  subscribeDialogs((dialog) => { current = dialog; });
  AppAlert.alert('Log out?', '', [{ text: 'Cancel', style: 'cancel', onPress: () => { cancelled += 1; } }, { text: 'Log out', onPress: () => {} }]);
  assert.equal(dismissDialog(current), true);
  assert.equal(cancelled, 1);
  AppAlert.error('Report not sent', 'Nothing was saved.');
  assert.equal(dismissDialog(current), false, 'an error without Cancel stays until acknowledged');
  assert.equal(current.title, 'Report not sent');
  pressDialogButton(current, { text: 'OK' });
  AppAlert.alert('Change photo', undefined, [{ text: 'Take photo' }], { cancelable: true, onDismiss: () => { dismissed += 1; } });
  assert.equal(dismissDialog(current), true);
  assert.equal(dismissed, 1);
  const close = AppAlert.progress('Preparing export…');
  assert.equal(dismissDialog(current), false, 'processing dialogs cannot be dismissed');
  close();
  assert.equal(current, null);
});

test('buttons map to one clear main action, with Cancel last', async () => {
  const { dialogActions } = await load();
  const cancel = { text: 'Cancel', style: 'cancel' };
  const remove = { text: 'Deactivate', style: 'destructive' };
  assert.deepEqual(dialogActions([cancel, remove], 'Got it').map((a) => [a.button.text, a.variant]),
    [['Deactivate', 'danger'], ['Cancel', 'text']]);
  assert.deepEqual(dialogActions([], 'Got it').map((a) => [a.button.text, a.variant]), [['Got it', 'primary']]);
  assert.deepEqual(dialogActions([{ text: 'Take photo' }, { text: 'Choose' }, cancel], 'Got it', 'choices').map((a) => a.variant),
    ['secondary', 'secondary', 'text']);
  const { inferTone } = await load();
  assert.equal(inferTone([cancel, { text: 'Yes' }]), 'confirm');
  assert.equal(inferTone([]), 'info');
});

test('dialog labels exist in English and Filipino', () => {
  for (const key of ['gotIt', 'photoConsentConfirmTitle', 'photoConsentMethodTitle', 'photoConsentSourceTitle']) {
    assert.ok(translations.en[key] && translations.fil[key], key);
  }
});
