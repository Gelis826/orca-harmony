// Polyfills must run first for older Chromium/ArkWeb runtimes and Intl.PluralRules.
import '../../../orca-upstream/mobile/web-entry/install-older-webview-polyfills'
import '../../../orca-upstream/mobile/src/i18n/plural-rules-polyfill'

import React, { Suspense, useEffect, useState, type PropsWithChildren } from 'react'
import { createRoot } from 'react-dom/client'
import { ExpoRoot, router } from 'expo-router'
import { SafeAreaFrameContext, SafeAreaInsetsContext } from 'react-native-safe-area-context'
import { preloadBootRoutes, scheduleCommonRouteWarmup } from './boot-route-preload'
import { requestHomeTabSelection } from '../shims/harmony-mobile-home-tab-bar'
import {
  getMobileColorScheme,
  getMobilePalette,
  subscribeMobileColorScheme
} from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import { startMobileAppearance } from '../shims/harmony-mobile-appearance'
import { startHarmonyAppStateBridge } from '../shims/harmony-app-state'
import { subscribeMobileUiLanguage } from '../../../orca-upstream/mobile/src/i18n/mobile-i18n'
import { getUiIntlLocale } from '../../../orca-upstream/mobile/src/i18n/ui-intl-locale'
import { startBlurringOnKeyboardClose } from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-close-blur.web'
import { publishShellKeyboardSource } from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-occlusion.web'
import { startKeepingArrowKeysInTextFields } from '../../../orca-upstream/mobile/src/platform/keyboard/text-field-arrow-keys.web'
import { providePairedE2EENativeBindings } from '../../../orca-upstream/mobile/src/transport/encryption/paired-e2ee-native-codec'
import {
  ensureHarmonyBridgeReceivers,
  getHarmonyInitialState,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { HarmonySafeAreaInsets } from '../bridge/harmony-bridge-protocol'
import { loadHarmonyPairedE2EEBindings } from '../shims/paired-e2ee-web-bindings'
import routeContext from './route-manifest'

// 1. Register wire-compatible E2EE (XSalsa20-Poly1305 / Curve25519) + gzip/UTF-8 codec bindings.
providePairedE2EENativeBindings(loadHarmonyPairedE2EEBindings)

// 2. Wire ArkWeb JSBridge callbacks & events.
ensureHarmonyBridgeReceivers()
startHarmonyAppStateBridge()
const initialState = getHarmonyInitialState()

// 3. Synchronize document theme, lang, safe-area CSS custom properties, and keyboard height.
const rootDoc = document.documentElement

function applySafeAreaCssVars(insets: HarmonySafeAreaInsets): void {
  rootDoc.style.setProperty('--orca-safe-top', `${insets.top}px`)
  rootDoc.style.setProperty('--orca-safe-right', `${insets.right}px`)
  rootDoc.style.setProperty('--orca-safe-bottom', `${insets.bottom}px`)
  rootDoc.style.setProperty('--orca-safe-left', `${insets.left}px`)
}

function applyKeyboardCssVar(height: number): void {
  rootDoc.style.setProperty('--orca-keyboard-height', `${Math.max(0, height)}px`)
}

function paintDocumentScheme(): void {
  const colors = getMobilePalette()
  rootDoc.style.setProperty('--muted-foreground', colors.textMuted)
  rootDoc.style.setProperty('--foreground', colors.textPrimary)
  rootDoc.style.backgroundColor = colors.bgBase
  rootDoc.style.colorScheme = getMobileColorScheme()
}

void startMobileAppearance()
applySafeAreaCssVars(initialState.safeAreaInsets)
applyKeyboardCssVar(initialState.keyboardHeight)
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
startKeepingArrowKeysInTextFields()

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
    if (host === 'pair') {
      return { pathname: `/pair${parsed.search}` }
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
  const [insets, setInsets] = useState<HarmonySafeAreaInsets>(() => initialState.safeAreaInsets)
  const [frame, setFrame] = useState(readWindowFrame)

  useEffect(() => {
    const unsubSafeArea = subscribeHarmonyEvent('safeAreaChange', (next) => {
      applySafeAreaCssVars(next)
      setInsets(next)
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
