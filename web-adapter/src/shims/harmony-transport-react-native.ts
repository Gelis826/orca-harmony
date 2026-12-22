/**
 * Scoped `react-native` entry used exclusively by whitelisted upstream transport, pairing,
 * relay credential, device-key, and network-revival modules so they see HarmonyOS as a
 * native mobile runtime (`Platform.OS === 'harmony'`) while keeping `AppState` bridged to
 * HarmonyOS lifecycle events and preserving all other `react-native-web` exports.
 */
export * from 'react-native-web'
export { AppState } from './harmony-app-state'
export { Platform } from './harmony-transport-platform'
