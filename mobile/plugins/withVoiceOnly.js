// Audio calls never capture video. Remove the generic WebRTC camera declaration.
const { withInfoPlist } = require('expo/config-plugins');
module.exports = config => withInfoPlist(config, mod => {
  delete mod.modResults.NSCameraUsageDescription;
  return mod;
});
