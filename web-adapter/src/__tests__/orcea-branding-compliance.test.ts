import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

vi.mock('react-native-safe-area-context', async () => {
  const R = await import('react')
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
      R.createElement('div', null, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 })
  }
})
vi.mock('react-native-reanimated', async () => {
  const R = await import('react')
  const View = ({ children, ...rest }: Record<string, unknown> & { children?: React.ReactNode }) =>
    R.createElement('div', rest, children)
  return {
    default: { View },
    useSharedValue: <T,>(v: T) => ({ value: v, get: () => v, set: () => {} }),
    useAnimatedStyle: () => ({}),
    withTiming: (v: number) => v,
    withSpring: (v: number) => v,
    Easing: { bezier: () => (t: number) => t, out: () => (t: number) => t, ease: (t: number) => t },
    ReduceMotion: { System: 'system', Always: 'always', Never: 'never' }
  }
})
vi.mock('react-native-worklets', () => ({}))
vi.mock('lucide-react-native', async () => {
  const R = await import('react')
  const Icon = (props: Record<string, unknown>) =>
    R.createElement('span', { 'data-icon': 'lucide', ...props })
  return {
    ArrowUpRight: Icon,
    Bell: Icon,
    Bug: Icon,
    Check: Icon,
    ChevronDown: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    ChevronsUpDown: Icon,
    ExternalLink: Icon,
    FileText: Icon,
    Files: Icon,
    Globe: Icon,
    Info: Icon,
    LifeBuoy: Icon,
    ListTodo: Icon,
    Mail: Icon,
    MessageSquare: Icon,
    Mic: Icon,
    MonitorSmartphone: Icon,
    Scale: Icon,
    Shield: Icon,
    ShieldCheck: Icon,
    SunMoon: Icon,
    Terminal: Icon,
    Wrench: Icon,
    Zap: Icon
  }
})
vi.mock('react-native-svg', async () => {
  const R = await import('react')
  const El = ({ children }: { children?: React.ReactNode }) =>
    R.createElement('svg', null, children)
  return { default: El, Path: El, G: El, Defs: El, Circle: El }
})
vi.mock('@orca-upstream-host-update-notice', async () => {
  const R = await import('react')
  return {
    HostUpdateNotice: () => R.createElement('div', null, 'host-update')
  }
})
vi.mock('@orca-upstream-settings-screen-frame', async () => {
  const R = await import('react')
  return {
    SettingsNavBar: ({ title }: { title: string }) => R.createElement('div', null, title),
    SettingsScreen: ({ title, children }: { title: string; children?: React.ReactNode }) =>
      R.createElement('div', null, R.createElement('h1', null, title), children),
    SettingsSection: ({
      title,
      children
    }: {
      title?: string
      children?: React.ReactNode
    }) => R.createElement('section', null, title ? R.createElement('h2', null, title) : null, children),
    SettingsNote: ({ children }: { children?: React.ReactNode }) =>
      R.createElement('p', null, children)
  }
})
vi.mock('@orca-upstream-host-route-exit', () => ({
  leaveHostRoute: () => {}
}))
vi.mock('@orca-upstream-route-handoff', () => ({
  useRouteHandoff: () => ({})
}))
vi.mock('../../../orca-upstream/mobile/src/i18n/use-mobile-translation', () => ({
  useMobileTranslation: () => (_key: string, fallback: string) => fallback
}))
vi.mock('../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme', async () => {
  const { getMobilePalette } = await import(
    '../../../orca-upstream/mobile/src/theme/mobile-theme'
  )
  return {
    useMobileColorScheme: () => 'dark',
    useMobileColors: () => getMobilePalette()
  }
})
vi.mock('../../../orca-upstream/mobile/src/theme/themed-styles', async () => {
  const { getMobilePalette } = await import(
    '../../../orca-upstream/mobile/src/theme/mobile-theme'
  )
  return {
    themedStyleSheet: (fn: (colors: ReturnType<typeof getMobilePalette>) => unknown) => fn,
    useThemedStyles: (fn: (colors: ReturnType<typeof getMobilePalette>) => unknown) =>
      fn(getMobilePalette())
  }
})
import {
  __resetHarmonyBridgeForTests,
  openHarmonyLegalDocument
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { ORCEA_BRAND } from '../brand/harmony-brand-config'
import harmonyI18nOverrides from '../brand/harmony-i18n-overrides.json'
import { mobileSettingsMenuGroups } from '../shims/harmony-settings-menu-items'
import { ORCEA_RELEASES_URL } from '../shims/harmony-protocol-block-screen'
import { postMobileFeedback } from '../shims/harmony-mobile-feedback-post'
import Constants from '../shims/expo-constants'
import AboutScreen from '../shims/harmony-about-screen'
import {
  buildCatalogKeyFilter,
  collectCatalogKeyEvidence,
  HARMONY_ROUTE_OVERRIDES,
  HARMONY_SOURCE_OVERRIDES,
  scopeLocaleCatalog
} from '../../scripts/build-harmony-web.mjs'

const projectRoot = resolve(import.meta.dirname, '../../..')

function installMockBridge(options?: {
  icpFilingNo?: string
  invokeAsync?: (callId: string, method: string, paramsJson: string) => void
}) {
  const asyncCalls: Array<{ callId: string; method: string; params: Record<string, unknown> }> = []
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.83.1',
        buildNumber: '8301',
        deviceModel: 'HUAWEI Mate 70',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 40, right: 0, bottom: 24, left: 0 },
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: null,
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI',
          ipAddress: '192.168.1.20'
        },
        filesDir: 'file:///harmony/files',
        cacheDir: 'file:///harmony/cache',
        icpFilingNo: options?.icpFilingNo ?? ''
      }),
    kvGetSync: () => null,
    kvSetSync: () => true,
    kvRemoveSync: () => true,
    kvGetAllKeysJson: () => '[]',
    secureGetSync: () => null,
    secureSetSync: () => true,
    secureDeleteSync: () => true,
    isSecureStoreReady: () => true,
    hapticsTrigger: () => {},
    setKeepScreenOn: () => {},
    setBackClaimActive: () => {},
    setBottomTabBarJson: () => {},
    setAppColorScheme: () => {},
    hideSplashScreen: () => {},
    startWindowMoving: () => {},
    toggleWindowMaximize: () => {},
    setWindowDragRegionsJson: () => {},
    fileReadSync: () => null,
    fileWriteSync: () => true,
    fileStatJson: () => '{"exists":false,"isDirectory":false,"size":0,"modificationTime":null}',
    fileListJson: () => '[]',
    fileMkdirSync: () => true,
    fileDeleteSync: () => true,
    fileMoveSync: () => true,
    fileCopySync: () => true,
    invokeAsync: (callId, method, paramsJson) => {
      const parsed = JSON.parse(paramsJson || '{}') as Record<string, unknown>
      asyncCalls.push({ callId, method, params: parsed })
      if (options?.invokeAsync) {
        options.invokeAsync(callId, method, paramsJson)
      } else {
        queueMicrotask(() => {
          window.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
        })
      }
    }
  }
  const g = globalThis as unknown as {
    window?: {
      OrcaHarmonyBridge?: NativeOrcaHarmonyBridge
      __orcaHarmonyCallback?: (callId: string, ok: boolean, payload: unknown) => void
      __orcaHarmonyEvent?: (eventType: string, payload: unknown) => void
      innerWidth?: number
      innerHeight?: number
    }
  }
  g.window ??= { innerWidth: 390, innerHeight: 844 }
  g.window.OrcaHarmonyBridge = bridge
  return { asyncCalls }
}

