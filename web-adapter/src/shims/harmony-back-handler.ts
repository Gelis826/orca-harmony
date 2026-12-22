import { registerHarmonyBackHandler } from './harmony-back-claim'

export type BackPressEventName = 'hardwareBackPress'

export interface NativeEventSubscription {
  remove: () => void
}

type BackPressHandler = () => boolean | null | undefined

const handlerSubscriptions = new Map<BackPressHandler, () => void>()

/**
 * HarmonyOS shim for React Native's `BackHandler`.
 * Routes `hardwareBackPress` listeners into `harmony-back-claim` at `'default-pop'` priority
 * (so modals, sheets, and drawers at `'top'` always dismiss first) and eliminates RN Web's
 * `BackHandler is not supported on web` console errors.
 */
export const BackHandler = {
  exitApp(): void {
    // System back handles app exit naturally when no Back claims are active.
  },

  addEventListener(
    eventName: BackPressEventName | string,
    handler: BackPressHandler
  ): NativeEventSubscription {
    if (eventName !== 'hardwareBackPress' || typeof handler !== 'function') {
      return { remove: () => {} }
    }
    const existing = handlerSubscriptions.get(handler)
    if (existing) {
      existing()
    }
    const unregister = registerHarmonyBackHandler(() => Boolean(handler()), 'default-pop')
    handlerSubscriptions.set(handler, unregister)
    return {
      remove: () => {
        unregister()
        if (handlerSubscriptions.get(handler) === unregister) {
          handlerSubscriptions.delete(handler)
        }
      }
    }
  },

  removeEventListener(
    eventName: BackPressEventName | string,
    handler: BackPressHandler
  ): void {
    if (eventName !== 'hardwareBackPress') {
      return
    }
    const unregister = handlerSubscriptions.get(handler)
    if (unregister) {
      unregister()
      handlerSubscriptions.delete(handler)
    }
  }
}

export default BackHandler
