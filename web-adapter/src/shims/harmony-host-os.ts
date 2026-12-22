import type { HostOs } from '../../../orca-upstream/mobile/src/platform/host-os'
import { isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

/**
 * HarmonyOS override for `src/platform/host-os`.
 *
 * HarmonyOS NEXT ArkWeb's User-Agent identifies as `OpenHarmony` / `HarmonyOS` rather than
 * `Android`. Returning `'android'` activates upstream's mobile touch/IME behaviors (soft-keyboard
 * close-blur, terminal live-input keyboard reopen & hardware key chords, arrow-key retention).
 */
export function hostOs(): HostOs {
  if (isRunningInHarmonyOS()) {
    return 'android'
  }
  const agent = globalThis.navigator?.userAgent ?? ''
  if (/OpenHarmony|HarmonyOS/i.test(agent)) {
    return 'android'
  }
  if (/iP(ad|hone|od)/.test(agent)) {
    return 'ios'
  }
  if (globalThis.navigator?.platform === 'MacIntel' && globalThis.navigator.maxTouchPoints > 1) {
    return 'ios'
  }
  if (agent.includes('Android')) {
    return 'android'
  }
  return agent.includes('Macintosh') ? 'macos' : 'web'
}