describe('Orcea branding, legal docs & AGC compliance', () => {
  beforeEach(() => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = { innerWidth: 390, innerHeight: 844 }
    __resetHarmonyBridgeForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    vi.restoreAllMocks()
  })

  it('registers all branding, onboarding, settings, and protocol block overrides', () => {
    expect(HARMONY_SOURCE_OVERRIDES.get('src/settings/about-screen')).toMatch(
      /harmony-about-screen\.tsx$/
    )
    expect(HARMONY_SOURCE_OVERRIDES.get('src/settings/mobile-settings-menu-items')).toMatch(
      /harmony-settings-menu-items\.ts$/
    )
    expect(HARMONY_SOURCE_OVERRIDES.get('src/onboarding/NotificationOnboardingPreview')).toMatch(
      /harmony-notification-onboarding-preview\.tsx$/
    )
    expect(HARMONY_SOURCE_OVERRIDES.get('src/components/host-connection/ProtocolBlockScreen')).toMatch(
      /harmony-protocol-block-screen\.tsx$/
    )
    expect(HARMONY_ROUTE_OVERRIDES.get('./mobile-onboarding.tsx')).toMatch(
      /harmony-mobile-onboarding-route\.tsx$/
    )
  })

  it('uses gelis vendor in AppScope/app.json5 and Orcea metadata in expo-constants', () => {
    installMockBridge()
    const appJson = JSON.parse(
      readFileSync(resolve(projectRoot, 'harmony-app/AppScope/app.json5'), 'utf8')
    ) as { app: { vendor: string; bundleName: string } }
    expect(appJson.app.vendor).toBe('gelis')
    expect(appJson.app.bundleName).toBe('dev.orca.hm')
    expect(Constants.expoConfig.name).toBe('Orcea')
    expect(Constants.expoConfig.slug).toBe('orca-harmony')
    expect(Constants.expoConfig.scheme).toBe('orca')
    expect(Constants.expoConfig.android.package).toBe('dev.orca.hm')
    expect(Constants.expoConfig.ios.bundleIdentifier).toBe('dev.orca.hm')
  })

  it('routes Settings Privacy Policy to native legal sheet and Support to Gelis826/orca-harmony issues', async () => {
    const { asyncCalls } = installMockBridge()
    const openExternal = vi.fn()
    const push = vi.fn()
    const [, , , helpGroup] = mobileSettingsMenuGroups({
      push,
      openExternal,
      t: (_key, fallback) => fallback
    })

    const privacy = helpGroup.find((item) => item.id === 'privacyPolicy')
    const support = helpGroup.find((item) => item.id === 'support')
    expect(privacy).toBeDefined()
    expect(privacy?.external).toBeUndefined()
    expect(support).toBeDefined()
    expect(support?.external).toBe(true)

    privacy!.onPress()
    await Promise.resolve()
    await Promise.resolve()
    expect(asyncCalls).toEqual([
      expect.objectContaining({
        method: 'system.openLegalDocument',
        params: { docType: 'privacy' }
      })
    ])
    expect(openExternal).not.toHaveBeenCalledWith('https://orca.dev/privacy')

    support!.onPress()
    expect(openExternal).toHaveBeenCalledWith('https://github.com/Gelis826/orca-harmony/issues')
  })

  it('renders AboutScreen with Orcea, upstream MIT attribution, and hides empty ICP filing number', () => {
    installMockBridge({ icpFilingNo: '' })
    const htmlNoIcp = renderToStaticMarkup(
      React.createElement(AboutScreen, {
        onBack: () => {},
        openExternal: async () => {},
        versionLabel: 'v0.0.83.1 (8301)'
      })
    )
    expect(htmlNoIcp).toContain('Orcea')
    expect(ORCEA_BRAND.appIconUrl).toBe('/__orcea-icon.png')
    expect(htmlNoIcp).toContain('aria-label="Orcea"')
    expect(htmlNoIcp).toContain(ORCEA_BRAND.repoName)
    expect(htmlNoIcp).toContain(ORCEA_BRAND.supportEmail)
    expect(htmlNoIcp).toContain('stablyai/orca')
    expect(htmlNoIcp).toContain('Copyright (c) 2026 Lovecast Inc.')
    expect(htmlNoIcp).toContain('v0.0.83.1 (8301)')
    expect(htmlNoIcp).not.toContain('beian.miit.gov.cn')
    expect(htmlNoIcp).not.toContain('@orca_build')

    const htmlWithIcp = renderToStaticMarkup(
      React.createElement(AboutScreen, {
        onBack: () => {},
        openExternal: async () => {},
        versionLabel: 'v0.0.83.1 (8301)',
        icpFilingNo: '粤ICP备2026000001号-1A'
      })
    )
    expect(htmlWithIcp).toContain('粤ICP备2026000001号-1A')
    expect(htmlWithIcp).toContain('beian.miit.gov.cn')
  })

  it('dispatches openHarmonyLegalDocument for privacy, terms, and licenses', async () => {
    const { asyncCalls } = installMockBridge()
    await openHarmonyLegalDocument('privacy')
    await openHarmonyLegalDocument('terms')
    await openHarmonyLegalDocument('licenses')
    expect(asyncCalls.map((c) => [c.method, c.params])).toEqual([
      ['system.openLegalDocument', { docType: 'privacy' }],
      ['system.openLegalDocument', { docType: 'terms' }],
      ['system.openLegalDocument', { docType: 'licenses' }]
    ])
  })

  it('points ProtocolBlockScreen releases link to Gelis826/orca-harmony/releases', () => {
    expect(ORCEA_RELEASES_URL).toBe('https://github.com/Gelis826/orca-harmony/releases')
    expect(ORCEA_RELEASES_URL).not.toContain('stablyai/orca')
  })

  it('never sends feedback reports to orca.dev/v1/feedback and removes it from SystemBridge allowlist', async () => {
    const { asyncCalls } = installMockBridge()
    const fetchSpy = vi.fn()
    const res = await postMobileFeedback(
      {
        feedback: 'sample crash log',
        submissionType: 'crash',
        appVersion: '0.0.83.1',
        platform: 'harmony'
      },
      fetchSpy
    )
    expect(res).toEqual({ ok: true })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(asyncCalls.every((c) => c.method === 'clipboard.writeText')).toBe(true)

    const systemBridgeSrc = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/bridge/SystemBridge.ets'),
      'utf8'
    )
    expect(systemBridgeSrc).not.toMatch(/hostLower\s*===\s*'orca\.dev'/)
    expect(systemBridgeSrc).not.toMatch(/parsed\.pathname\s*===\s*'\/v1\/feedback'/)
  })

  it('overrides bilingual notifications, onboarding, protocol block, and crash report i18n strings cleanly', () => {
    for (const locale of ['en', 'zh', 'zh-Hant'] as const) {
      const entry = harmonyI18nOverrides[locale]
      expect(entry.app.notifications.description).toContain('Orcea')
      expect(entry.app.notifications.description).not.toMatch(/Apple|Google/i)
      expect(entry.onboarding.onboardingPage.notificationsLine).toContain('Orcea')
      expect(entry.components.protocolBlockScreen.updateMobileTitle).toContain('Orcea')
      expect(entry.components.protocolBlockScreen.getVersion).toContain('Orcea')
      expect(entry.crashReport.uiErrorTitle).toContain('Orcea')
      expect(entry.crashReport.sendReport).not.toMatch(/^Send report$/i)
    }
  })

  it('keeps verbatim Lovecast MIT license text in native LegalDocuments.ets referencing AppBrandConfig', () => {
    const brandSrc = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/constants/AppBrandConfig.ets'),
      'utf8'
    )
    const legalSrc = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/model/LegalDocuments.ets'),
      'utf8'
    )
    expect(brandSrc).toContain('806938079@qq.com')
    expect(brandSrc).toContain('https://github.com/Gelis826/orca-harmony')
    expect(brandSrc).toContain('https://github.com/Gelis826/orca-harmony/issues')
    expect(brandSrc).toContain('https://github.com/Gelis826/orca-harmony/releases')
    expect(brandSrc).toContain("APP_ICP_FILING_NO: string = ''")
    expect(legalSrc).toContain('Copyright (c) 2026 Lovecast Inc.')
    expect(legalSrc).toContain('THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND')
    expect(legalSrc).toContain('${SUPPORT_EMAIL}')
    expect(legalSrc).toContain('${ISSUES_URL}')
    expect(legalSrc).toContain('${REPO_URL}')
  })

  it('preserves Chinese settings.menuItems and settings.menuScreen translations during locale catalog scoping', async () => {
    // Pass an empty metafile to simulate junctioned worktree paths missing from metafile lookup.
    const evidence = await collectCatalogKeyEvidence(
      { inputs: {} },
      resolve(projectRoot, 'orca-upstream/mobile')
    )
    const keep = buildCatalogKeyFilter(evidence)
    const zhCatalog = JSON.parse(
      readFileSync(resolve(projectRoot, 'orca-upstream/mobile/src/i18n/locales/zh.json'), 'utf8')
    ) as Record<string, unknown>
    const scoped = scopeLocaleCatalog(zhCatalog, keep) as {
      settings?: {
        menuItems?: Record<string, string>
        menuScreen?: Record<string, string>
      }
    }
    expect(scoped.settings?.menuItems?.appearance).toBe('外观')
    expect(scoped.settings?.menuItems?.notifications).toBe('通知')
    expect(scoped.settings?.menuItems?.voice).toBe('语音')
    expect(scoped.settings?.menuItems?.terminal).toBe('终端')
    expect(scoped.settings?.menuItems?.chat).toBe('聊天')
    expect(scoped.settings?.menuItems?.browser).toBe('浏览器')
    expect(scoped.settings?.menuItems?.troubleshooting).toBe('故障排查')
    expect(scoped.settings?.menuItems?.about).toBe('关于')
    expect(scoped.settings?.menuScreen?.privacyPolicy).toBe('隐私政策')
    expect(scoped.settings?.menuScreen?.support).toBe('支持')
  })
})
