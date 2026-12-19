const { withGradleProperties } = require('expo/config-plugins');

// The direct-download APK is for physical Android devices, not emulators.
// Limiting ABIs removes unused x86 native libraries while keeping 32-bit and
// 64-bit Android device support. This plugin is loaded only for release-apk.
module.exports = function withReleaseApkArchitectures(config) {
  return withGradleProperties(config, (modConfig) => {
    const properties = modConfig.modResults.filter((item) =>
      !(item.type === 'property' && item.key === 'reactNativeArchitectures')
    );
    properties.push({ type: 'property', key: 'reactNativeArchitectures', value: 'armeabi-v7a,arm64-v8a' });
    modConfig.modResults = properties;
    return modConfig;
  });
};
