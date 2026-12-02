// Expo's own Metro defaults; the app has no workspace to look through.
const { getDefaultConfig } = require('expo/metro-config');

module.exports = getDefaultConfig(__dirname);
