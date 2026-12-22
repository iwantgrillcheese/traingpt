const { withEntitlementsPlist } = require('expo/config-plugins');

// The app only schedules local reminders. Revisit this if remote push is added.
module.exports = function withLocalReminders(config) {
  return withEntitlementsPlist(config, (mod) => {
    delete mod.modResults['aps-environment'];
    return mod;
  });
};
