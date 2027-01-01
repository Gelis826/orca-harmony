declare module 'react-dom/client' {
  import type { ReactNode } from 'react'
  export interface Root {
    render(children: ReactNode): void
    unmount(): void
  }
  export function createRoot(container: Element | DocumentFragment): Root
}

declare module 'react-dom/server' {
  import type { ReactNode } from 'react'
  export function renderToStaticMarkup(element: ReactNode): string
}

declare var Buffer: {
  from(input: string, encoding?: string): Uint8Array & { toString(encoding?: string): string }
  from(
    input: ArrayBufferLike,
    byteOffset?: number,
    length?: number
  ): Uint8Array & { toString(encoding?: string): string }
  from(input: ArrayLike<number>): Uint8Array & { toString(encoding?: string): string }
  byteLength(input: string | ArrayBufferView | ArrayBuffer, encoding?: string): number
}

declare module '@orca-upstream-bottom-search-bar' {
  import type { ComponentType } from 'react'
  export const BOTTOM_SEARCH_BAR_FADE: number
  export function bottomSearchBarHeight(bottomInset: number): number
  export type BottomSearchBarButton = {
    icon: ComponentType<{ size?: number; color?: string; strokeWidth?: number }>
    accessibilityLabel: string
    onPress: () => void
    onLongPress?: () => void
    accessibilityHint?: string
    disabled?: boolean
    badge?: number
  }
  export type BottomSearchBarProps = {
    value: string
    onChangeText: (text: string) => void
    placeholder: string
    bottomInset: number
    aboveNavigationBar?: boolean
    leading?: BottomSearchBarButton
    leadingWithSearch?: boolean
    primary?: BottomSearchBarButton
    onCoveredHeightChange?: (height: number) => void
    onSubmitEditing?: () => void
    onFocus?: () => void
    onBlur?: () => void
    onClear?: () => void
    hasSearch?: boolean
    editable?: boolean
    accessibilityLabel?: string
    inSheet?: boolean
    roomBelow?: number
    grouped?: boolean
    hidden?: boolean
    prominent?: boolean
    inColumn?: boolean
  }
  export const BottomSearchBar: ComponentType<BottomSearchBarProps>
}

// Mirrored type contract for `orca-upstream/mobile/src/components/host-connection/ProtocolBlockScreen.tsx:20-25`
// because importing the upstream file directly drags desktop-only `NodeJS.Platform` / `node:fs` types
// into standalone `web-adapter/tsconfig.json`. Re-check on `sync-upstream.mjs --check-drift`.
declare module '@orca-upstream-protocol-block-screen' {
  export type BlockedVerdict =
    | {
        readonly kind: 'blocked'
        readonly reason:
          | 'mobile-too-old'
          | 'bundle-shell-too-old'
          | 'page-route-grant-missing'
          | 'desktop-too-old'
          | 'bundle-unavailable'
          | 'page-route-unlisted'
          | 'bundle-swap-deferred'
      }
    | {
        readonly kind: 'blocked'
        readonly reason: 'bundle-incompatible'
        readonly side?: 'desktop' | 'mobile'
      }
}

declare module '@orca-upstream-nav-bar' {
  import type { ComponentType, ReactNode } from 'react'
  import type { StyleProp, ViewStyle } from 'react-native'
  export const NAV_BAR_HEIGHT: number
  export function navBarHeightAt(textScale: number): number
  export function navBarDividerOpacity(scrollY: unknown): unknown
  export type NavBarScrollProps = {
    ref: (node: unknown) => void
    onScroll: unknown
    scrollEventThrottle: number
  }
  export function useNavBarScrollDivider(): {
    dividerOpacity: unknown
    list: { current: unknown }
    scrollProps: NavBarScrollProps
  }
  export const NavBar: ComponentType<{
    leading?: ReactNode
    title?: string
    fileTitle?: boolean
    titleLeading?: ReactNode
    subtitle?: ReactNode
    center?: ReactNode
    trailing?: ReactNode
    trailingInBar?: boolean
    create?: ReactNode
    accessory?: ReactNode
    style?: StyleProp<ViewStyle>
    grouped?: boolean
    dividerOpacity?: unknown
    refreshing?: boolean
  }>
  export const NavBarRefreshLine: ComponentType<Record<string, never>>
  export const NavBarTitleButton: ComponentType<Record<string, unknown>>
  export const NavBarSubtitleText: ComponentType<{ children?: ReactNode }>
}

