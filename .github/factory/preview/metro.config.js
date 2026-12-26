// Web preview only: phone-only modules become stand-ins. The real app never uses this file.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');
const c = getDefaultConfig(__dirname);
c.resolver.assetExts.push('wasm'); // expo-sqlite on the web
const PHONE = /^(expo-widgets|react-native-health-connect|expo-notifications|@expo\/ui)(\/|$)/;
const up = c.resolver.resolveRequest;
c.resolver.resolveRequest = (x, m, p) => (p === 'web' && PHONE.test(m) ? { type: 'sourceFile', filePath: path.join(__dirname, 'web-stub.js') } : (up ?? x.resolveRequest)(x, m, p));
module.exports = c;
