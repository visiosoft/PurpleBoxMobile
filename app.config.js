// Store builds (eas.json `production`, STORE_BUILD=1) ship without call-log
// sync: Google Play restricts READ_CALL_LOG, so the permission is stripped
// from the merged manifest (the call-log module declares it too) and the app
// is told not to use the feature. Sideloaded APKs keep it.
const { withAndroidManifest } = require('expo/config-plugins')

const STORE_BUILD = process.env.STORE_BUILD === '1'
const CALL_LOG = 'android.permission.READ_CALL_LOG'

// The app is locked to portrait (app.json `orientation`), which makes Android
// treat a portrait screen as required hardware — Google Play then hides the
// app from tablets, Chromebooks and XR headsets. Declaring the feature
// optional keeps the portrait lock but lets every device install it.
const OPTIONAL_FEATURES = ['android.hardware.screen.portrait']

function withOptionalFeatures(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest
    const features = (manifest['uses-feature'] ??= [])
    for (const name of OPTIONAL_FEATURES) {
      const existing = features.find((f) => f.$['android:name'] === name)
      if (existing) existing.$['android:required'] = 'false'
      else features.push({ $: { 'android:name': name, 'android:required': 'false' } })
    }
    return cfg
  })
}

module.exports = ({ config }) => withOptionalFeatures(baseConfig(config))

function baseConfig(config) {
  if (!STORE_BUILD) return { ...config, extra: { ...config.extra, callSync: true } }
  return {
    ...config,
    android: {
      ...config.android,
      permissions: config.android.permissions.filter((p) => p !== CALL_LOG),
      blockedPermissions: [...(config.android.blockedPermissions ?? []), CALL_LOG],
    },
    extra: { ...config.extra, callSync: false },
  }
}
