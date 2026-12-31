// Polyfills must run first for older Chromium/ArkWeb runtimes and Intl.PluralRules.
import '../../../orca-upstream/mobile/web-entry/install-older-webview-polyfills'
import '../../../orca-upstream/mobile/src/i18n/plural-rules-polyfill'

import React, { Suspense, useEffect, useState, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { ExpoRoot, router } from 'expo-router'
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { preloadBootRoutes, scheduleCommonRouteWarmup } from './boot-route-preload'
import { requestHomeTabSelection } from '../shims/harmony-mobile-home-tab-bar'
import { setLatestHarmonyModalMetrics } from '../shims/harmony-home-overlay-inset'
import {
  getMobileColorScheme,
  getMobilePalette,
  subscribeMobileColorScheme
} from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import { startMobileAppearance } from '../shims/harmony-mobile-appearance'
import { startHarmonyAppStateBridge } from '../shims/harmony-app-state'
import {
  mobileI18n,
  subscribeMobileUiLanguage
} from '../../../orca-upstream/mobile/src/i18n/mobile-i18n'
import harmonyI18nOverrides from '../brand/harmony-i18n-overrides.json'
import { getUiIntlLocale } from '../../../orca-upstream/mobile/src/i18n/ui-intl-locale'
import { startBlurringOnKeyboardClose } from '../shims/harmony-keyboard-close-blur'
import { startHarmonyFallbackKeyboardAvoidance } from '../shims/harmony-fallback-keyboard-avoidance'
import { startHarmonyWindowDecorDragBridge } from '../shims/harmony-window-decor'
import { publishShellKeyboardSource } from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-occlusion.web'
import { startKeepingArrowKeysInTextFields } from '../../../orca-upstream/mobile/src/platform/keyboard/text-field-arrow-keys.web'
import { publishConnectorReturnReach } from '../../../orca-upstream/mobile/src/bots/connectors/connector-return-link'
import { processDeviceStore } from '@orca-upstream-device-store'
import {
  publishPageDeviceStore,
  type PageDeviceStore
} from '@orca-upstream-page-device-store'
import { providePairedE2EENativeBindings } from '../../../orca-upstream/mobile/src/transport/encryption/paired-e2ee-native-codec'
import {
  ensureHarmonyBridgeReceivers,
  getHarmonyInitialState,
  getNativeHarmonyBridge,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { HarmonySafeAreaInsets } from '../bridge/harmony-bridge-protocol'
import { loadHarmonyPairedE2EEBindings } from '../shims/paired-e2ee-web-bindings'
import routeContext from './route-manifest'

// 1. Register wire-compatible E2EE (XSalsa20-Poly1305 / Curve25519) + gzip/UTF-8 codec bindings.
providePairedE2EENativeBindings(loadHarmonyPairedE2EEBindings)

// Apply HarmonyOS-specific English copy overrides (beats upstream inline fallbacks).
mobileI18n.addResourceBundle('en', 'translation', harmonyI18nOverrides.en, true, true)

// Disable xterm WebGL2 renderer on HarmonyOS ArkWeb (matching upstream Android WebView blacklist)
// to prevent mobile GPU glyph-atlas clipping, elevated RSS, and multi-tab WebGL context exhaustion.
if (typeof window !== 'undefined') {
  ;(window as unknown as { __orcaTerminalWebgl?: boolean }).__orcaTerminalWebgl = false
}

// 2. Wire ArkWeb JSBridge callbacks, lifecycle events, OAuth connector return reach, and offline PageDeviceStore.
ensureHarmonyBridgeReceivers()
startHarmonyAppStateBridge()
const initialState = getHarmonyInitialState()

// Standalone HarmonyOS receives `orca://<source>/link` directly via EntryAbility + usePairingLinks.
publishConnectorReturnReach(true)

// Bridge upstream's page-level encrypted cache/draft store (`readPageDeviceStore`) directly onto
// `processDeviceStore()`, strictly scoped to the active `/h/<hostId>/...` route so navigating back
// to Home or removing a host never cross-contaminates another host's namespace.
function readActiveRouteHostId(): string | null {
  if (typeof window !== 'undefined' && window.location?.pathname) {
    const match = /^\/h\/([^/?#]+)/.exec(window.location.pathname)
    if (match?.[1]) {
      try {
        return decodeURIComponent(match[1])
      } catch {
        return match[1]
      }
    }
  }
  return null
}

const standalonePageDeviceStore: PageDeviceStore = {
  available: () => readActiveRouteHostId() !== null,
  async read(table, keys) {
    const hostId = readActiveRouteHostId()
    if (!hostId) {
      return { status: 'unavailable' }
    }
    const store = processDeviceStore()
    if ((await store.open()) !== 'ready') {
      return { status: 'unavailable' }
    }
    return store.read(hostId, table, keys)
  },
  async write(table, ops) {
    const hostId = readActiveRouteHostId()
    if (!hostId) {
      return { written: false, refusal: 'unavailable' }
    }
    const store = processDeviceStore()
    if ((await store.open()) !== 'ready') {
      return { written: false, refusal: 'unavailable' }
    }
    return store.write(hostId, table, ops)
  }
}
publishPageDeviceStore(standalonePageDeviceStore)

// 3. Synchronize document theme, lang, safe-area CSS custom properties, and keyboard height.
const rootDoc = document.documentElement

function applySafeAreaCssVars(insets: HarmonySafeAreaInsets): void {
  rootDoc.style.setProperty('--orca-safe-top', `${insets.top}px`)
  rootDoc.style.setProperty('--orca-safe-right', `${insets.right}px`)
  rootDoc.style.setProperty('--orca-safe-bottom', `${insets.bottom}px`)
  rootDoc.style.setProperty('--orca-safe-left', `${insets.left}px`)
  rootDoc.style.setProperty('--orca-native-bottom-inset', `${insets.nativeBottom ?? 0}px`)
}

function applyKeyboardCssVar(height: number): void {
  rootDoc.style.setProperty('--orca-keyboard-height', `${Math.max(0, height)}px`)
}

// The native ImmersiveTabBar overlays the full-bleed ArkWeb viewport on HarmonyOS
// (bar container height = 72vp + safe-area offset, see harmony-app ImmersiveTabBar.ets).
// Without clearance, chat composers render underneath the native bar: reserve the
// bar height plus the safe-area inset on the chat view, yielding to the keyboard.
function injectNativeChatClearanceStyle(): void {
  if (!getNativeHarmonyBridge()) {
    return
  }
  rootDoc.dataset.orcaNativeShell = '1'
  if (document.getElementById('orca-native-chat-clearance-style')) {
    return
  }
  const style = document.createElement('style')
  style.id = 'orca-native-chat-clearance-style'
  style.textContent =
    ':root[data-orca-native-shell][data-orca-native-tab-bar-visible="1"] ' +
    '[data-testid="native-chat-view"]{' +
    'padding-bottom: max(calc(var(--orca-native-bottom-inset, 0px) + 72px), ' +
    'var(--orca-keyboard-height, 0px)) !important;}'
  document.head.appendChild(style)
}

function paintDocumentScheme(): void {
  const colors = getMobilePalette()
  const scheme = getMobileColorScheme()
  rootDoc.style.setProperty('--muted-foreground', colors.textMuted)
  rootDoc.style.setProperty('--foreground', colors.textPrimary)
  rootDoc.style.backgroundColor = colors.bgBase
  rootDoc.style.colorScheme = scheme
  rootDoc.dataset.theme = scheme
}

void startMobileAppearance()
setLatestHarmonyModalMetrics({
  nativeBottomInset:
    initialState.safeAreaInsets.nativeBottom ?? initialState.nativeBottomInset ?? 0,
  keyboardHeight: initialState.keyboardHeight
})
applySafeAreaCssVars(initialState.safeAreaInsets)
applyKeyboardCssVar(initialState.keyboardHeight)
injectNativeChatClearanceStyle()
paintDocumentScheme()

subscribeMobileColorScheme(paintDocumentScheme)
subscribeMobileUiLanguage(() => {
  rootDoc.lang = getUiIntlLocale()
})

// Feed HarmonyOS window keyboard height into Orca's web keyboard occlusion seam.
let latestKeyboardHeight = initialState.keyboardHeight
const keyboardListeners = new Set<(height: number) => void>()

subscribeHarmonyEvent('keyboardHeightChange', ({ height }) => {
  latestKeyboardHeight = Math.max(0, height)
  setLatestHarmonyModalMetrics({ keyboardHeight: latestKeyboardHeight })
  applyKeyboardCssVar(latestKeyboardHeight)
  for (const listener of [...keyboardListeners]) {
    listener(latestKeyboardHeight)
  }
})

if (initialState.bridgeVersion !== 'web-fallback') {
  publishShellKeyboardSource({
    read: () => latestKeyboardHeight,
    subscribe: (listener) => {
      keyboardListeners.add(listener)
      return () => {
        keyboardListeners.delete(listener)
      }
    }
  })
}

startBlurringOnKeyboardClose()
startHarmonyFallbackKeyboardAvoidance()
startKeepingArrowKeysInTextFields()
startHarmonyWindowDecorDragBridge()

function readWindowFrame() {
  return {
    x: 0,
    y: 0,
    width: typeof window !== 'undefined' ? window.innerWidth : 390,
    height: typeof window !== 'undefined' ? window.innerHeight : 844
  }
}

function parseOrcaDeepLinkRoute(rawUrl: string | null | undefined): {
  pathname: string
  tabId?: string
} | null {
  if (!rawUrl || !rawUrl.startsWith('orca://')) {
    return null
  }
  try {
    const parsed = new URL(rawUrl)
    const host = parsed.hostname.toLowerCase()
    const pathPart = parsed.pathname.replace(/^\/+/, '')
    if (host === 'tab' && pathPart) {
      return { pathname: '/', tabId: pathPart.split('/')[0] }
    }
    if (host === 'pair-scan') {
      return { pathname: '/pair-scan' }
    }
    if (host === 'settings') {
      return { pathname: '/settings' }
    }
  } catch {
    // Ignore malformed deep link
  }
  return null
}

function HarmonySafeAreaWrapper({ children }: PropsWithChildren) {
  const [insets, setInsets] = useState<HarmonySafeAreaInsets>(() => ({
    ...initialState.safeAreaInsets,
    nativeBottom:
      initialState.safeAreaInsets.nativeBottom ?? initialState.nativeBottomInset ?? 0
  }))
  const [frame, setFrame] = useState(readWindowFrame)

  useEffect(() => {
    const unsubSafeArea = subscribeHarmonyEvent('safeAreaChange', (next) => {
      const nextNativeBottom = next.nativeBottom ?? initialState.nativeBottomInset ?? 0
      setLatestHarmonyModalMetrics({ nativeBottomInset: nextNativeBottom })
      applySafeAreaCssVars(next)
      setInsets((prev) => {
        const resolvedNativeBottom = next.nativeBottom ?? prev.nativeBottom ?? nextNativeBottom
        if (
          prev.top === next.top &&
          prev.right === next.right &&
          prev.bottom === next.bottom &&
          prev.left === next.left &&
          prev.nativeBottom === resolvedNativeBottom
        ) {
          return prev
        }
        return {
          ...next,
          nativeBottom: resolvedNativeBottom
        }
      })
    })
    const unsubDeepLink = subscribeHarmonyEvent('deepLink', ({ url }) => {
      const target = parseOrcaDeepLinkRoute(url)
      if (!target) {
        return
      }
      if (target.tabId) {
        router.navigate('/')
        requestHomeTabSelection(target.tabId)
      } else {
        router.push(target.pathname as never)
      }
    })
    const onResize = () => setFrame(readWindowFrame())
    window.addEventListener('resize', onResize)
    return () => {
      unsubSafeArea()
      unsubDeepLink()
      window.removeEventListener('resize', onResize)
    }
  }, [])

  return (
    <SafeAreaFrameContext.Provider value={frame}>
      <SafeAreaInsetsContext.Provider value={insets}>
        <Suspense fallback={null}>{children}</Suspense>
      </SafeAreaInsetsContext.Provider>
    </SafeAreaFrameContext.Provider>
  )
}

function resolveInitialLocation(): URL {
  const initialDeepLinkTarget = parseOrcaDeepLinkRoute(initialState.initialDeepLink)
  if (initialDeepLinkTarget) {
    if (initialDeepLinkTarget.tabId) {
      requestHomeTabSelection(initialDeepLinkTarget.tabId)
    }
    return new URL(initialDeepLinkTarget.pathname, 'https://orca.harmony.local')
  }
  try {
    const current = new URL(window.location.href)
    // When opened directly via resource://rawfile/web/index.html or /index.html, normalize pathname to '/'
    if (
      current.protocol === 'file:' ||
      current.protocol === 'resource:' ||
      current.pathname.endsWith('/index.html')
    ) {
      return new URL('https://orca.harmony.local/')
    }
    return current
  } catch {
    return new URL('https://orca.harmony.local/')
  }
}

const container = document.getElementById('root')
if (!container) {
  throw new Error('[orca-harmony-web] #root container missing')
}

const initialLocation = resolveInitialLocation()
void preloadBootRoutes(initialLocation.pathname).then(() => {
  createRoot(container).render(
    <ExpoRoot
      context={routeContext}
      location={initialLocation}
      wrapper={HarmonySafeAreaWrapper}
    />
  )
  scheduleCommonRouteWarmup()
})
