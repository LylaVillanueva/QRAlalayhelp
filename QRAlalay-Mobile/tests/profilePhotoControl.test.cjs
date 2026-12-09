// The compact profile-photo control: a camera badge on the photo (Avatar)
// that opens the photo choices as a branded bottom sheet.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { translations } = require('./english.cjs');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const code = (file) => read(file).split('\n').filter((line) => !line.trim().startsWith('//') && !line.trim().startsWith('*')).join('\n');
const dialogSource = read('services/dialog.js');
const loadDialogs = () => import(`data:text/javascript;base64,${Buffer.from(dialogSource).toString('base64')}`);

function sourceFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(rel);
    return entry.name.endsWith('.js') ? [rel] : [];
  });
}

test('the photo shows a camera badge instead of the "Change photo" text', () => {
  const avatar = code('components/Avatar.js');
  assert.doesNotMatch(avatar, /<Text\b/, 'no visible text under the photo');
  assert.doesNotMatch(avatar, /t\('changePhoto'\)/);
  assert.match(avatar, /name="camera"[^>]*color=\{colors\.onPrimary\}/, 'white camera icon');
  assert.match(avatar, /backgroundColor: colors\.brand/, 'QRAlalay blue badge');
  assert.match(avatar, /borderWidth: 2, borderColor: colors\.onPrimary/, 'thin white ring');
  assert.match(avatar, /squareStyle\(inner\)/, 'the rounded-square photo is kept');
});

test('the badge is pressable over at least 48 × 48 dp and contained for Android touches', () => {
  const avatar = read('components/Avatar.js');
  const num = (name) => Number(avatar.match(new RegExp(`const ${name} = (\\d+)`))[1]);
  const target = num('TARGET'); const badge = num('BADGE_SIZE'); const outset = num('BADGE_OUTSET'); const room = num('EDGE_ROOM');
  assert.ok(target >= 48);
  const reach = target / 2 - (badge / 2 - outset);
  assert.ok(reach > room, 'the target reaches past the photo');
  // The wrapper is padded by the full reach, so the whole target sits inside it.
  assert.match(avatar, /wrap: \{[^}]*paddingRight: REACH, paddingBottom: REACH/);
  assert.match(avatar, /target: \{ position: 'absolute', right: 0, bottom: 0, width: TARGET, height: TARGET/);
  // The narrowest card gap beside a photo is 11 dp (Account details); the target
  // must stop before the text column.
  assert.ok(reach <= room + 11, `target reach ${reach} dp crosses into the text column`);
});

test('the badge has a spoken label in English and Filipino', () => {
  const avatar = code('components/Avatar.js');
  assert.match(avatar, /accessibilityRole="button"/);
  assert.match(avatar, /t\('changePhotoFor', \{ name \}\) : t\('changeProfilePhoto'\)/);
  for (const key of ['changePhotoFor', 'changeProfilePhoto', 'chooseFromGallery', 'takePhoto', 'removePhoto', 'cancel']) {
    assert.ok(translations.en[key] && translations.fil[key], key);
  }
  assert.equal(translations.en.changeProfilePhoto, 'Change profile photo');
  assert.equal(translations.en.chooseFromGallery, 'Choose from gallery');
});

test('only screens that may change a photo pass onChangePress', () => {
  const files = [...sourceFiles('screens'), ...sourceFiles('components')];
  const editable = files.filter((file) => /<Avatar\b[^>]*onChangePress=/.test(read(file))).sort();
  assert.deepEqual(editable, [
    'components/SettingsParts.js', // own photo: Official, Responder and Guardian Settings
    'screens/guardian/ProfileScreen.js', // Recipient photo, after representative consent
    'screens/official/ProfileScreen.js', // Recipient photo, after consent
    'screens/official/UserDetailsScreen.js', // official managing an account
  ].map((file) => path.normalize(file)));
  // Read-only views stay plain photos.
  assert.doesNotMatch(read('screens/responder/ProfileScreen.js'), /onChangePress/);
});

test('the photo choices open as a bottom sheet with icons; Recipient photos keep no Remove option', () => {
  const photos = code('utils/photos.js');
  assert.match(photos, /text: t\('takePhoto'\), icon: 'camera'/);
  assert.match(photos, /text: t\('chooseFromGallery'\), icon: 'images'/);
  assert.match(photos, /hasPhoto && allowRemove \? \[\{ text: t\('removePhoto'\), icon: 'trash-alt', style: 'destructive'/);
  assert.match(photos, /layout: 'sheet'/);
  // Consent still comes first for Recipients, and removal stays off.
  assert.match(photos, /openPicker = \(\) => changePhoto\(\{\s*title, hasPhoto, allowRemove: false, t, consent,/);
  assert.match(code('components/dialogs/DialogHost.js'), /dialog\.layout === 'sheet'[\s\S]*<ChoiceSheet/);
});

test('sheet dialogs keep their layout and icons; rows follow the given order with Cancel last', async () => {
  const { AppAlert, subscribeDialogs, sheetChoices, dismissDialog, resetDialogsForTests } = await load();
  resetDialogsForTests();
  let current = null; let cancelled = 0;
  subscribeDialogs((dialog) => { current = dialog; });
  const cancel = { text: 'Cancel', style: 'cancel', onPress: () => { cancelled += 1; } };
  const buttons = [{ text: 'Take photo', icon: 'camera' }, cancel, { text: 'Remove photo', icon: 'trash-alt', style: 'destructive' }];
  AppAlert.alert('Your photo', undefined, buttons, { layout: 'sheet', cancelable: true });
  assert.equal(current.layout, 'sheet');
  assert.equal(current.buttons[0].icon, 'camera');
  const { options, cancel: shownCancel } = sheetChoices(current.buttons);
  assert.deepEqual(options.map((o) => [o.button.text, o.danger]), [['Take photo', false], ['Remove photo', true]]);
  assert.equal(shownCancel, cancel);
  assert.equal(dismissDialog(current), true, 'backdrop, close and Android back act as Cancel');
  assert.equal(cancelled, 1);
  AppAlert.alert('Odd', undefined, [], { layout: 'bogus' });
  assert.equal(current.layout, 'actions', 'unknown layouts fall back to the dialog');
  resetDialogsForTests();
});

function load() { return loadDialogs(); }
