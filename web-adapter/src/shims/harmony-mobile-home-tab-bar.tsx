import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { AgentSpinnerActiveContext } from '../../../orca-upstream/mobile/src/agents/presentation/agent-spinner-visibility'
import { pressFeedbackStyle } from '../../../orca-upstream/mobile/src/components/controls/press-feedback'
import { CountBadge } from '../../../orca-upstream/mobile/src/components/feedback/CountBadge'
import { useMobileTranslation } from '../../../orca-upstream/mobile/src/i18n/use-mobile-translation'
import { useSoftKeyboard } from './harmony-keyboard-occlusion'
import { spacing, type } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../orca-upstream/mobile/src/theme/themed-styles'
import {
  useMobileColorScheme,
  useMobileColors
} from '../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme'
import {
  HOME_TAB_ICONS,
  MoreIcon,
  type HomeTabIconProps
} from '../../../orca-upstream/mobile/src/home/tabs/home-tab-icons'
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

const HOME_RAIL_TAB_HEIGHT = 56
/** Five tabs with the gaps between them; a shorter strip keeps the bar at the bottom. */
export const HOME_RAIL_MIN_HEIGHT = 5 * HOME_RAIL_TAB_HEIGHT + 4 * spacing.sm

export const HOME_TAB_BAR_HEIGHT = 76

export type HomeTabBadges = Partial<Record<HomeBarItemId, number>>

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

export function useHomeTabLabels(): Record<HomeBarItemId, string> {
  const t = useMobileTranslation()
  return {
    feed: t('home.tabs.feed', 'Feed'),
    bots: t('home.tabs.bots', 'Bots'),
    agents: t('home.tabs.sessions', 'Threads'),
    workspaces: t('homeSessions.segments.workspaces', 'Workspaces'),
    usage: t('home.tabs.usage', 'Usage'),
    activity: t('home.tabs.activity', 'Activity'),
    automations: t('home.tabs.automations', 'Automations'),
    tasks: t('home.sections.tasks', 'Tasks'),
    artifacts: t('home.more.artifacts', 'Artifacts')
  }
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
 * - Non-Harmony browser preview: renders the standard Web fallback tab bar.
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
  const styles = useThemedStyles(stylesSheet)
  const colorScheme = useMobileColorScheme()
  const labels = useHomeTabLabels()
  // Only subscribe to other visible modals when `moreOpen` is false; tapping "More" already hides
  // `ImmersiveTabBar` on frame 0 without triggering a redundant second render when Modal mounts.
  const blockingModal = useBlockingHarmonyModal(useNativeImmersiveBar && !props.moreOpen)

  const inMore = props.order.slice(HOME_BAR_SLOTS)
  const tabs: HomeBarItemId[] = ['feed', ...props.order.slice(0, HOME_BAR_SLOTS)]
  const moreLabel = t('home.tabs.more', 'More')
  const moreSelected = props.moreOpen || inMore.some((id) => id === props.active)
  const badgeInMore = (id: HomeDestinationId) => (inMore.includes(id) ? (props.badges[id] ?? 0) : 0)
  // Activity counts the same asks as Threads and Bots, so they never add up.
  const moreBadge = Math.max(badgeInMore('activity'), badgeInMore('agents') + badgeInMore('bots'))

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
    // Mirror bar visibility onto the root so bottom-clearance seams (chat composer)
    // only reserve space while the native ImmersiveTabBar actually overlays the web.
    document.documentElement.dataset.orcaNativeTabBarVisible = nativeVisible ? '1' : '0'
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
      document.documentElement.dataset.orcaNativeTabBarVisible = '0'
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
    <View
      style={
        props.rail
          ? styles.rail
          : [styles.bar, { paddingBottom: Math.max(props.bottomInset, spacing.lg) }]
      }
      accessibilityRole="tablist"
    >
      {tabs.map((tab) => (
        <TabButton
          key={tab}
          icon={HOME_TAB_ICONS[tab]}
          label={labels[tab]}
          selected={tab === props.active && !props.moreOpen}
          rail={Boolean(props.rail)}
          badge={props.badges[tab] ?? 0}
          onPress={() => props.onSelect(tab)}
        />
      ))}
      <TabButton
        icon={MoreIcon}
        label={moreLabel}
        selected={moreSelected}
        expanded={props.moreOpen}
        rail={Boolean(props.rail)}
        badge={moreBadge}
        onPress={props.onMore}
      />
    </View>
  )
}

function TabButton(props: {
  icon: (props: HomeTabIconProps) => React.JSX.Element
  label: string
  selected: boolean
  badge: number
  onPress: () => void
  expanded?: boolean
  rail: boolean
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const Icon = props.icon
  const tint = props.selected ? colors.accentBlue : colors.textMuted
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={props.badge > 0 ? `${props.label}, ${props.badge}` : props.label}
      accessibilityState={{
        selected: props.selected,
        ...(props.expanded !== undefined && { expanded: props.expanded })
      }}
      onPress={props.onPress}
      style={({ pressed }) => [
        props.rail ? styles.railTab : styles.tab,
        pressFeedbackStyle('button', pressed, { fill: colors.translucentFill, reduceMotion: false })
      ]}
    >
      <View style={styles.icon}>
        <Icon size={24} color={tint} active={props.selected} />
        <TabBadge count={props.badge} />
      </View>
      <Text style={[styles.label, { color: tint }]} numberOfLines={1}>
        {props.label}
      </Text>
    </Pressable>
  )
}

export const InHomeTabPaneContext = createContext<boolean>(false)

export function HomeTabPane(props: {
  visible: boolean
  spinnerActive: boolean
  children: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <InHomeTabPaneContext.Provider value={true}>
      <View style={props.visible ? styles.fill : styles.hidden}>
        <AgentSpinnerActiveContext value={props.spinnerActive}>
          {props.children}
        </AgentSpinnerActiveContext>
      </View>
    </InHomeTabPaneContext.Provider>
  )
}

export function HomeTabBarUnderKeyboard(props: { focused: boolean; children: ReactNode }) {
  const styles = useThemedStyles(stylesSheet)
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

function TabBadge({ count }: { count: number }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  if (count <= 0) {
    return null
  }
  return (
    <View style={styles.badgeAnchor} pointerEvents="none">
      <CountBadge count={count} ringColor={colors.bgBase} />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  bar: {
    flexDirection: 'row',
    paddingTop: 6,
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.bgBase,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    gap: 3,
    paddingTop: 2
  },
  rail: { flex: 1, justifyContent: 'center', gap: spacing.sm },
  railTab: {
    height: HOME_RAIL_TAB_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3
  },
  icon: { width: 30, height: 26, alignItems: 'center', justifyContent: 'center' },
  label: type.tabLabel,
  badgeAnchor: {
    position: 'absolute',
    top: -6,
    left: 16,
    right: -36,
    alignItems: 'flex-start'
  },
  fill: { flex: 1 },
  hidden: { display: 'none' }
}))
