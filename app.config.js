// Store builds (eas.json `production`, STORE_BUILD=1) ship without call-log
// sync: Google Play restricts READ_CALL_LOG, so the permission is stripped
// from the merged manifest (the call-log module declares it too) and the app
// is told not to use the feature. Sideloaded APKs keep it.
const fs = require('fs')
const path = require('path')
const { withAndroidManifest, withAppBuildGradle, withDangerousMod, withGradleProperties } = require('expo/config-plugins')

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

// Release builds are shrunk and obfuscated by R8 (expo-build-properties in
// app.json). Google Play also scores how well the code is optimised, and the
// default rules file switches R8's optimisation off, so use the optimising one.
function withR8Optimize(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = cfg.modResults.contents.replace(
      'getDefaultProguardFile("proguard-android.txt")',
      'getDefaultProguardFile("proguard-android-optimize.txt")',
    )
    return cfg
  })
}

// R8 runs out of Metaspace on this app with the template's 2 GB / 512 MB
// Gradle heap, and `expo prebuild` rewrites gradle.properties, so the larger
// limits live here rather than in the generated android/ folder.
const GRADLE_JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=1024m'

function withGradleMemory(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults
    const existing = props.find((p) => p.type === 'property' && p.key === 'org.gradle.jvmargs')
    if (existing) existing.value = GRADLE_JVM_ARGS
    else props.push({ type: 'property', key: 'org.gradle.jvmargs', value: GRADLE_JVM_ARGS })
    return cfg
  })
}

// Release builds drop resources no code refers to. The message tone is only
// looked up by name at run time, so it has to be kept by hand or it is silent.
function withKeptSounds(config) {
  return withDangerousMod(config, ['android', (cfg) => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, 'app/src/main/res/raw')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'keep.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources xmlns:tools="http://schemas.android.com/tools" tools:keep="@raw/message_tone" />
`)
    return cfg
  }])
}

module.exports = ({ config }) => withKeptSounds(withGradleMemory(withR8Optimize(withOptionalFeatures(baseConfig(config)))))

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
