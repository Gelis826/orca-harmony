import type { HarmonySafeAreaInsets } from '../bridge/harmony-bridge-protocol'

let homeOverlayNeedsBottomInset = false
const homeOverlayInsetListeners = new Set<(needsBottomInset: boolean) => void>()

let homeFullBleedBottom = false
const homeFullBleedListeners = new Set<(fullBleed: boolean) => void>()

let latestNativeBottomInset = 0
let latestKeyboardHeight = 0
const modalMetricsListeners = new Set<() => void>()

let visibleHarmonyModalCount = 0
const visibleModalCountListeners = new Set<(count: number) => void>()

export type HomeTabBarRenderMode = 'native-host' | 'harmony-modal-spacer' | 'web-fallback'

/**
 * Classifies how `MobileHomeTabBar` should render in HarmonyOS ArkWeb:
 * - `'native-host'`: Home's primary bottom tab bar delegates to native ArkUI `ImmersiveTabBar`
 *   and renders a transparent clearance spacer.
 * - `'harmony-modal-spacer'`: `HomeMoreSheet`'s embedded `PreviewTabBar` inside `<Modal>` never
 *   reveals the raw flat RNW Web tab bar on HarmonyOS; it renders only a clean safe-area spacer.
 * - `'web-fallback'`: Non-Harmony browser preview renders the standard Web tab bar.
 */
export function resolveHomeTabBarRenderMode(opts: {
  hasNativeBridge: boolean
  isHostBar: boolean
  insideModal: boolean
  rail?: boolean
}): HomeTabBarRenderMode {
  if (opts.hasNativeBridge && opts.insideModal) {
    return 'harmony-modal-spacer'
  }
  if (opts.hasNativeBridge && opts.isHostBar && !opts.rail) {
    return 'native-host'
  }
  return 'web-fallback'
}

export function getHomeFullBleedBottom(): boolean {
  return homeFullBleedBottom
}

export function setHomeFullBleedBottom(fullBleed: boolean): void {
  if (homeFullBleedBottom === fullBleed) {
    return
  }
  homeFullBleedBottom = fullBleed
  for (const listener of [...homeFullBleedListeners]) {
    try {
      listener(fullBleed)
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeHomeFullBleedBottom(listener: (fullBleed: boolean) => void): () => void {
  homeFullBleedListeners.add(listener)
  return () => {
    homeFullBleedListeners.delete(listener)
  }
}

export function setLatestHarmonyModalMetrics(metrics: {
  nativeBottomInset?: number
  keyboardHeight?: number
}): void {
  let changed = false
  if (
    typeof metrics.nativeBottomInset === 'number' &&
    Number.isFinite(metrics.nativeBottomInset)
  ) {
    const next = Math.max(0, metrics.nativeBottomInset)
    if (next !== latestNativeBottomInset) {
      latestNativeBottomInset = next
      changed = true
    }
  }
  if (typeof metrics.keyboardHeight === 'number' && Number.isFinite(metrics.keyboardHeight)) {
    const next = Math.max(0, metrics.keyboardHeight)
    if (next !== latestKeyboardHeight) {
      latestKeyboardHeight = next
      changed = true
    }
  }
  if (!changed) {
    return
  }
  for (const listener of [...modalMetricsListeners]) {
    try {
      listener()
    } catch {
      // Ignore listener errors
    }
  }
}

export function getLatestNativeBottomInset(): number {
  return latestNativeBottomInset
}

export function getLatestKeyboardHeight(): number {
  return latestKeyboardHeight
}

export function subscribeHarmonyModalMetrics(listener: () => void): () => void {
  modalMetricsListeners.add(listener)
  return () => {
    modalMetricsListeners.delete(listener)
  }
}

export function getVisibleHarmonyModalCount(): number {
  return visibleHarmonyModalCount
}

export function registerVisibleHarmonyModal(): () => void {
  visibleHarmonyModalCount += 1
  const current = visibleHarmonyModalCount
  for (const listener of [...visibleModalCountListeners]) {
    try {
      listener(current)
    } catch {
      // Ignore listener errors
    }
  }
  let released = false
  return () => {
    if (released) {
      return
    }
    released = true
    visibleHarmonyModalCount = Math.max(0, visibleHarmonyModalCount - 1)
    const next = visibleHarmonyModalCount
    for (const listener of [...visibleModalCountListeners]) {
      try {
        listener(next)
      } catch {
        // Ignore listener errors
      }
    }
  }
}

export function subscribeVisibleHarmonyModalCount(
  listener: (count: number) => void
): () => void {
  visibleModalCountListeners.add(listener)
  return () => {
    visibleModalCountListeners.delete(listener)
  }
}

export function getHomeOverlayNeedsBottomInset(): boolean {
  return homeOverlayNeedsBottomInset
}

export function setHomeOverlayNeedsBottomInset(needsBottomInset: boolean): void {
  if (homeOverlayNeedsBottomInset === needsBottomInset) {
    return
  }
  homeOverlayNeedsBottomInset = needsBottomInset
  for (const listener of [...homeOverlayInsetListeners]) {
    try {
      listener(needsBottomInset)
    } catch {
      // Ignore listener errors
    }
  }
}

export function subscribeHomeOverlayNeedsBottomInset(
  listener: (needsBottomInset: boolean) => void
): () => void {
  homeOverlayInsetListeners.add(listener)
  return () => {
    homeOverlayInsetListeners.delete(listener)
  }
}

/**
 * Computes effective Web `SafeAreaInsets` on HarmonyOS NEXT.
 *
 * On full-bleed Home (`Index.ets` sets `Column.padding.bottom = 0` so content scrolls behind
 * `ImmersiveTabBar`), `insets.bottom` is `0`. When a Modal / `HomeMoreSheet` / `BottomDrawer` /
 * `Sheet` / `MobileArtifacts` / `MobileImageViewer` overlays Home, `HarmonyModal` locally
 * restores `bottom = nativeBottom` (while `keyboardHeight <= 0`) ONLY inside the Modal subtree so
 * overlays clear the ~28vp HarmonyOS gesture bar with ZERO root re-renders on Home/background tabs.
 */
export function resolveEffectiveHarmonySafeAreaInsets(
  insets: HarmonySafeAreaInsets,
  keyboardHeight: number,
  overlayNeedsBottomInset: boolean
): HarmonySafeAreaInsets {
  const nativeBottom =
    typeof insets.nativeBottom === 'number' && Number.isFinite(insets.nativeBottom)
      ? Math.max(0, insets.nativeBottom)
      : 0
  const effectiveBottom =
    overlayNeedsBottomInset && keyboardHeight <= 0
      ? Math.max(insets.bottom, nativeBottom)
      : insets.bottom
  if (effectiveBottom === insets.bottom) {
    return insets
  }
  return { ...insets, bottom: effectiveBottom }
}

export function __resetHomeOverlayInsetForTests(): void {
  homeOverlayNeedsBottomInset = false
  homeOverlayInsetListeners.clear()
  homeFullBleedBottom = false
  homeFullBleedListeners.clear()
  latestNativeBottomInset = 0
  latestKeyboardHeight = 0
  modalMetricsListeners.clear()
  visibleHarmonyModalCount = 0
  visibleModalCountListeners.clear()
}