declare module '@orca-upstream-mobile-home-tab-header' {
  import type { ComponentType, ReactNode } from 'react'
  export type MobileHomeTabTitleState = {
    dividerOpacity: unknown
    list: { current: unknown }
    scrollProps: unknown
  }
  export function useMobileHomeTabTitle(): MobileHomeTabTitleState
  export const MobileHomeTabHeader: ComponentType<{
    title?: string
    tabTitle: MobileHomeTabTitleState
    trailing?: ReactNode
    create?: ReactNode
    note?: ReactNode
    computer?: unknown
  }>
}

declare module '@orca-upstream-mobile-home-tab-bar' {
  import type { ComponentType, ReactNode } from 'react'
  import type { HomeDestinationId } from '../../../orca-upstream/mobile/src/home/tabs/home-tab-order'
  import type {
    HomeBarItemId,
    HomeTabId
  } from '../../../orca-upstream/mobile/src/home/tabs/home-tabs'
  export function homeTabBarHeight(bottomInset: number): number
  export type HomeTabBadges = Partial<Record<HomeBarItemId, number>>
  export function useHomeTabLabels(): Record<HomeBarItemId, string>
  export const MobileHomeTabBar: ComponentType<{
    order: readonly HomeDestinationId[]
    active: HomeTabId
    bottomInset: number
    badges: HomeTabBadges
    moreOpen: boolean
    onSelect: (id: HomeBarItemId) => void
    onMore: () => void
    rail?: boolean
  }>
  export const HomeTabPane: ComponentType<{
    visible: boolean
    spinnerActive: boolean
    secondTaps: unknown
    children: ReactNode
  }>
}

declare module '@orca-upstream-host-stack-navigation' {
  export type HostStackNavigationState = Readonly<{
    key?: string
    index?: number
    routes: readonly HostStackNavigationRoute[]
  }>
  export type HostStackNavigationRoute = Readonly<{
    key?: string
    name: string
    params?: Readonly<
      Partial<Record<'hostId' | 'worktreeId' | 'groupId' | 'executionHost', unknown>>
    >
    state?: HostStackNavigationState
  }>
  export type HostStackRouteTarget = Readonly<{
    name: string
    params: Readonly<Record<string, string>>
  }>
  export type HostStackRootNavigation = {
    addListener: (event: 'state', listener: () => void) => () => void
    dispatch: (action: unknown) => void
    getState: () => HostStackNavigationState | undefined
  }
  export type HostStackHostRoute = `/h/${string}`
  export type HostStackRouteHref = Readonly<{
    pathname: `/h/${string}`
    params: Readonly<Record<string, string>>
  }>
  export type HostStackRouter = {
    push: (route: HostStackHostRoute | HostStackRouteHref) => void
    replace: (route: HostStackRouteHref) => void
  }
  export type HostStackNavigationController = Readonly<{
    cancel: () => void
    isActive: () => boolean
    retarget: (target: HostStackRouteTarget, openInHostDocument: boolean) => void
  }>
  export type PendingHostStackNavigation = Readonly<{
    hostId: string
    controller: HostStackNavigationController
  }>
  export const HOST_SESSION_ROUTE: '[hostId]/session/[worktreeId]'
  export function hostStackRouteHref(target: HostStackRouteTarget): HostStackRouteHref
  export function coordinateHostStackNavigation(
    current: PendingHostStackNavigation | null,
    navigation: HostStackRootNavigation,
    router: HostStackRouter,
    hostId: string,
    target: HostStackRouteTarget,
    openInHostDocument?: boolean,
    keepPlacement?: boolean
  ): PendingHostStackNavigation
}

