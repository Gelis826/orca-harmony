import type { ComponentProps, ComponentType } from 'react'

// Direct upstream React UI component imports (zero transitive Node/desktop type errors)
import type UpstreamAboutScreen from '../../../orca-upstream/mobile/src/settings/about-screen'
import type { NotificationOnboardingPreview as UpstreamNotificationOnboardingPreview } from '../../../orca-upstream/mobile/src/onboarding/NotificationOnboardingPreview'
import type { SideSafeArea as UpstreamSideSafeArea } from '../../../orca-upstream/mobile/src/layout/side-safe-area'
import type {
  MobileHomeTabBar as UpstreamMobileHomeTabBar,
  HomeTabPane as UpstreamHomeTabPane,
  HomeTabBarUnderKeyboard as UpstreamHomeTabBarUnderKeyboard
} from '../../../orca-upstream/mobile/src/home/tabs/MobileHomeTabBar'
import type { NavBar as UpstreamNavBar } from '../../../orca-upstream/mobile/src/components/nav-bar/NavBar'
import type { MobileHomeTabHeader as UpstreamMobileHomeTabHeader } from '../../../orca-upstream/mobile/src/home/tabs/MobileHomeTabHeader'

// Local HarmonyOS shims replacing upstream UI components
import type HarmonyAboutScreen from '../shims/harmony-about-screen'
import type { NotificationOnboardingPreview as HarmonyNotificationOnboardingPreview } from '../shims/harmony-notification-onboarding-preview'
import type {
  ProtocolBlockScreen as HarmonyProtocolBlockScreen,
  BlockedVerdict as HarmonyBlockedVerdict
} from '../shims/harmony-protocol-block-screen'
import type { SideSafeArea as HarmonySideSafeArea } from '../shims/harmony-side-safe-area'
import type {
  MobileHomeTabBar as HarmonyMobileHomeTabBar,
  HomeTabPane as HarmonyHomeTabPane,
  HomeTabBarUnderKeyboard as HarmonyHomeTabBarUnderKeyboard
} from '../shims/harmony-mobile-home-tab-bar'
import type { BottomSearchBar as HarmonyBottomSearchBar } from '../shims/harmony-bottom-search-bar'
import type { NavBar as HarmonyNavBar } from '../shims/harmony-nav-bar'
import type { MobileHomeTabHeader as HarmonyMobileHomeTabHeader } from '../shims/harmony-mobile-home-tab-header'
import type HarmonyMobileOnboardingRoute from '../shims/harmony-mobile-onboarding-route'

/**
 * Compile-time-only contract check ensuring every HarmonyOS UI component shim accepts all
 * upstream prop keys and types. Zero runtime cost; enforced by `tsc --noEmit`.
 *
 * Catches both:
 * 1. Upstream adding a new prop key (required or optional) missing from the shim.
 * 2. Upstream widening/renaming a prop type in a way the shim rejects.
 */
type MissingKeys<UpstreamProps, ShimProps> = Exclude<keyof UpstreamProps, keyof ShimProps>

type AssertShimCoversUpstream<UpstreamProps, ShimProps> =
  [MissingKeys<UpstreamProps, ShimProps>] extends [never]
    ? [UpstreamProps] extends [ShimProps]
      ? true
      : {
          readonly __ERROR__: 'HarmonyOS shim props reject values allowed by upstream ComponentProps'
          readonly upstream: UpstreamProps
          readonly shim: ShimProps
        }
    : {
        readonly __ERROR__: 'HarmonyOS shim is missing upstream prop key(s)'
        readonly missing: MissingKeys<UpstreamProps, ShimProps>
      }

// Mirrored contracts for the 3 upstream files whose transitive imports pull desktop-only
// NodeJS/@xterm/smol-toml types not installed in standalone `orca-upstream/mobile/node_modules`.
// Re-check against upstream whenever `sync-upstream.mjs --check-drift` flags these files:
//   - orca-upstream/mobile/src/components/host-connection/ProtocolBlockScreen.tsx:20-29
//   - orca-upstream/mobile/src/components/nav-bar/BottomSearchBar.tsx:62-97
//   - orca-upstream/mobile/app/mobile-onboarding.tsx:1-30
type UpstreamProtocolBlockScreenProps = { verdict: HarmonyBlockedVerdict }
type UpstreamBottomSearchBarButton = {
  icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>
  accessibilityLabel: string
  onPress: () => void
  onLongPress?: () => void
  accessibilityHint?: string
  disabled?: boolean
  badge?: number
  plain?: boolean
}
type UpstreamBottomSearchBarProps = {
  value: string
  onChangeText: (text: string) => void
  placeholder: string
  bottomInset: number
  aboveNavigationBar?: boolean
  leading?: UpstreamBottomSearchBarButton
  leadingWithSearch?: boolean
  primary?: UpstreamBottomSearchBarButton
  onCoveredHeightChange?: (height: number) => void
  onSubmitEditing?: () => void
  onFocus?: () => void
  onBlur?: () => void
  onClear?: () => void
  hasSearch?: boolean
  editable?: boolean
  accessibilityLabel?: string
  inSheet?: boolean
  grouped?: boolean
  hidden?: boolean
  prominent?: boolean
}
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type UpstreamMobileOnboardingRouteProps = {}

// Each named export forces tsc to point at the exact drifting shim on mismatch.
type AssertTrue<T extends true> = T
export type _AboutScreenContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamAboutScreen>,
    ComponentProps<typeof HarmonyAboutScreen>
  >
>
export type _NotificationOnboardingPreviewContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamNotificationOnboardingPreview>,
    ComponentProps<typeof HarmonyNotificationOnboardingPreview>
  >
>
export type _SideSafeAreaContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamSideSafeArea>,
    ComponentProps<typeof HarmonySideSafeArea>
  >
>
export type _MobileHomeTabBarContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamMobileHomeTabBar>,
    ComponentProps<typeof HarmonyMobileHomeTabBar>
  >
>
export type _HomeTabPaneContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamHomeTabPane>,
    ComponentProps<typeof HarmonyHomeTabPane>
  >
>
export type _HomeTabBarUnderKeyboardContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamHomeTabBarUnderKeyboard>,
    ComponentProps<typeof HarmonyHomeTabBarUnderKeyboard>
  >
>
export type _NavBarContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamNavBar>,
    ComponentProps<typeof HarmonyNavBar>
  >
>
export type _MobileHomeTabHeaderContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamMobileHomeTabHeader>,
    ComponentProps<typeof HarmonyMobileHomeTabHeader>
  >
>
export type _ProtocolBlockScreenContract = AssertTrue<
  AssertShimCoversUpstream<
    UpstreamProtocolBlockScreenProps,
    ComponentProps<typeof HarmonyProtocolBlockScreen>
  >
>
export type _BottomSearchBarContract = AssertTrue<
  AssertShimCoversUpstream<
    UpstreamBottomSearchBarProps,
    ComponentProps<typeof HarmonyBottomSearchBar>
  >
>
export type _MobileOnboardingRouteContract = AssertTrue<
  AssertShimCoversUpstream<
    UpstreamMobileOnboardingRouteProps,
    ComponentProps<typeof HarmonyMobileOnboardingRoute>
  >
>
