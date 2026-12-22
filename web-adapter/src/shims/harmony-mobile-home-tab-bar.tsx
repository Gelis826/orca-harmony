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
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type {
  HarmonyBottomTabBarState,
  HarmonyBottomTabItem
} from '../bridge/harmony-bridge-protocol'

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

function hasBlockingDomModal(): boolean {
  if (typeof document === 'undefined' || !document.body) {
    return false
  }
  return Boolean(document.body.querySelector('[aria-modal="true"], [role="dialog"]'))
}

function useBlockingDomModal(): boolean {
  const [blocked, setBlocked] = useState<boolean>(hasBlockingDomModal)

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body || typeof MutationObserver === 'undefined') {
      return
    }
    let rafId: number | null = null
    const flush = () => {
      rafId = null
      const next = hasBlockingDomModal()
      setBlocked((prev) => (prev === next ? prev : next))
    }
    const scheduleCheck = () => {
      if (rafId !== null) return
      rafId = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(flush) : (flush(), null)
    }
    flush()
    const observer = new MutationObserver(scheduleCheck)
    // Watch only structural changes and modal ARIA attributes; never observe `style` mutations
    // which fire at 60fps during streaming output, animations, and terminal rendering.
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-modal', 'role']
    })
    return () => {
      observer.disconnect()
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId)
      }
    }
  }, [])

  return blocked
}

export function useHomeTabLabels(): Record<HomeBarItemId, string> {
  const t = useMobileTranslation()
  return {
    feed: t('home.tabs.feed', 'Feed'),
    bots: t('home.tabs.bots', 'Bots'),
    agents: t('home.tabs.sessions', 'Sessions'),
    usage: t('home.tabs.usage', 'Usage'),
    activity: t('home.tabs.activity', 'Activity'),
    automations: t('home.tabs.automations', 'Automations'),
    tasks: t('home.sections.tasks', 'Tasks'),
    artifacts: t('home.more.artifacts', 'Artifacts')
  }
}

/**
 * HarmonyOS NEXT Immersive Light Sense ("沉浸光感") adapter for Orca's Home tab bar.
 *
 * When mounted as Home's primary tab bar inside HarmonyOS ArkWeb, this component delegates
 * visual rendering to the native ArkUI `ImmersiveTabBar` (`uiMaterial.ImmersiveMaterial` +
 * `hdsEffect.pointLight`) layered directly over the full-bleed WebView so scrolled content
 * refracts through real system liquid glass.
 *
 * When mounted as `HomeMoreSheet`'s drag-reorder `PreviewTabBar` or previewed in a browser,
 * it renders a crisp web fallback.
 */
export function MobileHomeTabBar(props: {
  order: readonly HomeDestinationId[]
  active: HomeTabId
  bottomInset: number
  badges: HomeTabBadges
  moreOpen: boolean
  onSelect: (id: HomeBarItemId) => void
  onMore: () => void
}) {
  const t = useMobileTranslation()
  const styles = useThemedStyles(stylesSheet)
  const colorScheme = useMobileColorScheme()
  const labels = useHomeTabLabels()
  const hostCtx = useContext(NativeTabBarHostContext)
  const blockingModal = useBlockingDomModal()

  const inMore = props.order.slice(HOME_BAR_SLOTS)
  const tabs: HomeBarItemId[] = ['feed', ...props.order.slice(0, HOME_BAR_SLOTS)]
  const moreLabel = t('home.tabs.more', 'More')
  const moreSelected = props.moreOpen || inMore.some((id) => id === props.active)
  const moreBadge = inMore.reduce((sum, id) => sum + (props.badges[id] ?? 0), 0)

  const nativeBridge = getNativeHarmonyBridge()
  const useNativeImmersiveBar = Boolean(nativeBridge) && hostCtx.isHostBar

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
      labels.usage,
      labels.activity,
      labels.automations,
      labels.tasks,
      labels.artifacts,
      props.badges.feed,
      props.badges.bots,
      props.badges.agents,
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

  useEffect(() => {
    if (!useNativeImmersiveBar || !nativeBridge) {
      return
    }
    const payload: HarmonyBottomTabBarState = {
      visible: nativeVisible,
      colorScheme,
      tabs: nativeTabs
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
  }, [useNativeImmersiveBar, nativeBridge, nativeVisible, colorScheme, nativeTabs])

  useEffect(() => {
    if (!useNativeImmersiveBar || !nativeBridge) {
      return
    }
    return () => {
      try {
        nativeBridge.setBottomTabBarJson(
          JSON.stringify({ visible: false, colorScheme, tabs: [] } satisfies HarmonyBottomTabBarState)
        )
      } catch {
        // Ignore teardown errors
      }
    }
  }, [useNativeImmersiveBar, nativeBridge])

  useEffect(() => {
    if (!hostCtx.isHostBar) {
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
  }, [hostCtx.isHostBar])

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
    // Reserve clean breathing room above the floating HarmonyOS liquid-glass capsule so bottom
    // CTAs (e.g. "Scan QR code"), search bars, and FABs sit completely unobscured right above
    // the frosted capsule while their ambient tint bleeds softly into the top glass rim.
    const clearanceHeight = HOME_TAB_BAR_HEIGHT + Math.max(props.bottomInset, 24)
    return (
      <View
        pointerEvents="none"
        style={{ height: clearanceHeight, backgroundColor: 'transparent' }}
      />
    )
  }

  return (
    <View
      style={[styles.bar, { paddingBottom: Math.max(props.bottomInset, spacing.lg) }]}
      accessibilityRole="tablist"
    >
      {tabs.map((tab) => (
        <TabButton
          key={tab}
          icon={HOME_TAB_ICONS[tab]}
          label={labels[tab]}
          selected={tab === props.active && !props.moreOpen}
          badge={props.badges[tab] ?? 0}
          onPress={() => props.onSelect(tab)}
        />
      ))}
      <TabButton
        icon={MoreIcon}
        label={moreLabel}
        selected={moreSelected}
        expanded={props.moreOpen}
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
        styles.tab,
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
