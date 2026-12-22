import { getNativeHarmonyBridge } from '../bridge/harmony-bridge-client'

export async function preventAutoHideAsync(): Promise<boolean> {
  return true
}

export async function hideAsync(): Promise<boolean> {
  const bridge = getNativeHarmonyBridge()
  if (bridge && typeof bridge.hideSplashScreen === 'function') {
    try {
      bridge.hideSplashScreen()
    } catch {
      // Best-effort splash dismiss
    }
  }
  return true
}

export function setOptions(_options: { duration?: number; fade?: boolean }): void {}
