/**
 * HarmonyOS shim for React Native's `AccessibilityInfo` (`react-native-web/dist/exports/AccessibilityInfo`).
 *
 * Replaces `react-native-web`'s default `isScreenReaderEnabled()` (which unconditionally resolves
 * to `true` on web and mis-triggers screen-reader-only announcement paths) with `false` while
 * preserving `prefers-reduced-motion` observation and event-listener contracts.
 */

type AccessibilityEventName =
  | 'change'
  | 'reduceMotionChanged'
  | 'screenReaderChanged'
  | 'boldTextChanged'
  | 'grayscaleChanged'
  | 'invertColorsChanged'
  | 'reduceTransparencyChanged'
  | 'announcementFinished'

type AccessibilityListener = (...args: unknown[]) => void

const reduceMotionListeners = new Map<AccessibilityListener, (e: MediaQueryListEvent) => void>()

function getReducedMotionMedia(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)')
  } catch {
    return null
  }
}

export const AccessibilityInfo = {
  isScreenReaderEnabled(): Promise<boolean> {
    return Promise.resolve(false)
  },

  isReduceMotionEnabled(): Promise<boolean> {
    const media = getReducedMotionMedia()
    return Promise.resolve(media ? media.matches : false)
  },

  isBoldTextEnabled(): Promise<boolean> {
    return Promise.resolve(false)
  },

  isGrayscaleEnabled(): Promise<boolean> {
    return Promise.resolve(false)
  },

  isInvertColorsEnabled(): Promise<boolean> {
    return Promise.resolve(false)
  },

  isReduceTransparencyEnabled(): Promise<boolean> {
    return Promise.resolve(false)
  },

  getRecommendedTimeoutMillis(originalTimeout: number): Promise<number> {
    return Promise.resolve(originalTimeout)
  },

  announceForAccessibility(_announcement: string): void {
    // No-op when screen reader is inactive.
  },

  announceForAccessibilityWithOptions(
    _announcement: string,
    _options?: { queue?: boolean }
  ): void {
    // No-op when screen reader is inactive.
  },

  setAccessibilityFocus(_reactTag: number): void {
    // No-op on web.
  },

  addEventListener(
    eventName: AccessibilityEventName | string,
    handler: AccessibilityListener
  ): { remove: () => void } {
    if (eventName === 'reduceMotionChanged') {
      const media = getReducedMotionMedia()
      if (media && typeof handler === 'function') {
        const wrapped = (event: MediaQueryListEvent) => handler(event.matches)
        reduceMotionListeners.set(handler, wrapped)
        if (typeof media.addEventListener === 'function') {
          media.addEventListener('change', wrapped)
        }
        return {
          remove: () => {
            const stored = reduceMotionListeners.get(handler)
            if (stored) {
              reduceMotionListeners.delete(handler)
              if (typeof media.removeEventListener === 'function') {
                media.removeEventListener('change', stored)
              }
            }
          }
        }
      }
    }
    return { remove: () => {} }
  },

  removeEventListener(
    eventName: AccessibilityEventName | string,
    handler: AccessibilityListener
  ): void {
    if (eventName === 'reduceMotionChanged') {
      const media = getReducedMotionMedia()
      const stored = reduceMotionListeners.get(handler)
      if (media && stored) {
        reduceMotionListeners.delete(handler)
        if (typeof media.removeEventListener === 'function') {
          media.removeEventListener('change', stored)
        }
      }
    }
  }
}

export default AccessibilityInfo
