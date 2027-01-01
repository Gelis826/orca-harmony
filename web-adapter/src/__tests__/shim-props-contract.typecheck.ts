import type { ComponentProps, ReactNode } from 'react'

// Direct upstream React UI component imports (zero transitive Node/desktop type errors)
import type { NotificationOnboardingPreview as UpstreamNotificationOnboardingPreview } from '../../../orca-upstream/mobile/src/onboarding/NotificationOnboardingPreview'
import type { SideSafeArea as UpstreamSideSafeArea } from '../../../orca-upstream/mobile/src/layout/side-safe-area'
import type {
  MobileHomeTabBar as UpstreamMobileHomeTabBar,
  HomeTabPane as UpstreamHomeTabPane
} from '../../../orca-upstream/mobile/src/home/tabs/MobileHomeTabBar'
import type { NavBar as UpstreamNavBar } from '@orca-upstream-nav-bar'
import type { BottomSearchBar as UpstreamBottomSearchBar } from '@orca-upstream-bottom-search-bar'
import type { MobileHomeTabHeader as UpstreamMobileHomeTabHeader } from '@orca-upstream-mobile-home-tab-header'
import type { NativeStackView as UpstreamNativeStackView } from 'expo-router/build/react-navigation/native-stack/views/NativeStackView'
import type * as UpstreamGlassSurface from '../../../orca-upstream/mobile/src/components/glass/glass-surface'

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
  HomeTabPane as HarmonyHomeTabPane
} from '../shims/harmony-mobile-home-tab-bar'
import type { BottomSearchBar as HarmonyBottomSearchBar } from '../shims/harmony-bottom-search-bar'
import type { NavBar as HarmonyNavBar } from '../shims/harmony-nav-bar'
import type { MobileHomeTabHeader as HarmonyMobileHomeTabHeader } from '../shims/harmony-mobile-home-tab-header'
import type HarmonyMobileOnboardingRoute from '../shims/harmony-mobile-onboarding-route'
import type { NativeStackView as HarmonyNativeStackView } from '../shims/harmony-native-stack-view'
import type * as HarmonyGlassSurface from '../shims/harmony-glass-surface'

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

// Mirrored contracts for upstream files whose transitive imports pull desktop-only
// NodeJS/@xterm/smol-toml types not installed in standalone `orca-upstream/mobile/node_modules`.
// Re-check against upstream whenever `sync-upstream.mjs --check-drift` flags these files:
//   - orca-upstream/mobile/src/components/host-connection/ProtocolBlockScreen.tsx:20-29
//   - orca-upstream/mobile/app/mobile-onboarding.tsx:1-30
//   - orca-upstream/mobile/src/home/tabs/MobileHomeTabHeader.tsx:31-42
//   - orca-upstream/mobile/src/components/nav-bar/NavBar.tsx:96-120
//   - orca-upstream/mobile/src/settings/about-screen.tsx:31-45
type UpstreamAboutScreenProps = {
  onBack: () => void
  openExternal: (url: string) => Promise<unknown>
  versionLabel: string
  onVersionPress?: () => void
  children?: ReactNode
}
type UpstreamProtocolBlockScreenProps = { verdict: HarmonyBlockedVerdict }
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type UpstreamMobileOnboardingRouteProps = {}

// Each named export forces tsc to point at the exact drifting shim on mismatch.
type AssertTrue<T extends true> = T
export type _AboutScreenContract = AssertTrue<
  AssertShimCoversUpstream<
    UpstreamAboutScreenProps,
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
    ComponentProps<typeof UpstreamBottomSearchBar>,
    ComponentProps<typeof HarmonyBottomSearchBar>
  >
>
export type _MobileOnboardingRouteContract = AssertTrue<
  AssertShimCoversUpstream<
    UpstreamMobileOnboardingRouteProps,
    ComponentProps<typeof HarmonyMobileOnboardingRoute>
  >
>
export type _NativeStackViewContract = AssertTrue<
  AssertShimCoversUpstream<
    ComponentProps<typeof UpstreamNativeStackView>,
    ComponentProps<typeof HarmonyNativeStackView>
  >
>
export type _GlassSurfaceContract = AssertTrue<
  [typeof UpstreamGlassSurface] extends [typeof HarmonyGlassSurface]
    ? [typeof HarmonyGlassSurface] extends [typeof UpstreamGlassSurface]
      ? true
      : {
          readonly __ERROR__: 'HarmonyOS glass-surface shim exposes incompatible signature'
        }
    : {
        readonly __ERROR__: 'HarmonyOS glass-surface shim is missing upstream export(s)'
      }
>
