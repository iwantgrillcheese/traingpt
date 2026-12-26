// Apple requires a purpose string for the camera APIs linked by WebRTC,
// even though TrainGPT requests only microphone audio during calls.
const { withInfoPlist } = require('expo/config-plugins');
module.exports = config => withInfoPlist(config, mod => {
  mod.modResults.NSCameraUsageDescription =
    'TrainGPT uses a calling library that supports video. Pip voice calls use only your microphone and do not capture camera images.';
  return mod;
});
