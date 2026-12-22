import { getHarmonyInitialState, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export type HarmonyTransportPlatformOS = 'harmony' | 'web'

/**
 * Scoped `Platform` shim injected ONLY into whitelisted upstream non-UI transport, pairing,
 * relay credential, device-key, diagnostics, and network-revival modules.
 *
 * Returns `OS: 'harmony'` when running inside HarmonyOS NEXT ArkWeb (where native AssetStore,
 * NetworkKit, and AppState bridges are active) and falls back to `'web'` in plain browser dev mode.
 *
 * UI/DOM components keep `react-native-web`'s `Platform.OS === 'web'` untouched.
 */
export const Platform = {
  get OS(): HarmonyTransportPlatformOS {
    return isRunningInHarmonyOS() ? 'harmony' : 'web'
  },
  select<T>(specifics: Partial<Record<string, T>>): T | undefined {
    const os = isRunningInHarmonyOS() ? 'harmony' : 'web'
    if (os in specifics) {
      return specifics[os]
    }
    if (os === 'harmony' && 'native' in specifics) {
      return specifics.native
    }
    if ('web' in specifics) {
      return specifics.web
    }
    return specifics.default
  },
  get Version(): string {
    return isRunningInHarmonyOS() ? getHarmonyInitialState().osVersion || 'harmony' : 'web'
  },
  constants: {} as Record<string, unknown>,
  isTesting: false,
  isTV: false
}

export default Platform
