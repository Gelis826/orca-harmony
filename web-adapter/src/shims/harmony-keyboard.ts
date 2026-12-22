import {
  currentSoftKeyboardHeight,
  subscribeSoftKeyboard
} from './harmony-keyboard-occlusion'

export type KeyboardEventName =
  | 'keyboardWillShow'
  | 'keyboardDidShow'
  | 'keyboardWillHide'
  | 'keyboardDidHide'
  | 'keyboardWillChangeFrame'
  | 'keyboardDidChangeFrame'

export interface KeyboardMetrics {
  screenX: number
  screenY: number
  width: number
  height: number
}

export interface KeyboardEvent {
  duration: number
  easing: string
  endCoordinates: KeyboardMetrics
}

type KeyboardListener = (event: KeyboardEvent) => void

const listeners = new Map<KeyboardEventName, Set<KeyboardListener>>()
let softKeyboardUnsub: (() => void) | null = null

function buildMetrics(height: number): KeyboardMetrics {
  const width = typeof window !== 'undefined' ? window.innerWidth : 390
  const winHeight = typeof window !== 'undefined' ? window.innerHeight : 844
  const clamped = Math.max(0, height)
  return {
    screenX: 0,
    screenY: Math.max(0, winHeight - clamped),
    width,
    height: clamped
  }
}

function emitEvent(name: KeyboardEventName, height: number, duration: number): void {
  const set = listeners.get(name)
  if (!set || set.size === 0) {
    return
  }
  const event: KeyboardEvent = {
    duration,
    easing: 'keyboard',
    endCoordinates: buildMetrics(height)
  }
  for (const fn of [...set]) {
    try {
      fn(event)
    } catch (error) {
      console.warn(`[harmony-keyboard] listener error for ${name}`, error)
    }
  }
}

function ensureSoftKeyboardSubscription(): void {
  if (softKeyboardUnsub) {
    return
  }
  softKeyboardUnsub = subscribeSoftKeyboard(
    (height, duration) => {
      emitEvent('keyboardWillShow', height, duration)
      emitEvent('keyboardDidShow', height, duration)
      emitEvent('keyboardWillChangeFrame', height, duration)
      emitEvent('keyboardDidChangeFrame', height, duration)
    },
    (duration) => {
      emitEvent('keyboardWillHide', 0, duration)
      emitEvent('keyboardDidHide', 0, duration)
      emitEvent('keyboardWillChangeFrame', 0, duration)
      emitEvent('keyboardDidChangeFrame', 0, duration)
    }
  )
}

function blurActiveElement(): void {
  if (typeof document === 'undefined') {
    return
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && typeof active.blur === 'function') {
    active.blur()
  }
}

/**
 * HarmonyOS shim for React Native's `Keyboard` (`react-native-web/dist/exports/Keyboard`).
 *
 * Bridges `keyboardDidShow` / `keyboardDidHide` / `keyboardWillShow` / `keyboardWillHide`,
 * `isVisible()`, and `metrics()` to HarmonyOS `keyboardHeightChange` events so terminal sheets
 * and drawers react immediately instead of waiting for fallback timers.
 */
export const Keyboard = {
  isVisible(): boolean {
    return currentSoftKeyboardHeight() > 0
  },

  metrics(): KeyboardMetrics | undefined {
    const height = currentSoftKeyboardHeight()
    return height > 0 ? buildMetrics(height) : undefined
  },

  dismiss(): void {
    blurActiveElement()
  },

  scheduleLayoutAnimation(): void {
    // No-op on web.
  },

  addListener(
    eventName: KeyboardEventName | string,
    handler: KeyboardListener
  ): { remove: () => void } {
    if (typeof handler !== 'function') {
      return { remove: () => {} }
    }
    ensureSoftKeyboardSubscription()
    const key = eventName as KeyboardEventName
    let set = listeners.get(key)
    if (!set) {
      set = new Set()
      listeners.set(key, set)
    }
    set.add(handler)
    return {
      remove: () => {
        set?.delete(handler)
      }
    }
  },

  removeListener(eventName: KeyboardEventName | string, handler: KeyboardListener): void {
    listeners.get(eventName as KeyboardEventName)?.delete(handler)
  },

  removeAllListeners(eventName?: KeyboardEventName | string): void {
    if (eventName) {
      listeners.delete(eventName as KeyboardEventName)
    } else {
      listeners.clear()
    }
  }
}

export function __resetHarmonyKeyboardForTests(): void {
  softKeyboardUnsub?.()
  softKeyboardUnsub = null
  listeners.clear()
}

export default Keyboard
