const staticConfig = require('./app.json').expo;

module.exports = ({ config }) => {
  const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY;
  if (process.env.EAS_BUILD === 'true' && process.env.EAS_BUILD_PLATFORM === 'android' && !androidMapsKey) {
    throw new Error('Set the restricted GOOGLE_MAPS_ANDROID_API_KEY EAS environment variable before building the Android binary.');
  }

  const plugins = [...(staticConfig.plugins || [])];
  if (androidMapsKey) {
    plugins.push(['react-native-maps', { androidGoogleMapsApiKey: androidMapsKey }]);
  }

  return {
    ...config,
    ...staticConfig,
    android: {
      ...staticConfig.android,
      // Preserve the existing EAS Firebase service-file injection.
      ...(process.env.GOOGLE_SERVICES_JSON
        ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
        : {}),
    },
    plugins,
  };
};