declare module '@orca-upstream-session-pane-intent' {
  export const STANDALONE_SESSION_PARAM: 'standalone'
}

declare module '@orca-upstream-host-stack-route-match' {
  import type {
    HostStackNavigationRoute,
    HostStackRouteTarget
  } from '@orca-upstream-host-stack-navigation'
  export function isSameScreen(
    focused: HostStackNavigationRoute,
    target: HostStackRouteTarget
  ): boolean
  export function inPlaceParams(
    focused: HostStackNavigationRoute,
    target: HostStackRouteTarget
  ): Record<string, string>
}

declare module '@orca-upstream-page-device-store' {
  export type PageDeviceStoreTable = 'cache' | 'draft'
  export type PageDeviceStoreWriteOp = { key: string; value: string | null }
  export type PageDeviceStoreRead =
    | { readonly status: 'ok'; readonly values: readonly (string | null)[] }
    | { readonly status: 'unavailable' }
  export type PageDeviceStoreWriteResult =
    | { readonly written: true }
    | { readonly written: false; readonly refusal: 'too-large' | 'over-cap' | 'unavailable' | 'bad-key' }
  export type PageDeviceStore = {
    readonly available: () => boolean
    read(table: PageDeviceStoreTable, keys: readonly string[]): Promise<PageDeviceStoreRead>
    write(
      table: PageDeviceStoreTable,
      ops: readonly PageDeviceStoreWriteOp[]
    ): Promise<PageDeviceStoreWriteResult>
  }
  export function publishPageDeviceStore(store: PageDeviceStore | null): void
  export function readPageDeviceStore(): PageDeviceStore | null
}

declare module '@orca-upstream-device-store' {
  import type {
    PageDeviceStoreRead,
    PageDeviceStoreTable,
    PageDeviceStoreWriteOp,
    PageDeviceStoreWriteResult
  } from '@orca-upstream-page-device-store'
  export type DeviceStore = {
    open(): Promise<'ready' | 'unavailable'>
    read(
      hostId: string,
      table: PageDeviceStoreTable,
      keys: readonly string[]
    ): Promise<PageDeviceStoreRead>
    write(
      hostId: string,
      table: PageDeviceStoreTable,
      ops: readonly PageDeviceStoreWriteOp[]
    ): Promise<PageDeviceStoreWriteResult>
  }
  export function processDeviceStore(): DeviceStore
}

declare module '@orca-upstream-host-client-hooks' {
  export function useHostClient(
    hostId: string | undefined,
    options?: { passive?: boolean }
  ): {
    client: unknown | null
    clientId: string | null
    state: string
  }
}

declare module '@orca-upstream-workspace-execution-host' {
  export function useWorkspaceExecutionHost(): string | undefined
}

declare module '@orca-upstream-workspace-peer-route' {
  import type { Context } from 'react'
  export type WorkspacePeer = {
    hostId: string
    executionHost?: string
    expectedPeerFingerprint?: string
  }
  export const WorkspacePeerContext: Context<WorkspacePeer | undefined>
}

declare module '@orca-upstream-route-param-reader' {
  export function workspaceExecutionHostsMatch(
    left: string | string[] | undefined,
    right: string | string[] | undefined
  ): boolean
}

declare module '@orca-upstream-execution-host-scoped-rpc' {
  export function scopeRpcClientToExecutionHost(
    client: unknown,
    executionHost: string
  ): unknown
}

declare module '@orca-upstream-mobile-file-media-download' {
  export type MobileMediaSink = {
    append(bytes: Uint8Array): void | Promise<void>
    finish(): string
    dispose(): void
  }
  export class MobileMediaHostOutdatedError extends Error {}
  export class MobileMediaTooLargeError extends Error {}
  export function downloadMobileFileMedia(
    client: unknown,
    media: { worktreeId: string; relativePath: string },
    sink: MobileMediaSink | (() => MobileMediaSink),
    signal: AbortSignal,
    onProgress: (bytes: number, total: number) => void,
    download?: { allowEmpty?: boolean; maxBytes?: number }
  ): Promise<string>
}

