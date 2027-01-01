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

interface ReduceMotionEntry {
  media: MediaQueryList
  wrapped: (e: MediaQueryListEvent) => void
}

const reduceMotionListeners = new Map<AccessibilityListener, ReduceMotionEntry>()
let cachedReducedMotionMedia: MediaQueryList | null = null
let cachedMediaWindow: Window | null = null
let cachedMatchMediaFn: typeof window.matchMedia | null = null

function getReducedMotionMedia(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    cachedReducedMotionMedia = null
    cachedMediaWindow = null
    cachedMatchMediaFn = null
    return null
  }
  if (
    cachedMediaWindow === window &&
    cachedMatchMediaFn === window.matchMedia &&
    cachedReducedMotionMedia !== null
  ) {
    return cachedReducedMotionMedia
  }
  try {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    cachedMediaWindow = window
    cachedMatchMediaFn = window.matchMedia
    cachedReducedMotionMedia = media
    return media
  } catch {
    cachedReducedMotionMedia = null
    cachedMediaWindow = null
    cachedMatchMediaFn = null
    return null
  }
}

function detachReduceMotionEntry(handler: AccessibilityListener, entry: ReduceMotionEntry): void {
  if (reduceMotionListeners.get(handler) !== entry) {
    return
  }
  reduceMotionListeners.delete(handler)
  if (typeof entry.media.removeEventListener === 'function') {
    entry.media.removeEventListener('change', entry.wrapped)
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
        const existing = reduceMotionListeners.get(handler)
        if (existing) {
          detachReduceMotionEntry(handler, existing)
        }
        const wrapped = (event: MediaQueryListEvent) => handler(event.matches)
        const entry: ReduceMotionEntry = { media, wrapped }
        reduceMotionListeners.set(handler, entry)
        if (typeof media.addEventListener === 'function') {
          media.addEventListener('change', wrapped)
        }
        return {
          remove: () => {
            detachReduceMotionEntry(handler, entry)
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
      const entry = reduceMotionListeners.get(handler)
      if (entry) {
        detachReduceMotionEntry(handler, entry)
      }
    }
  }
}

export default AccessibilityInfo
