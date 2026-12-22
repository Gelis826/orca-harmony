import { isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

/**
 * HarmonyOS override for `src/platform/text-input/live-input-composing-range`.
 *
 * Treats HarmonyOS NEXT ArkWeb (`OpenHarmony` / `HarmonyOS` or active HarmonyOS bridge)
 * identically to Android WebView so terminal hidden-field caret-at-0 repairs and Latin/IME
 * composition commit handling stay active.
 */
export function isAndroidUserAgent(): boolean {
  if (isRunningInHarmonyOS()) {
    return true
  }
  const ua = globalThis.navigator?.userAgent ?? ''
  return /Android|OpenHarmony|HarmonyOS/i.test(ua)
}

export function reportedLiveInputComposing(isComposing: boolean | undefined): boolean | undefined {
  if (isComposing === true && isAndroidUserAgent()) {
    return undefined
  }
  return isComposing
}
