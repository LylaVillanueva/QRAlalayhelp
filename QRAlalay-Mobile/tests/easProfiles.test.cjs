const assert = require('node:assert/strict');
const test = require('node:test');

const appConfig = require('../app.config.js');
const easConfig = require('../eas.json');

const envNames = [
  'APP_VARIANT',
  'EXPO_PUBLIC_BACKEND_MODE',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'QRALALAY_TEST_SUPABASE_PROJECT_REF',
  'GOOGLE_SERVICES_JSON',
];

function withEnvironment(values, callback) {
  const previous = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
  for (const name of envNames) delete process.env[name];
  for (const [name, value] of Object.entries(values)) process.env[name] = value;
  try {
    return callback();
  } finally {
    for (const name of envNames) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
}

const validTestEnvironment = {
  APP_VARIANT: 'preview-test',
  EXPO_PUBLIC_BACKEND_MODE: 'supabase',
  QRALALAY_TEST_SUPABASE_PROJECT_REF: 'abcdefghij1234567890',
  EXPO_PUBLIC_SUPABASE_URL: 'https://abcdefghij1234567890.supabase.co',
  EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test-only-placeholder',
};

test('preview-test fails closed if isolated Supabase configuration is missing', () => {
  assert.throws(
    () => withEnvironment({ APP_VARIANT: 'preview-test', EXPO_PUBLIC_BACKEND_MODE: 'supabase' }, () => appConfig({ config: {} })),
    /preview-test requires QRALALAY_TEST_SUPABASE_PROJECT_REF/
  );
});

test('preview-test rejects Project A, Project B, and mismatched URL references', () => {
  for (const projectRef of ['csiqxqxylkpdditklnaa', 'jmzpqfgbjigbxkuofaae']) {
    assert.throws(
      () => withEnvironment({
        ...validTestEnvironment,
        QRALALAY_TEST_SUPABASE_PROJECT_REF: projectRef,
        EXPO_PUBLIC_SUPABASE_URL: `https://${projectRef}.supabase.co`,
      }, () => appConfig({ config: {} })),
      /dedicated Supabase test project reference/
    );
  }
  assert.throws(
    () => withEnvironment({
      ...validTestEnvironment,
      EXPO_PUBLIC_SUPABASE_URL: 'https://jmzpqfgbjigbxkuofaae.supabase.co',
    }, () => appConfig({ config: {} })),
    /must match the dedicated test project reference/
  );
});

test('preview-test rejects service-role keys before they can be bundled', () => {
  const serviceRoleKey = `header.${Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url')}.signature`;
  assert.throws(
    () => withEnvironment({
      ...validTestEnvironment,
      EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY: serviceRoleKey,
    }, () => appConfig({ config: {} })),
    /service-role keys are not allowed/
  );
});

test('valid preview-test config is visually distinct and omits production Firebase injection', () => {
  const config = withEnvironment({
    ...validTestEnvironment,
    GOOGLE_SERVICES_JSON: '/path/to/production-google-services.json',
  }, () => appConfig({ config: {} }));
  assert.equal(config.name, 'QRAlalay Test');
  assert.equal(config.android.package, 'app.qralalay.mobile.test');
  assert.equal(config.android.googleServicesFile, undefined);
  assert.ok(config.plugins.includes('@maplibre/maplibre-react-native'));
});

test('preview-test and release-apk are isolated profiles without changing existing profiles', () => {
  assert.equal(easConfig.cli.requireCommit, true);
  assert.equal(easConfig.build.preview['env'].EXPO_PUBLIC_SUPABASE_URL, 'https://jmzpqfgbjigbxkuofaae.supabase.co');
  assert.equal(easConfig.build.production.android.buildType, 'app-bundle');
  assert.equal(easConfig.build['preview-test'].extends, undefined);
  assert.equal(easConfig.build['preview-test'].environment, 'development');
  assert.equal(easConfig.build['preview-test'].credentialsSource, 'remote');
  assert.equal(easConfig.build['preview-test'].android.buildType, 'apk');
  assert.equal(easConfig.build['preview-test'].env.EXPO_PUBLIC_SUPABASE_URL, undefined);
  assert.equal(easConfig.build['release-apk'].extends, 'production');
  assert.equal(easConfig.build['release-apk'].android.buildType, 'apk');
  assert.equal(easConfig.build['release-apk'].credentialsSource, 'remote');
});
