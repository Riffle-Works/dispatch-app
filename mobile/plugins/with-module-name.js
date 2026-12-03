// The app's Xcode target is named after the app, "Dispatch", which is also
// Apple's libdispatch module. With Xcode's explicit modules that is a module
// cycle (Dispatch -> Expo -> CoreFoundation -> Dispatch) and the build fails,
// so the app target's Swift module gets its own name. Only the app's
// project is touched; the Pods keep theirs. Expo finds its generated module
// list by that module name, so Info.plist says it too.
const { withInfoPlist, withXcodeProject } = require('expo/config-plugins');

/** Sets PRODUCT_MODULE_NAME on every build configuration of the app. */
function withModuleName(config, moduleName = 'DispatchApp') {
  const named = withInfoPlist(config, (mod) => {
    mod.modResults.ExpoModulesProviderModuleName = moduleName;
    return mod;
  });
  return withXcodeProject(named, (mod) => {
    const configurations = mod.modResults.pbxXCBuildConfigurationSection();
    for (const entry of Object.values(configurations)) {
      const settings = entry?.buildSettings;
      if (settings !== undefined && settings.PRODUCT_NAME !== undefined)
        settings.PRODUCT_MODULE_NAME = moduleName;
    }
    return mod;
  });
}

module.exports = withModuleName;
