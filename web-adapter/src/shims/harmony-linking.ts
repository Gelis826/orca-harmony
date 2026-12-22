import * as ExpoLinking from './expo-linking'
import type { URLListener } from './expo-linking'

const listenerSubscriptions = new Map<URLListener, () => void>()

/**
 * HarmonyOS shim for React Native's `Linking` (`react-native-web/dist/exports/Linking`).
 *
 * Bridges `Linking.openURL`, `Linking.openSettings`, `Linking.canOpenURL`,
 * `Linking.getInitialURL`, and `Linking.addEventListener('url', ...)` to `expo-linking.ts`
 * so native-style imports from `'react-native'` (Settings, About, Pair Scan camera settings,
 * Notification settings, Pair deep-link fallback) work identically to Android/iOS.
 */
export const Linking = {
  openURL(url: string): Promise<boolean> {
    return ExpoLinking.openURL(url)
  },

  openSettings(): Promise<void> {
    return ExpoLinking.openSettings()
  },

  canOpenURL(url: string): Promise<boolean> {
    return ExpoLinking.canOpenURL(url)
  },

  getInitialURL(): Promise<string | null> {
    return ExpoLinking.getInitialURL()
  },

  sendIntent(action: string, extras?: unknown[]): Promise<void> {
    return ExpoLinking.sendIntent(action, extras)
  },

  addEventListener(type: 'url' | string, listener: URLListener): { remove: () => void } {
    if (type !== 'url' || typeof listener !== 'function') {
      return { remove: () => {} }
    }
    const existing = listenerSubscriptions.get(listener)
    if (existing) {
      existing()
    }
    const sub = ExpoLinking.addEventListener('url', listener)
    const remove = () => {
      sub.remove()
      if (listenerSubscriptions.get(listener) === remove) {
        listenerSubscriptions.delete(listener)
      }
    }
    listenerSubscriptions.set(listener, remove)
    return { remove }
  },

  removeEventListener(type: 'url' | string, listener: URLListener): void {
    if (type !== 'url') {
      return
    }
    const remove = listenerSubscriptions.get(listener)
    if (remove) {
      remove()
    }
  }
}

export default Linking