declare module '@orca-upstream-mobile-chat-attachment-read' {
  export const TEXT_ATTACHMENT_HOST_UPDATE_ERROR: string
  export function createMobileChatAttachmentReader(
    client: unknown
  ): (request: Record<string, unknown>, signal?: AbortSignal) => Promise<unknown>
}

declare module '@orca-upstream-attachment-paged-read' {
  export class AttachmentOverSizeLimitError extends Error {}
  export function attachmentBase64Ranges(
    read: (request: Record<string, unknown>) => Promise<unknown>,
    path: string,
    maxBytes: number
  ): AsyncGenerator<{ base64: string; offset: number; size: number }>
  export function readAttachmentBase64InRanges(
    read: (request: Record<string, unknown>) => Promise<unknown>,
    path: string,
    maxBytes: number
  ): Promise<string | null>
}

declare module '@orca-upstream-connector-share-contract' {
  import type { z } from 'zod'
  export type ConnectorShareHoldRequest = {
    v: 1
    clientMessageId: string
    sealed: string
  }
  export type ConnectorShareHold = { status: 'held' | 'duplicate' }
  export type ConnectorShareHeld = {
    v: 1
    held: Array<{ clientMessageId: string; state: 'waiting' | 'delivered' | 'not_sent' }>
  }
  export const ConnectorShareHoldSchema: z.ZodType<ConnectorShareHold>
  export const ConnectorShareHeldSchema: z.ZodType<ConnectorShareHeld>
  export function sharePath(shareId: string, tail: 'accept' | 'decline' | 'messages'): string
}

declare module 'lucide-react-native' {
  import type { ComponentType } from 'react'
  export type LucideIcon = ComponentType<{
    size?: number
    color?: string
    strokeWidth?: number
    fill?: string
  }>
  export const ArrowUp: LucideIcon
  export const ArrowUpRight: LucideIcon
  export const Bell: LucideIcon
  export const Bug: LucideIcon
  export const Check: LucideIcon
  export const ChevronDown: LucideIcon
  export const ChevronLeft: LucideIcon
  export const ChevronRight: LucideIcon
  export const ChevronsUpDown: LucideIcon
  export const ExternalLink: LucideIcon
  export const FileText: LucideIcon
  export const Files: LucideIcon
  export const Folder: LucideIcon
  export const Globe: LucideIcon
  export const Hourglass: LucideIcon
  export const Info: LucideIcon
  export const LifeBuoy: LucideIcon
  export const ListTodo: LucideIcon
  export const Mail: LucideIcon
  export const MessageSquare: LucideIcon
  export const Mic: LucideIcon
  export const MonitorSmartphone: LucideIcon
  export const RotateCcw: LucideIcon
  export const Scale: LucideIcon
  export const Search: LucideIcon
  export const Shield: LucideIcon
  export const ShieldCheck: LucideIcon
  export const SunMoon: LucideIcon
  export const Terminal: LucideIcon
  export const Wrench: LucideIcon
  export const X: LucideIcon
  export const Zap: LucideIcon
}

declare module 'react-native-svg' {
  import type { ComponentType, ReactNode } from 'react'
  const Svg: ComponentType<{
    width?: number
    height?: number
    viewBox?: string
    fill?: string
    children?: ReactNode
  }>
  export const Path: ComponentType<{
    d: string
    fill?: string
    fillRule?: string
    stroke?: string
    strokeWidth?: number
    strokeLinecap?: string
    strokeLinejoin?: string
  }>
  export const G: ComponentType<{ transform?: string; children?: ReactNode }>
  export const Defs: ComponentType<{ children?: ReactNode }>
  export const Circle: ComponentType<{
    cx?: number | string
    cy?: number | string
    r?: number | string
    fill?: string
    stroke?: string
    strokeWidth?: number
  }>
  export default Svg
}

