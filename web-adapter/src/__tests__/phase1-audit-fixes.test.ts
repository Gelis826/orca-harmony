import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { hostOs } from '../shims/harmony-host-os'
import {
  isAndroidUserAgent,
  reportedLiveInputComposing
} from '../shims/harmony-live-input-composing-range'
import AccessibilityInfo from '../shims/harmony-accessibility-info'
import Keyboard, { __resetHarmonyKeyboardForTests } from '../shims/harmony-keyboard'
import Share from '../shims/harmony-share'
import {
  __getVirtualFileCacheStatsForTests,
  __resetMemFsForTests,
  Directory,
  File,
  registerVirtualFileBytes
} from '../shims/expo-file-system'
import {
  __resetAppStateForTests,
  AppState,
  startHarmonyAppStateBridge
} from '../shims/harmony-app-state'
import { scheduleNotificationAsync } from '../shims/expo-notifications'
import { publishShellKeyboardSource } from '../../../orca-upstream/mobile/src/platform/keyboard/keyboard-occlusion.web'
import { onPageAppInactive } from '../../../orca-upstream/mobile/src/mobile-web-shell/bridge/page-lifecycle/bridge-app-inactive'
import {
  HARMONY_SOURCE_OVERRIDES,
  HARMONY_TRANSPORT_PLATFORM_MODULES
} from '../../scripts/build-harmony-web.mjs'

function installMockHarmonyBridge(
  asyncHandler?: (callId: string, method: string, paramsJson: string) => void
) {
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.2',
        buildNumber: '8102',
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
        cacheDir: 'file:///harmony/cache'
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
      asyncHandler?.(callId, method, paramsJson)
    }
  }
  const win = globalThis as unknown as {
    window?: {
      OrcaHarmonyBridge?: NativeOrcaHarmonyBridge
      __orcaHarmonyCallback?: (callId: string, ok: boolean, payloadJson: string) => void
      __orcaHarmonyEvent?: (eventType: string, payloadJson: string) => void
      innerWidth?: number
      innerHeight?: number
    }
  }
  win.window ??= { innerWidth: 390, innerHeight: 844 }
  win.window.OrcaHarmonyBridge = bridge
  return bridge
}

