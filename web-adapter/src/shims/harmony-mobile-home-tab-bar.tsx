import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import {
  HOME_RAIL_MIN_HEIGHT,
  homeTabBarHeight,
  HomeTabPane as UpstreamHomeTabPane,
  MobileHomeTabBar as UpstreamMobileHomeTabBar,
  useHomeTabLabels,
  type HomeTabBadges
} from '@orca-upstream-mobile-home-tab-bar'
import { useMobileTranslation } from '../../../orca-upstream/mobile/src/i18n/use-mobile-translation'
import { useSoftKeyboard } from './harmony-keyboard-occlusion'
import { spacing } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import { useMobileColorScheme } from '../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme'
import {
  HOME_BAR_SLOTS,
  type HomeDestinationId
} from '../../../orca-upstream/mobile/src/home/tabs/home-tab-order'
import type {
  HomeBarItemId,
  HomeTabId
} from '../../../orca-upstream/mobile/src/home/tabs/home-tabs'
import {
  getHarmonyInitialState,
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type {
  HarmonyBottomTabBarState,
  HarmonyBottomTabItem,
  NativeOrcaHarmonyBridge
} from '../bridge/harmony-bridge-protocol'
import {
  getVisibleHarmonyModalCount,
  resolveHomeTabBarRenderMode,
  setHomeFullBleedBottom,
  subscribeVisibleHarmonyModalCount
} from './harmony-home-overlay-inset'
import { InsideHarmonyModalContext } from './harmony-modal'

export { HOME_RAIL_MIN_HEIGHT, homeTabBarHeight, useHomeTabLabels, type HomeTabBadges }

export {
  __resetHomeOverlayInsetForTests,
  getHomeFullBleedBottom,
  getHomeOverlayNeedsBottomInset,
  resolveEffectiveHarmonySafeAreaInsets,
  resolveHomeTabBarRenderMode,
  setHomeFullBleedBottom,
  setHomeOverlayNeedsBottomInset,
  subscribeHomeOverlayNeedsBottomInset
} from './harmony-home-overlay-inset'

export const HOME_TAB_BAR_HEIGHT = 76

let pendingHomeTabSelection: HomeBarItemId | null = null
let activeHomeTabSelector: ((id: HomeBarItemId) => void) | null = null

export function requestHomeTabSelection(tabId: string): void {
  const normalized = tabId.trim().toLowerCase() as HomeBarItemId
  if (!normalized) {
    return
  }
  if (activeHomeTabSelector) {
    activeHomeTabSelector(normalized)
  } else {
    pendingHomeTabSelection = normalized
  }
}

type NativeTabBarHostState = {
  isHostBar: boolean
  focused: boolean
  keyboardUp: boolean
}

const NativeTabBarHostContext = createContext<NativeTabBarHostState>({
  isHostBar: false,
  focused: false,
  keyboardUp: false
})

function useBlockingHarmonyModal(enabled: boolean): boolean {
  const [blocked, setBlocked] = useState<boolean>(() =>
    enabled ? getVisibleHarmonyModalCount() > 0 : false
  )

  useEffect(() => {
    if (!enabled) {
      setBlocked(false)
      return
    }
    setBlocked(getVisibleHarmonyModalCount() > 0)
    return subscribeVisibleHarmonyModalCount((count) => {
      const next = count > 0
      setBlocked((prev) => (prev === next ? prev : next))
    })
  }, [enabled])

  return enabled && blocked
}

type MobileHomeTabBarProps = {
  order: readonly HomeDestinationId[]
  active: HomeTabId
  bottomInset: number
  badges: HomeTabBadges
  moreOpen: boolean
  onSelect: (id: HomeBarItemId) => void
  onMore: () => void
  /** Stood on end in a side strip, where the bar would otherwise take a row from the lists. */
  rail?: boolean
}

/**
 * Lightweight safe-area bottom spacer for `HomeMoreSheet`'s `PreviewTabBar` footer on HarmonyOS.
 * Never reveals the flat RNW Web tab bar over the native ImmersiveTabBar experience, and reads
 * `HarmonyModal`'s local `SafeAreaInsetsContext` so the sheet clears the ~28vp gesture bar.
 */
function HarmonyModalTabBarSpacer({ bottomInset }: { bottomInset: number }) {
  const modalInsets = useSafeAreaInsets()
  const height = Math.max(bottomInset, modalInsets.bottom, spacing.lg)
  return (
    <View
      testID="harmony-more-sheet-safe-footer"
      pointerEvents="none"
      style={{ height, backgroundColor: 'transparent' }}
    />
  )
}

/**
 * HarmonyOS NEXT Immersive Light Sense ("沉浸光感") adapter for Orca's Home tab bar.
 *
 * - Primary Home bar on HarmonyOS: delegates visual rendering to native ArkUI `ImmersiveTabBar`
 *   and renders only a transparent clearance spacer.
 * - `HomeMoreSheet`'s embedded `PreviewTabBar` inside `<Modal>` on HarmonyOS: renders a clean
 *   gesture-bar safe-area spacer instead of leaking the raw flat Web tab bar.
 * - Non-Harmony browser preview: delegates directly to upstream `MobileHomeTabBar`.
 */
export function MobileHomeTabBar(props: MobileHomeTabBarProps) {
  const hostCtx = useContext(NativeTabBarHostContext)
  const insideModal = useContext(InsideHarmonyModalContext)
  const nativeBridge = getNativeHarmonyBridge()
  const mode = resolveHomeTabBarRenderMode({
    hasNativeBridge: Boolean(nativeBridge),
    isHostBar: hostCtx.isHostBar,
    insideModal
  })

  if (mode === 'harmony-modal-spacer') {
    return <HarmonyModalTabBarSpacer bottomInset={props.bottomInset} />
  }

  return (
    <MobileHomeTabBarImpl
      {...props}
      hostCtx={hostCtx}
      nativeBridge={nativeBridge}
      isPrimaryHostBar={hostCtx.isHostBar && !insideModal}
      useNativeImmersiveBar={mode === 'native-host'}
    />
  )
}

function MobileHomeTabBarImpl(
  props: MobileHomeTabBarProps & {
    hostCtx: NativeTabBarHostState
    nativeBridge: NativeOrcaHarmonyBridge | null
    isPrimaryHostBar: boolean
    useNativeImmersiveBar: boolean
  }
) {
  const { hostCtx, nativeBridge, isPrimaryHostBar, useNativeImmersiveBar } = props
  const t = useMobileTranslation()
  const colorScheme = useMobileColorScheme()
  const labels = useHomeTabLabels()
  // Only subscribe to other visible modals when `moreOpen` is false; tapping "More" already hides
  // `ImmersiveTabBar` on frame 0 without triggering a redundant second render when Modal mounts.
  const blockingModal = useBlockingHarmonyModal(useNativeImmersiveBar && !props.moreOpen)

  const inMore = props.order.slice(HOME_BAR_SLOTS)
  const tabs: HomeBarItemId[] = ['feed', ...props.order.slice(0, HOME_BAR_SLOTS)]
  const moreLabel = t('home.tabs.more', 'More')
  const moreSelected = props.moreOpen || inMore.some((id) => id === props.active)
  const countsInMore = inMore.map((id) => props.badges[id] ?? 0).filter((count) => count > 0)
  // Threads and Bots both count a bot's chat; Activity counts every ask once, so it stands in for a sum.
  const askedInMore = countsInMore.length > 1 ? (props.badges.activity ?? 0) : 0
  const moreBadge = Math.max(0, askedInMore, ...countsInMore)

  const [nativeBottomInset, setNativeBottomInset] = useState<number>(() => {
    const initial = getHarmonyInitialState()
    return typeof initial.nativeBottomInset === 'number' ? initial.nativeBottomInset : 0
  })

  useEffect(() => {
    if (!useNativeImmersiveBar) {
      return
    }
    return subscribeHarmonyEvent('safeAreaChange', (insets) => {
      if (typeof insets.nativeBottom === 'number') {
        setNativeBottomInset(insets.nativeBottom)
      }
    })
  }, [useNativeImmersiveBar])

  const nativeTabs = useMemo<HarmonyBottomTabItem[]>(
    () => [
      ...tabs.map((tab) => ({
        id: tab,
        label: labels[tab],
        selected: tab === props.active && !props.moreOpen,
        badge: props.badges[tab] ?? 0
      })),
      {
        id: 'more',
        label: moreLabel,
        selected: moreSelected,
        badge: moreBadge
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      tabs.join(','),
      props.active,
      props.moreOpen,
      moreLabel,
      moreSelected,
      moreBadge,
      labels.feed,
      labels.bots,
      labels.agents,
      labels.workspaces,
      labels.usage,
      labels.activity,
      labels.automations,
      labels.tasks,
      labels.artifacts,
      props.badges.feed,
      props.badges.bots,
      props.badges.agents,
      props.badges.workspaces,
      props.badges.usage,
      props.badges.activity,
      props.badges.automations,
      props.badges.tasks,
      props.badges.artifacts
    ]
  )

  const latestCallbacks = useRef({ onSelect: props.onSelect, onMore: props.onMore })
  latestCallbacks.current = { onSelect: props.onSelect, onMore: props.onMore }

  const nativeVisible =
    useNativeImmersiveBar &&
    hostCtx.focused &&
    !hostCtx.keyboardUp &&
    !props.moreOpen &&
    !blockingModal

  const lastSentTabBarJsonRef = useRef<string>('')

  const fullBleedBottom = useNativeImmersiveBar && hostCtx.focused

  // Record Home's full-bleed status at module scope (zero root SafeArea re-renders!).
  // Visible `HarmonyModal` instances read this locally to supply bottom gesture-bar clearance.
  useEffect(() => {
    if (!useNativeImmersiveBar) {
      return
    }
    setHomeFullBleedBottom(fullBleedBottom)
  }, [useNativeImmersiveBar, fullBleedBottom])

  useEffect(() => {
    if (!useNativeImmersiveBar) {
      return
    }
    return () => {
      setHomeFullBleedBottom(false)
    }
  }, [useNativeImmersiveBar])

  useEffect(() => {
    if (!useNativeImmersiveBar || !nativeBridge) {
      return
    }
    const payload: HarmonyBottomTabBarState = {
      visible: nativeVisible,
      colorScheme,
      tabs: nativeTabs,
      fullBleedBottom
    }
    try {
      const serialized = JSON.stringify(payload)
      if (serialized !== lastSentTabBarJsonRef.current) {
        lastSentTabBarJsonRef.current = serialized
        nativeBridge.setBottomTabBarJson(serialized)
      }
    } catch {
      // Ignore bridge serialization errors
    }
  }, [useNativeImmersiveBar, nativeBridge, nativeVisible, fullBleedBottom, colorScheme, nativeTabs])

  useEffect(() => {
    if (!useNativeImmersiveBar || !nativeBridge) {
      return
    }
    return () => {
      lastSentTabBarJsonRef.current = ''
      try {
        nativeBridge.setBottomTabBarJson(
          JSON.stringify({
            visible: false,
            colorScheme,
            tabs: [],
            fullBleedBottom: false
          } satisfies HarmonyBottomTabBarState)
        )
      } catch {
        // Ignore teardown errors
      }
    }
  }, [useNativeImmersiveBar, nativeBridge])

  useEffect(() => {
    if (!isPrimaryHostBar) {
      return
    }
    const selector = (id: HomeBarItemId) => {
      latestCallbacks.current.onSelect(id)
    }
    activeHomeTabSelector = selector
    if (pendingHomeTabSelection) {
      const queued = pendingHomeTabSelection
      pendingHomeTabSelection = null
      selector(queued)
    }
    return () => {
      if (activeHomeTabSelector === selector) {
        activeHomeTabSelector = null
      }
    }
  }, [isPrimaryHostBar])

  useEffect(() => {
    if (!useNativeImmersiveBar) {
      return
    }
    return subscribeHarmonyEvent('bottomTabPress', ({ id }) => {
      if (id === 'more') {
        latestCallbacks.current.onMore()
      } else if (id) {
        latestCallbacks.current.onSelect(id as HomeBarItemId)
      }
    })
  }, [useNativeImmersiveBar])

  if (useNativeImmersiveBar) {
    const clearanceHeight =
      HOME_TAB_BAR_HEIGHT + Math.max(nativeBottomInset, props.bottomInset, 24)
    return (
      <View
        pointerEvents="none"
        style={{ height: clearanceHeight, backgroundColor: 'transparent' }}
      />
    )
  }

  return (
    <UpstreamMobileHomeTabBar
      order={props.order}
      active={props.active}
      bottomInset={props.bottomInset}
      badges={props.badges}
      moreOpen={props.moreOpen}
      onSelect={props.onSelect}
      onMore={props.onMore}
      rail={props.rail}
    />
  )
}

export const InHomeTabPaneContext = createContext<boolean>(false)

export function HomeTabPane(props: {
  visible: boolean
  spinnerActive: boolean
  secondTaps: ComponentProps<typeof UpstreamHomeTabPane>['secondTaps']
  children: ReactNode
}) {
  const paneRef = useRef<HTMLDivElement | null>(null)
  const wasVisibleRef = useRef<boolean>(props.visible)
  const animRef = useRef<Animation | null>(null)

  useLayoutEffect(() => {
    const wasVisible = wasVisibleRef.current
    wasVisibleRef.current = props.visible
    if (!props.visible) {
      if (animRef.current) {
        animRef.current.cancel()
        animRef.current = null
      }
      return
    }
    if (wasVisible) {
      return
    }
    const el = paneRef.current
    if (!el || typeof el.animate !== 'function') {
      return
    }
    try {
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        return
      }
    } catch {
      // Ignore matchMedia errors on restricted runtimes
    }
    animRef.current?.cancel()
    el.style.willChange = 'transform, opacity'
    const anim = el.animate(
      [
        { opacity: 0.35, transform: 'translate3d(0, 6px, 0)' },
        { opacity: 1, transform: 'translate3d(0, 0, 0)' }
      ],
      {
        duration: 140,
        easing: 'cubic-bezier(0.23, 1, 0.32, 1)'
      }
    )
    animRef.current = anim
    const clear = () => {
      if (animRef.current === anim) {
        animRef.current = null
      }
      el.style.removeProperty('will-change')
    }
    anim.onfinish = clear
    anim.oncancel = clear
    return () => {
      anim.cancel()
    }
  }, [props.visible])

  return (
    <InHomeTabPaneContext.Provider value={true}>
      <View ref={paneRef as never} style={props.visible ? styles.paneFill : styles.hidden}>
        <UpstreamHomeTabPane
          visible={props.visible}
          spinnerActive={props.spinnerActive}
          secondTaps={props.secondTaps}
        >
          {props.children}
        </UpstreamHomeTabPane>
      </View>
    </InHomeTabPaneContext.Provider>
  )
}

export function HomeTabBarUnderKeyboard(props: { focused: boolean; children: ReactNode }) {
  const keyboardUp = useSoftKeyboard().visible
  const hostValue = useMemo<NativeTabBarHostState>(
    () => ({
      isHostBar: true,
      focused: props.focused,
      keyboardUp
    }),
    [props.focused, keyboardUp]
  )
  return (
    <NativeTabBarHostContext.Provider value={hostValue}>
      <View style={props.focused && keyboardUp && styles.hidden}>{props.children}</View>
    </NativeTabBarHostContext.Provider>
  )
}

const styles = StyleSheet.create({
  paneFill: { flex: 1 },
  hidden: { display: 'none' }
})