declare module '*/terminal-font-face-css.mjs' {
  export const TERMINAL_BUNDLED_FONTS: Record<
    'jetbrains-mono' | 'fira-code' | 'geist-mono',
    { readonly family: string }
  >
}

declare module '*/createAnimatedComponent/utils.js' {
  export function flattenArray<T>(array: T | T[]): unknown[]
  export function filterStyles(styles: unknown[]): {
    animatedStyles: unknown[]
    cssStyle: Record<string, unknown> | null
  }
}

declare module '*/reanimated-harmony.mjs' {
  export function useSharedValue<T>(initialValue: T): { value: T }
  export function useAnimatedStyle(
    updater: () => Record<string, unknown>,
    dependencies?: readonly unknown[],
    adapters?: unknown,
    isAnimatedProps?: boolean
  ): { initial?: { value?: Record<string, unknown>; updater?: unknown } }
  export function useDerivedValue<T>(updater: () => T, dependencies?: readonly unknown[]): {
    value: T
  }
  export function useAnimatedReaction<T>(
    prepare: () => T,
    react: (prepared: T, previous: T | null) => void,
    dependencies?: readonly unknown[]
  ): void
  export function withTiming(
    toValue: number,
    userConfig?: { duration?: number; easing?: (t: number) => number },
    callback?: (finished?: boolean) => void
  ): Record<string, unknown>
  export function withSpring(
    toValue: number,
    userConfig?: Record<string, unknown>,
    callback?: (finished?: boolean) => void
  ): Record<string, unknown>
}

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string
}

declare module 'node:path' {
  export function resolve(...paths: string[]): string
}

interface ImportMeta {
  dirname: string
}

declare module '@orca-upstream-host-update-notice' {
  import type { ComponentType } from 'react'
  export const HostUpdateNotice: ComponentType<{
    variant?: 'screen' | 'row'
    hostId?: string
    computer?: boolean
    feature: string
    recheck?: { label: string; onPress: () => void }
    unreachable?: { label: string; onPress: () => void }
  }>
}

declare module '@orca-upstream-host-route-exit' {
  export function leaveHostRoute(router: unknown): void
}

declare module '@orca-upstream-route-handoff' {
  export function useRouteHandoff(): unknown
}

declare module '@orca-upstream-push-registration' {
  export function setRemotePushEnabled(enabled: boolean): Promise<void>
}

declare module '@orca-upstream-notification-permissions' {
  export function ensureNotificationPermissions(): Promise<boolean>
}

declare module '@orca-upstream-session-view-preferences' {
  export type MobileSessionView = 'chat' | 'terminal'
  export function saveDefaultSessionView(view: MobileSessionView): Promise<void>
}

declare module '@orca-upstream-settings-screen-frame' {
  import type { ComponentType, ReactNode } from 'react'
  export const SettingsNavBar: ComponentType<{
    title: string
    onBack: () => void
    trailing?: ReactNode
    center?: ReactNode
  }>
  export const SettingsScreen: ComponentType<{
    title: string
    onBack: () => void
    trailing?: ReactNode
    center?: ReactNode
    children: ReactNode
    overlays?: ReactNode
  }>
  export const SettingsSection: ComponentType<{
    title?: string
    trailing?: ReactNode
    footer?: ReactNode
    first?: boolean
    separatorInset?: number
    radioGroup?: boolean
    children: ReactNode
  }>
  export const SettingsNote: ComponentType<{
    children: ReactNode
    alert?: boolean
    error?: boolean
  }>
}

declare module '@orca-upstream-mobile-settings-menu' {
  import type { ComponentType } from 'react'
  export type MobileSettingsMenuItem = {
    id: string
    label: string
    icon: ComponentType<{ size?: number; color?: string }>
    onPress: () => void
    route?: string
    value?: string
    external?: boolean
  }
  export const MobileSettingsSection: ComponentType<{
    items: MobileSettingsMenuItem[]
    first?: boolean
  }>
}

