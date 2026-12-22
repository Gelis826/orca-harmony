import AsyncStorage from './async-storage'
import { useSyncExternalStore } from 'react'
import { applyMobileColorScheme, type MobileColorScheme } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import {
  getHarmonyInitialState,
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'

export type MobileAppearancePreference = 'system' | 'light' | 'dark'

export const APPEARANCE_STORAGE_KEY = 'orca:appearance'

function isAppearancePreference(value: unknown): value is MobileAppearancePreference {
  return value === 'system' || value === 'light' || value === 'dark'
}

function readStoredPreferenceSync(): MobileAppearancePreference | null {
  try {
    const bridge = getNativeHarmonyBridge()
    if (bridge) {
      const raw = bridge.kvGetSync(APPEARANCE_STORAGE_KEY)
      return isAppearancePreference(raw) ? raw : null
    }
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(`orca_kv::${APPEARANCE_STORAGE_KEY}`)
      return isAppearancePreference(raw) ? raw : null
    }
  } catch {
    // Ignore sync read errors
  }
  return null
}

function readInitialSystemScheme(): MobileColorScheme {
  const bridge = getNativeHarmonyBridge()
  if (bridge) {
    return getHarmonyInitialState().colorScheme === 'light' ? 'light' : 'dark'
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }
  return 'dark'
}

let systemScheme: MobileColorScheme = readInitialSystemScheme()
let preference: MobileAppearancePreference = readStoredPreferenceSync() ?? 'system'
let chosenThisLaunch = false
let started: Promise<void> | null = null
const preferenceListeners = new Set<() => void>()

function resolveEffectiveScheme(pref: MobileAppearancePreference): MobileColorScheme {
  return pref === 'system' ? systemScheme : pref
}

function syncNativeColorMode(pref: MobileAppearancePreference): void {
  const bridge = getNativeHarmonyBridge()
  if (!bridge || typeof bridge.setAppColorScheme !== 'function') {
    return
  }
  try {
    bridge.setAppColorScheme(pref)
  } catch {
    // Ignore native color mode errors
  }
}

function applyResolvedScheme(): void {
  applyMobileColorScheme(resolveEffectiveScheme(preference))
}

function notifyPreferenceListeners(): void {
  for (const listener of [...preferenceListeners]) {
    try {
      listener()
    } catch {
      // Ignore listener errors
    }
  }
}

function adoptPreference(next: MobileAppearancePreference, syncNative = true): void {
  preference = next
  applyResolvedScheme()
  if (syncNative) {
    syncNativeColorMode(next)
  }
  notifyPreferenceListeners()
}

export function startMobileAppearance(prefetchedStored?: Promise<string | null>): Promise<void> {
  if (started !== null) {
    return started
  }

  // Apply synchronously resolved preference right away so the very first frame matches saved theme.
  adoptPreference(preference, true)

  // Listen for HarmonyOS system theme updates (triggered when device switches light/dark or returns to system).
  subscribeHarmonyEvent('colorSchemeChange', ({ colorScheme }) => {
    const nextSystem: MobileColorScheme = colorScheme === 'light' ? 'light' : 'dark'
    systemScheme = nextSystem
    if (preference === 'system') {
      applyResolvedScheme()
    }
  })

  // Browser preview fallback
  if (
    !getNativeHarmonyBridge() &&
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    const media = window.matchMedia('(prefers-color-scheme: light)')
    const onMediaChange = (event: MediaQueryListEvent) => {
      systemScheme = event.matches ? 'light' : 'dark'
      if (preference === 'system') {
        applyResolvedScheme()
      }
    }
    media.addEventListener?.('change', onMediaChange)
  }

  const run: Promise<void> = (prefetchedStored ?? AsyncStorage.getItem(APPEARANCE_STORAGE_KEY))
    .then((stored: string | null) => {
      if (!chosenThisLaunch && isAppearancePreference(stored) && stored !== preference) {
        adoptPreference(stored, true)
      }
    })
    .catch(() => undefined)
  started = run

  return run
}

export function setMobileAppearancePreference(next: MobileAppearancePreference): Promise<void> {
  if (!isAppearancePreference(next)) {
    return Promise.resolve()
  }
  chosenThisLaunch = true
  adoptPreference(next, true)
  return AsyncStorage.setItem(APPEARANCE_STORAGE_KEY, next)
}

function subscribePreference(listener: () => void): () => void {
  preferenceListeners.add(listener)
  return () => {
    preferenceListeners.delete(listener)
  }
}

export function useMobileAppearancePreference(): MobileAppearancePreference {
  return useSyncExternalStore(subscribePreference, () => preference, () => preference)
}

export function __resetAppearanceForTests(initialSystem: MobileColorScheme = 'dark'): void {
  systemScheme = initialSystem
  preference = 'system'
  chosenThisLaunch = false
  started = null
  preferenceListeners.clear()
}
