const staticConfig = require('./app.json').expo;

module.exports = ({ config }) => {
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
  };
};
