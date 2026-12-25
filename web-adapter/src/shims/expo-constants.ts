import { getHarmonyInitialState } from '../bridge/harmony-bridge-client'
import { ORCEA_BRAND } from '../brand/harmony-brand-config'

const Constants = {
  get expoConfig() {
    const state = getHarmonyInitialState()
    return {
      name: ORCEA_BRAND.appName,
      slug: 'orca-harmony',
      version: state.appVersion,
      scheme: 'orca',
      // `app/about.tsx` reads `android.versionCode` on non-iOS platforms to format `vX (build)`.
      android: {
        package: ORCEA_BRAND.bundleName,
        versionCode: Number(state.buildNumber) || 8301
      },
      ios: {
        bundleIdentifier: ORCEA_BRAND.bundleName,
        buildNumber: state.buildNumber
      }
    }
  },
  get deviceName() {
    return getHarmonyInitialState().deviceModel
  },
  get nativeAppVersion() {
    return getHarmonyInitialState().appVersion
  },
  get nativeBuildVersion() {
    return getHarmonyInitialState().buildNumber
  },
  platform: {
    harmony: true
  }
}

export default Constants
