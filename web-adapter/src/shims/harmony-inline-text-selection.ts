import { Platform } from 'react-native'
import { isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

/**
 * HarmonyOS override for `src/platform/text-selection/inline-text-selection`.
 *
 * Matches upstream's Android touch-screen policy: disables raw inline double-tap/flick text
 * selection on HarmonyOS ArkWeb so scrolling and long-pressing messages never summon colliding
 * browser selection handles or floating toolbars (long-press Copy / Select actions remain active).
 */
function isHarmonyRuntime(): boolean {
  if (isRunningInHarmonyOS()) {
    return true
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  return /OpenHarmony|HarmonyOS/i.test(ua)
}

export function inlineTextSelectionAllowed(os: string): boolean {
  return os !== 'android' && os !== 'harmony'
}

export const INLINE_TEXT_SELECTION = inlineTextSelectionAllowed(
  isHarmonyRuntime() ? 'harmony' : Platform.OS
)
