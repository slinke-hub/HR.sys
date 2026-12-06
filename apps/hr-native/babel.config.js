module.exports = function (api) {
  api.cache(true);
  return {
    presets: ['babel-preset-expo'],
    // Expo Router is enabled by the app entry and config plugin in SDK 58.
  };
};