describe('Phase 1 HarmonyOS audit fixes', () => {
  const originalUA = globalThis.navigator?.userAgent ?? ''

  beforeEach(() => {
    const g = globalThis as unknown as {
      window?: Record<string, unknown>
      document?: Record<string, unknown>
    }
    g.window = { innerWidth: 390, innerHeight: 844 }
    g.document = { addEventListener: () => {}, removeEventListener: () => {} }
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetAppStateForTests()
    __resetHarmonyKeyboardForTests()
    publishShellKeyboardSource(null)
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    __resetAppStateForTests()
    __resetHarmonyKeyboardForTests()
    publishShellKeyboardSource(null)
    delete (globalThis as unknown as { window?: unknown }).window
    delete (globalThis as unknown as { document?: unknown }).document
    Object.defineProperty(globalThis.navigator, 'userAgent', {
      value: originalUA,
      configurable: true
    })
  })

  describe('P1-1: HarmonyOS UA detection (hostOs & live-input-composing-range)', () => {
    it('treats active HarmonyOS bridge as android', () => {
      installMockHarmonyBridge()
      expect(hostOs()).toBe('android')
      expect(isAndroidUserAgent()).toBe(true)
      expect(reportedLiveInputComposing(true)).toBeUndefined()
      expect(reportedLiveInputComposing(false)).toBe(false)
    })

    it('detects OpenHarmony / HarmonyOS User-Agent even without bridge', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 ArkWeb/4.1 Mobile',
        configurable: true
      })
      expect(hostOs()).toBe('android')
      expect(isAndroidUserAgent()).toBe(true)
    })

    it('preserves standard desktop web detection when not HarmonyOS', () => {
      Object.defineProperty(navigator, 'userAgent', {
        value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/132.0.0.0',
        configurable: true
      })
      expect(hostOs()).toBe('web')
      expect(isAndroidUserAgent()).toBe(false)
      expect(reportedLiveInputComposing(true)).toBe(true)
    })
  })

  describe('P2-3: AccessibilityInfo shim', () => {
    it('reports screen reader as disabled instead of RNW unconditional true', async () => {
      expect(await AccessibilityInfo.isScreenReaderEnabled()).toBe(false)
      expect(await AccessibilityInfo.isBoldTextEnabled()).toBe(false)
      expect(await AccessibilityInfo.getRecommendedTimeoutMillis(3000)).toBe(3000)
      const sub = AccessibilityInfo.addEventListener('screenReaderChanged', () => {})
      expect(() => sub.remove()).not.toThrow()
    })
  })

  describe('P2-4: Keyboard shim driven by HarmonyOS keyboardHeightChange', () => {
    it('fires keyboardDidShow and keyboardDidHide immediately and reports isVisible/metrics', () => {
      let currentHeight = 0
      const subs = new Set<(h: number) => void>()
      publishShellKeyboardSource({
        read: () => currentHeight,
        motionMs: () => undefined,
        move: () => undefined,
        subscribe: (fn) => {
          subs.add(fn)
          return () => subs.delete(fn)
        }
      })

      const shown = vi.fn()
      const hidden = vi.fn()
      const subShow = Keyboard.addListener('keyboardDidShow', shown)
      const subHide = Keyboard.addListener('keyboardDidHide', hidden)

      expect(Keyboard.isVisible()).toBe(false)
      expect(Keyboard.metrics()).toBeUndefined()

      currentHeight = 312
      subs.forEach((fn) => fn(312))
      expect(Keyboard.isVisible()).toBe(true)
      expect(Keyboard.metrics()?.height).toBe(312)
      expect(shown).toHaveBeenCalledTimes(1)
      expect(shown.mock.calls[0]?.[0]?.endCoordinates?.height).toBe(312)

      currentHeight = 0
      subs.forEach((fn) => fn(0))
      expect(Keyboard.isVisible()).toBe(false)
      expect(hidden).toHaveBeenCalledTimes(1)

      subShow.remove()
      subHide.remove()
    })
  })

  describe('P2-9: Share shim', () => {
    it('bridges Share.share to HarmonyOS media.shareText', async () => {
      const calls: Array<{ method: string; params: Record<string, unknown> }> = []
      installMockHarmonyBridge((callId, method, paramsJson) => {
        calls.push({ method, params: JSON.parse(paramsJson) })
        window.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
      })

      const res = await Share.share({ title: 'Setup', message: '{"client_id":"abc"}' })
      expect(res).toEqual({ action: 'sharedAction' })
      expect(calls).toHaveLength(1)
      expect(calls[0]).toEqual({
        method: 'media.shareText',
        params: { title: 'Setup', text: '{"client_id":"abc"}' }
      })
    })
  })

  describe('P0-4 & P2-9: expo-file-system base64 write, LRU eviction & Directory.copy', () => {
    it('writes decoded binary bytes when encoding is base64', async () => {
      const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      const b64 = Buffer.from(pngMagic).toString('base64')
      const file = new File('file:///test/staged.png')
      await file.write(b64, { encoding: 'base64' })

      const readBack = await file.bytes()
      expect(Array.from(readBack)).toEqual(Array.from(pngMagic))
    })

    it('evicts oldest virtualUriBytes entries past LRU entry cap', () => {
      for (let i = 0; i < 25; i += 1) {
        registerVirtualFileBytes(`file:///picked/${i}.bin`, new Uint8Array([i]))
      }
      const stats = __getVirtualFileCacheStatsForTests()
      expect(stats.count).toBeLessThanOrEqual(20)
      expect(new File('file:///picked/0.bin').exists).toBe(false)
      expect(new File('file:///picked/24.bin').exists).toBe(true)
    })

    it('recursively copies directories in fallback FS', async () => {
      const srcDir = new Directory('file:///src-tree')
      srcDir.create({ intermediates: true, idempotent: true })
      const nested = new Directory('file:///src-tree/sub')
      nested.create({ intermediates: true, idempotent: true })
      await new File('file:///src-tree/sub/hello.txt').write('world')

      const dstDir = new Directory('file:///dst-tree')
      await srcDir.copy(dstDir)
      expect(await new File('file:///dst-tree/sub/hello.txt').text()).toBe('world')
    })
  })

  describe('P0-2: AppState emits pageAppInactive on background/inactive transition', () => {
    it('notifies onPageAppInactive listeners when leaving foreground', () => {
      installMockHarmonyBridge()
      startHarmonyAppStateBridge()
      const onInactive = vi.fn()
      const unsub = onPageAppInactive(onInactive)

      expect(AppState.currentState).toBe('active')
      emitHarmonyEvent('appStateChange', { state: 'background' })
      expect(onInactive).toHaveBeenCalledTimes(1)

      emitHarmonyEvent('appStateChange', { state: 'active' })
      emitHarmonyEvent('appStateChange', { state: 'inactive' })
      expect(onInactive).toHaveBeenCalledTimes(2)
      unsub()
    })
  })

  describe('P1-7: Local silent notification parameter forwarding', () => {
    it('forwards sound: false when notification content disables sound', async () => {
      const sent: Array<Record<string, unknown>> = []
      installMockHarmonyBridge((callId, method, paramsJson) => {
        if (method === 'notification.scheduleLocal') {
          const parsed = JSON.parse(paramsJson) as Record<string, unknown>
          sent.push(parsed)
          window.__orcaHarmonyCallback?.(
            callId,
            true,
            JSON.stringify({ identifier: parsed.identifier })
          )
        }
      })

      await scheduleNotificationAsync({
        identifier: 'silent-1',
        content: { title: 'Orca', body: 'Quiet alert', sound: false }
      })
      await scheduleNotificationAsync({
        identifier: 'loud-1',
        content: { title: 'Orca', body: 'Normal alert', sound: 'default' }
      })

      expect(sent[0]?.sound).toBe(false)
      expect(sent[1]?.sound).toBe(true)
    })
  })

  describe('Build wiring invariants', () => {
    it('whitelists native-query-persistence and overrides host-os / live-input-composing-range', () => {
      expect(HARMONY_TRANSPORT_PLATFORM_MODULES.has('src/query/native-query-persistence')).toBe(true)
      expect(HARMONY_SOURCE_OVERRIDES.has('src/platform/host-os')).toBe(true)
      expect(HARMONY_SOURCE_OVERRIDES.has('src/platform/text-input/live-input-composing-range')).toBe(
        true
      )
    })
  })
})
