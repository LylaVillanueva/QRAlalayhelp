const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const home = fs.readFileSync(path.join(__dirname, '../src/pages/HomePage.jsx'), 'utf8');
const actions = fs.readFileSync(path.join(__dirname, '../src/components/CallActions.jsx'), 'utf8');
const translations = fs.readFileSync(path.join(__dirname, '../src/i18n.jsx'), 'utf8');

test('barangay contact lookup errors are distinguished from unconfigured contacts and keep 911 available', () => {
  assert.match(home, /setBarangayContacts\(\[\]\);\s*setContactLoadFailed\(true\)/);
  assert.match(actions, /contactLoadFailed\s*\?\s*t\('barangayContactLoadError'\)\s*:\s*t\('noBarangayContact'\)/);
  assert.match(actions, /href="tel:911"/);
  assert.match(translations, /barangayContactLoadError:/);
  assert.match(translations, /noBarangayContact:/);
});
