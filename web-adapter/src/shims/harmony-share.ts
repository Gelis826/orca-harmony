import { invokeHarmonyAsync, isRunningInHarmonyOS } from '../bridge/harmony-bridge-client'

export interface ShareContent {
  title?: string
  message?: string
  url?: string
}

export interface ShareAction {
  action: 'sharedAction' | 'dismissedAction'
  activityType?: string | null
}

/**
 * HarmonyOS shim for React Native's `Share` (`react-native-web/dist/exports/Share`).
 *
 * Delegates text/URL sharing to HarmonyOS `@kit.ShareKit` (`media.shareText`) when running
 * inside ArkWeb, falling back to `navigator.share` in desktop browsers or rejecting cleanly
 * so callers' clipboard fallback continues to work.
 */
export const Share = {
  sharedAction: 'sharedAction' as const,
  dismissedAction: 'dismissedAction' as const,

  async share(content: ShareContent, _options?: Record<string, unknown>): Promise<ShareAction> {
    if (!content || (typeof content.message !== 'string' && typeof content.url !== 'string')) {
      throw new Error('At least one of URL and message is required')
    }
    if (isRunningInHarmonyOS()) {
      const res = await invokeHarmonyAsync('media.shareText', {
        title: content.title,
        text: content.message,
        url: content.url
      })
      if (!res.ok) {
        throw new Error('HarmonyOS system share failed')
      }
      return { action: Share.sharedAction }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({
        title: content.title,
        text: content.message,
        url: content.url
      })
      return { action: Share.sharedAction }
    }
    throw new Error('Share is not supported in this browser')
  }
}

export default Share
