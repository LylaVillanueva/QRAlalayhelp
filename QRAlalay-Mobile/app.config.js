const staticConfig = require('./app.json').expo;

const PREVIEW_TEST_PRODUCTION_REFS = new Set([
  'csiqxqxylkpdditklnaa', // legacy Project A
  'jmzpqfgbjigbxkuofaae', // production Project B
]);

function validatePreviewTestBackend() {
  const projectRef = process.env.QRALALAY_TEST_SUPABASE_PROJECT_REF;
  const urlValue = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!projectRef || !urlValue || !publishableKey) {
    throw new Error(
      'preview-test requires QRALALAY_TEST_SUPABASE_PROJECT_REF, EXPO_PUBLIC_SUPABASE_URL, and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY in the EAS development environment.'
    );
  }
  if (!/^[a-z0-9]{20}$/.test(projectRef) || PREVIEW_TEST_PRODUCTION_REFS.has(projectRef)) {
    throw new Error('preview-test requires a dedicated Supabase test project reference, not Project A or Project B.');
  }
  const isPublishableKey = publishableKey.startsWith('sb_publishable_') || (() => {
    const parts = publishableKey.split('.');
    if (parts.length !== 3) return false;
    try {
      return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'anon';
    } catch {
      return false;
    }
  })();
  if (!isPublishableKey) {
    throw new Error('preview-test requires a Supabase publishable/anon client key; service-role keys are not allowed.');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(urlValue);
  } catch {
    throw new Error('preview-test Supabase URL is invalid.');
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    parsedUrl.hostname !== `${projectRef}.supabase.co` ||
    parsedUrl.port ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw new Error('preview-test Supabase URL must match the dedicated test project reference.');
  }
}

module.exports = ({ config }) => {
  const previewTest = process.env.APP_VARIANT === 'preview-test';
  const releaseApk = process.env.APP_VARIANT === 'release-apk';
  if (previewTest) {
    if (process.env.EXPO_PUBLIC_BACKEND_MODE !== 'supabase') {
      throw new Error('preview-test requires EXPO_PUBLIC_BACKEND_MODE=supabase.');
    }
    validatePreviewTestBackend();
  }

  return {
    ...config,
    ...staticConfig,
    plugins: [
      ...(staticConfig.plugins || []),
      ...(releaseApk ? ['./plugins/withReleaseApkArchitectures'] : []),
    ],
    ...(previewTest ? { name: 'QRAlalay Test' } : {}),
    android: {
      ...staticConfig.android,
      // Give the isolated test app its own package so it cannot replace the
      // production install. Deliberately omit production FCM configuration.
      ...(previewTest ? { package: `${staticConfig.android.package}.test` } : {}),
      // Preserve the existing EAS Firebase service-file injection for the
      // existing preview and production profiles.
      ...(!previewTest && process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
  };
};