declare module '@orca-upstream-mobile-onboarding-page' {
  import type { ComponentType } from 'react'
  import type { MobileSessionView } from '@orca-upstream-session-view-preferences'
  export type NotificationOnboardingChoice = 'enable' | 'skip'
  export type MobileOnboardingBusyChoice = MobileSessionView | NotificationOnboardingChoice | null
  export const MobileOnboardingPage: ComponentType<{
    step: 'session-view' | 'notifications'
    width: number
    active: boolean
    busyChoice: MobileOnboardingBusyChoice
    error: string | null
    onSessionChoice: (view: MobileSessionView) => void
    onNotificationChoice: (choice: NotificationOnboardingChoice) => void
    notificationsBlocked: boolean
    onOpenSettings: () => void
  }>
}

declare module '@orca-upstream-mobile-onboarding-plan' {
  export type MobileOnboardingStep = 'session-view' | 'notifications'
  export function parseMobileOnboardingSteps(raw: string | undefined): MobileOnboardingStep[]
}

declare module '*/build-harmony-web.mjs' {
  export const ROUTE_ENTRY_NAMESPACE: string
  export function isScriptOutput(path: string): boolean
  export function entryStaticClosure(
    metafile: { outputs: Record<string, { imports?: Array<{ kind: string; path: string }> }> },
    entryOutputPath: string
  ): Set<string>
  export function sharedModulesToMerge(
    metafile: Record<string, unknown>,
    entryOutputPath: string
  ): string[]
  export const FORCE_NATIVE_OVER_WEB: Set<string>
  export const HARMONY_ROUTE_OVERRIDES: Map<string, string>
  export const HARMONY_SOURCE_OVERRIDES: Map<string, string>
  export const HARMONY_UPSTREAM_SHARED_OVERRIDES: Map<string, string>
  export const HARMONY_TRANSPORT_PLATFORM_MODULES: Set<string>
  export const HARMONY_BOOT_THEME_STYLE: string
  export const HARMONY_BOOT_THEME_SCRIPT: string
  export function renderHarmonyIndexHtml(args: {
    entryFileName: string
    scrollbarStyle: string
  }): string
  export function collectCatalogKeyEvidence(
    metafile: { inputs: Record<string, unknown> },
    absWorkingDir: string
  ): Promise<{ literals: Set<string>; dynamicPrefixes: Set<string> }>
  export function buildCatalogKeyFilter(evidence: {
    literals: Set<string>
    dynamicPrefixes: Set<string>
  }): (key: string) => boolean
  export function scopeLocaleCatalog(
    catalog: Record<string, unknown>,
    keep: (key: string) => boolean,
    prefix?: string
  ): Record<string, unknown>
}

declare module '@rnw-modal-original' {
  import type { ForwardRefExoticComponent, RefAttributes } from 'react'
  const OriginalModal: ForwardRefExoticComponent<Record<string, unknown> & RefAttributes<unknown>>
  export default OriginalModal
}

declare module 'react-native-web' {
  export * from 'react-native'
}

declare module '@orca-test/host-logical-client' {
  export function openHostLogicalClient(
    host: Record<string, unknown>,
    onLog: (entry: unknown) => void,
    options?: { previouslyConnected?: boolean }
  ): {
    close(): void
    setHeld?: (held: boolean) => void
    notifyDemand?: () => void
    getState(): string
  }
}

declare module '@orca-test/pre-profile-pairing-coordinator' {
  export function startPreProfilePairing(args: {
    offer: Record<string, unknown>
    timeoutMs: number
    dependencies?: Record<string, unknown>
  }): {
    readonly result: Promise<{ hostId: string }>
    readonly timedOut: boolean
    dispose(): void
  }
}

declare module '@orca-test/host-store' {
  export function loadHosts(): Promise<
    Array<{
      id: string
      relay?: {
        directorUrl: string
        cellUrl: string
        relayHostId: string
        assignmentEpoch: number
      }
    }>
  >
}
