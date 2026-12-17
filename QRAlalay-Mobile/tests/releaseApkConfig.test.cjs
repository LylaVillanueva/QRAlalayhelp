const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('only release-apk uses device ABIs and package name/signing profile remain inherited', () => {
  const root = path.join(__dirname, '..');
  const eas = JSON.parse(fs.readFileSync(path.join(root, 'eas.json'), 'utf8'));
  const configFactory = require(path.join(root, 'app.config.js'));
  const originalVariant = process.env.APP_VARIANT;
  try {
    process.env.APP_VARIANT = 'release-apk';
    const release = configFactory({ config: {} });
    assert.ok(release.plugins.includes('./plugins/withReleaseApkArchitectures'));
    process.env.APP_VARIANT = '';
    const production = configFactory({ config: {} });
    assert.ok(!production.plugins.includes('./plugins/withReleaseApkArchitectures'));
  } finally {
    if (originalVariant === undefined) delete process.env.APP_VARIANT;
    else process.env.APP_VARIANT = originalVariant;
  }
  assert.equal(eas.build['release-apk'].extends, 'production');
  assert.equal(eas.build['release-apk'].android.buildType, 'apk');
  assert.equal(eas.build['release-apk'].env.APP_VARIANT, 'release-apk');
  assert.equal(eas.build.production.android.buildType, 'app-bundle');
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  assert.equal(app.android.package, 'app.qralalay.mobile');
});

test('ABI config plugin keeps 32-bit and 64-bit physical-device builds', () => {
  const plugin = fs.readFileSync(path.join(__dirname, '../plugins/withReleaseApkArchitectures.js'), 'utf8');
  assert.match(plugin, /reactNativeArchitectures/);
  assert.match(plugin, /armeabi-v7a,arm64-v8a/);
  assert.doesNotMatch(plugin, /x86_64/);
});
