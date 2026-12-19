const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { english } = require('./english.cjs');
const read = (file) => english(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'));
const start = read('screens/auth/StartScreen.js');
const login = read('screens/auth/LoginScreen.js');

test('the welcome screen has no email field and no emergency shortcut', () => {
  assert.doesNotMatch(start, /AppTextInput|<TextInput/);
  assert.doesNotMatch(start, /PublicEmergencyHelp/);
});

test('Continue opens the sign-in screen without requesting a code', () => {
  const loginRender = start.match(/<LoginPortal[\s\S]*?\/>/);
  assert.ok(loginRender, 'StartScreen renders LoginPortal');
  assert.doesNotMatch(loginRender[0], /autoSend|initialEmail/);
  assert.doesNotMatch(start, /sendOtp/);
  assert.match(start, /onPress=\{\(\) => setView\('login'\)\}/);
});

test('the code step never shows an editable email field again', () => {
  const otpBranch = login.slice(login.indexOf(') : otpSent ? ('), login.indexOf(') : (', login.indexOf(') : otpSent ? (') + 10));
  assert.ok(otpBranch.length > 0);
  assert.doesNotMatch(otpBranch, /onChangeText=\{setEmail\}/);
  assert.match(otpBranch, /maskEmail\(identifier\)/);
  assert.match(otpBranch, /Resend code/);
  assert.match(otpBranch, /Change email/);
});
