import { getHarmonyInitialState } from '../bridge/harmony-bridge-client'

const Constants = {
  get expoConfig() {
    const state = getHarmonyInitialState()
    return {
      name: 'Orcea',
      slug: 'orca-mobile',
      version: state.appVersion,
      scheme: 'orca',
      android: {
        package: 'dev.orca.app',
        versionCode: Number(state.buildNumber) || 45
      },
      ios: {
        bundleIdentifier: 'com.stably.orca.mobile',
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
