import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { resolveHarmonyDefaultTouchAction } from '../shims/gesture-handler-touch-action'
import { addExpoTwoWayAudioEventListener } from '../shims/expo-two-way-audio'
import * as SecureStore from '../shims/expo-secure-store'
import * as Linking from '../shims/expo-linking'
import {
  buildWebViewSandboxAttr,
  instrumentSrcDocHtml
} from '../shims/react-native-webview'
import {
  findFallbackAvoidanceTarget,
  startHarmonyFallbackKeyboardAvoidance
} from '../shims/harmony-fallback-keyboard-avoidance'
import {
  registerHarmonyBackHandler,
  __resetBackClaimsForTests
} from '../shims/harmony-back-claim'
import { ImageActionRefusedError as HarmonyImageActionRefusedError } from '../shims/harmony-image-actions'
import { ImageActionRefusedError as UpstreamImageActionRefusedError } from '../../../orca-upstream/mobile/src/platform/image-actions/image-actions-contract'
import {
  __resetMemFsForTests,
  File,
  FileMode,
  registerRemoteVirtualFile
} from '../shims/expo-file-system'
import AsyncStorage from '../shims/async-storage'
import { Platform as HarmonyTransportPlatform } from '../shims/harmony-transport-platform'
import { createPullRefreshGestureController } from '../shims/harmony-refresh-control'
import {
  discoverSharedValues,
  instrumentSharedValue
} from '../shims/reanimated-tracker'
import {
  HARMONY_SOURCE_OVERRIDES,
  HARMONY_TRANSPORT_PLATFORM_MODULES
} from '../../scripts/build-harmony-web.mjs'

function installMockBridge(
  overrides?: Partial<NativeOrcaHarmonyBridge>,
  initialDeepLink: string | null = null
) {
  const asyncCalls: Array<{ callId: string; method: string; params: Record<string, unknown> }> = []
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.81.2',
        buildNumber: '8102',
        deviceModel: 'HUAWEI Mate 70 Pro',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 44, right: 0, bottom: 0, left: 0 },
        nativeBottomInset: 36,
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink,
        networkState: {
          isConnected: true,
          isInternetReachable: true,
          type: 'WIFI',
          ipAddress: '192.168.1.10'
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
    isSecureStoreReady: () => false,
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
      asyncCalls.push({ callId, method, params: JSON.parse(paramsJson) })
    },
    ...overrides
  }
  const g = globalThis as unknown as {
    window?: Record<string, unknown>
  }
  g.window ??= {}
  g.window.OrcaHarmonyBridge = bridge
  return { bridge, asyncCalls }
}

describe('Round 2 Red-Team Fixes (H1-H7, M1-M10, L1-L4)', () => {
  beforeEach(() => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = {}
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    Linking.__resetLinkingForTests()
    __resetBackClaimsForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetMemFsForTests()
    Linking.__resetLinkingForTests()
    __resetBackClaimsForTests()
    delete (globalThis as unknown as { window?: unknown }).window
    vi.restoreAllMocks()
  })

  describe('[H1] RNGH v3 GestureDetector default touchAction resolution', () => {
    it('returns "pan-x pan-y" for long-press-activated Pan gestures wrapping a scrollable list (MobileDiffReviewLines)', () => {
      const longPressPan = {
        handlerName: 'PanGestureHandler',
        config: { activateAfterLongPress: 250 }
      }
      const FakeFlatList = () => null
      FakeFlatList.displayName = 'FlatList'
      const diffListChild = React.createElement(
        'div',
        null,
        React.createElement(FakeFlatList, { data: [], renderItem: () => null } as Record<
          string,
          unknown
        >)
      )
      expect(resolveHarmonyDefaultTouchAction(longPressPan, diffListChild, undefined)).toBe(
        'pan-x pan-y'
      )
    })

    it('preserves undefined (default none) for leaf long-press drag handles (DragReorderRow grip)', () => {
      const longPressPan = {
        handlerName: 'PanGestureHandler',
        config: { activateAfterLongPress: 250 }
      }
      const grip = React.createElement('div', { 'aria-label': 'Drag to reorder' }, 'grip')
      expect(resolveHarmonyDefaultTouchAction(longPressPan, grip, undefined)).toBeUndefined()
    })

    it('returns "pan-y" for Pan gestures simultaneous with a nested Native scroll detector (BottomDrawer/Sheet)', () => {
      const nativeScroll = { handlerName: 'NativeViewGestureHandler', config: {} }
      const pan = {
        handlerName: 'PanGestureHandler',
        config: { simultaneousWith: [nativeScroll] }
      }
      const nestedChild = React.createElement(
        'div',
        null,
        React.createElement('div', { gesture: nativeScroll } as Record<string, unknown>)
      )
      expect(resolveHarmonyDefaultTouchAction(pan, nestedChild, undefined)).toBe('pan-y')
    })

    it('preserves undefined (default none) for drag-only grabber handles without a nested Native scroll detector', () => {
      const nativeScroll = { handlerName: 'NativeViewGestureHandler', config: {} }
      const pan = {
        handlerName: 'PanGestureHandler',
        config: { simultaneousWith: [nativeScroll] }
      }
      const grabber = React.createElement('div', null, 'handle')
      expect(resolveHarmonyDefaultTouchAction(pan, grabber, undefined)).toBeUndefined()
    })

    it('never overrides an explicit caller touchAction', () => {
      const longPressPan = {
        handlerName: 'PanGestureHandler',
        config: { activateAfterLongPress: 250 }
      }
      expect(resolveHarmonyDefaultTouchAction(longPressPan, null, 'none')).toBe('none')
    })
  })

  describe('[H2] Two-way audio interruption event mapping', () => {
    it('maps native "begin"/"end" to upstream "began"/"ended" contract', () => {
      installMockBridge()
      const events: Array<string> = []
      const sub = addExpoTwoWayAudioEventListener('onAudioInterruption', (event) => {
        events.push(event.data)
      })

      emitHarmonyEvent('audioInterruption', { type: 'begin', shouldResume: false })
      emitHarmonyEvent('audioInterruption', { type: 'end', shouldResume: true })
      sub.remove()

      expect(events).toEqual(['began', 'ended'])
    })
  })

  describe('[H3] SecureStore must not permanently cache null across cold-start HUKS init', () => {
    it('re-queries native bridge when earlier read returned null and caches once non-null', async () => {
      let currentSecret: string | null = null
      const secureGetSpy = vi.fn(() => currentSecret)
      const secureDeleteSpy = vi.fn(() => {
        currentSecret = null
        return true
      })
      installMockBridge({
        secureGetSync: secureGetSpy,
        secureDeleteSync: secureDeleteSpy
      })

      expect(await SecureStore.getItemAsync('relay_token')).toBeNull()
      expect(secureGetSpy).toHaveBeenCalledTimes(1)

      // HUKS finishes unwrapping DEK; subsequent read must hit native bridge and return secret
      currentSecret = 'super-secret-token'
      expect(await SecureStore.getItemAsync('relay_token')).toBe('super-secret-token')
      expect(secureGetSpy).toHaveBeenCalledTimes(2)

      // Non-null value is cached on subsequent reads
      expect(await SecureStore.getItemAsync('relay_token')).toBe('super-secret-token')
      expect(secureGetSpy).toHaveBeenCalledTimes(2)

      // Delete clears cache so subsequent read re-queries native bridge
      await SecureStore.deleteItemAsync('relay_token')
      expect(await SecureStore.getItemAsync('relay_token')).toBeNull()
      expect(secureGetSpy).toHaveBeenCalledTimes(3)
    })
  })

  describe('[H4] + [L4] expo-linking idempotent getInitialURL and createURL queryParams', () => {
    it('returns the same initial deep link across multiple callers until explicitly cleared', async () => {
      installMockBridge({}, 'orca://pair?code=ABC123')

      const first = await Linking.getInitialURL()
      const second = await Linking.getInitialURL()
      expect(first).toBe('orca://pair?code=ABC123')
      expect(second).toBe('orca://pair?code=ABC123')

      Linking.clearInitialURL()
      expect(await Linking.getInitialURL()).toBeNull()
    })

    it('serializes queryParams in createURL including arrays and skips undefined values', () => {
      const url = Linking.createURL('auth/callback', {
        scheme: 'orca',
        queryParams: {
          code: 'xyz',
          tag: ['a', 'b'],
          ignored: undefined
        }
      })
      expect(url).toBe('orca://auth/callback?code=xyz&tag=a&tag=b')
    })
  })

  describe('[H5] react-native-webview srcDoc sandbox isolation and ReactNativeWebView bridge', () => {
    it('omits allow-same-origin for inline srcDoc while keeping it for remote URIs', () => {
      const srcDocSandbox = buildWebViewSandboxAttr(false, true)
      expect(srcDocSandbox).not.toContain('allow-same-origin')
      expect(srcDocSandbox).not.toContain('allow-top-navigation')
      expect(srcDocSandbox).toContain('allow-scripts')

      const remoteSandbox = buildWebViewSandboxAttr(false, false)
      expect(remoteSandbox).toContain('allow-same-origin')
      expect(remoteSandbox).not.toContain('allow-top-navigation')
    })

    it('injects ReactNativeWebView.postMessage and postMessage eval bridge into srcDoc HTML', () => {
      const html = '<!doctype html><html><head><title>Preview</title></head><body>hi</body></html>'
      const instrumented = instrumentSrcDocHtml(html, 'wv_test_42')
      expect(instrumented).toContain('window.ReactNativeWebView={postMessage:')
      expect(instrumented).toContain('__orcaWvChannel')
      expect(instrumented).toContain('__orcaWvEval')
      expect(instrumented).toContain('"wv_test_42"')
    })
  })

  describe('[H7] Global fallback keyboard avoidance target resolution', () => {
    it('selects unprotected textarea and skips inputs inside self-avoiding containers', () => {
      const makeEl = (tag: string, attrs: Record<string, string> = {}, parent: unknown = null) => ({
        tagName: tag,
        style: { overflowY: 'visible', paddingBottom: '', boxSizing: '' },
        parentElement: parent,
        closest(selector: string) {
          const tokens = selector.split(',').map((s) => s.trim())
          let cur: Record<string, unknown> | null = this as unknown as Record<string, unknown>
          while (cur) {
            const curAttrs = (cur.__attrs as Record<string, string>) ?? {}
            for (const tok of tokens) {
              if (tok === '[data-harmony-kav="true"]' && curAttrs['data-harmony-kav'] === 'true') {
                return cur
              }
              if (tok === '[aria-modal="true"]' && curAttrs['aria-modal'] === 'true') {
                return cur
              }
              if (
                tok === '.orca-terminal-document-host' &&
                curAttrs['class'] === 'orca-terminal-document-host'
              ) {
                return cur
              }
            }
            cur = (cur.parentElement as Record<string, unknown> | null) ?? null
          }
          return null
        },
        __attrs: attrs
      })

      const plainTextarea = makeEl('TEXTAREA')
      expect(findFallbackAvoidanceTarget(plainTextarea as unknown as HTMLElement)).toBe(plainTextarea)

      const kavWrapper = makeEl('DIV', { 'data-harmony-kav': 'true' })
      const protectedTextarea = makeEl('TEXTAREA', {}, kavWrapper)
      expect(findFallbackAvoidanceTarget(protectedTextarea as unknown as HTMLElement)).toBeNull()

      const modalWrapper = makeEl('DIV', { 'aria-modal': 'true' })
      const modalInput = makeEl('INPUT', {}, modalWrapper)
      expect(findFallbackAvoidanceTarget(modalInput as unknown as HTMLElement)).toBeNull()

      const termWrapper = makeEl('DIV', { class: 'orca-terminal-document-host' })
      const termTextarea = makeEl('TEXTAREA', {}, termWrapper)
      expect(findFallbackAvoidanceTarget(termTextarea as unknown as HTMLElement)).toBeNull()
    })

    it('is safe to call startHarmonyFallbackKeyboardAvoidance in non-DOM environments', () => {
      const stop = startHarmonyFallbackKeyboardAvoidance()
      expect(typeof stop).toBe('function')
      stop()
    })
  })

  describe('[M4] Unhandled root back press moves app to background', () => {
    it('invokes system.moveToBackground when at root "/" and all active claims return false', () => {
      const { asyncCalls } = installMockBridge()
      const g = globalThis as unknown as {
        window?: Record<string, unknown>
      }
      g.window!.location = { pathname: '/' }
      g.window!.history = { length: 1, back: vi.fn() }

      const unregister = registerHarmonyBackHandler(() => false, 'default-pop')
      emitHarmonyEvent('backPress', {})
      unregister()

      expect(asyncCalls.some((c) => c.method === 'system.moveToBackground')).toBe(true)
    })
  })

  describe('[M5] ImageActionRefusedError single class identity', () => {
    it('re-exports upstream ImageActionRefusedError so instanceof checks succeed across modules', () => {
      expect(HarmonyImageActionRefusedError).toBe(UpstreamImageActionRefusedError)
      const err = new HarmonyImageActionRefusedError('photos-access-denied', 'denied')
      expect(err instanceof UpstreamImageActionRefusedError).toBe(true)
      expect(err instanceof HarmonyImageActionRefusedError).toBe(true)
      expect(err.reason).toBe('photos-access-denied')
    })
  })

  describe('[M7] Reanimated v4 SharedValue instrumentation regression (read-only .get)', () => {
    it('instruments real Reanimated v4 makeMutable shape with non-configurable/non-writable .get without throwing and tracks both .value and .get()', () => {
      let raw = 10
      const mutable: { value: number; get(): number; set(v: number): void } = {
        get value() {
          return raw
        },
        set value(v: number) {
          raw = v
        },
        get() {
          return mutable.value
        },
        set(v: number) {
          mutable.value = v
        }
      }
      // Exact descriptor set applied by react-native-reanimated/lib/module/mutables.js
      Object.defineProperties(mutable, {
        get: { configurable: false, enumerable: false, writable: false },
        set: { configurable: false, enumerable: false, writable: false }
      })

      expect(() => instrumentSharedValue(mutable)).not.toThrow()
      // Idempotent second call must also never throw
      expect(() => instrumentSharedValue(mutable)).not.toThrow()

      const trackedViaGet = discoverSharedValues(() => mutable.get())
      expect(trackedViaGet).toEqual([mutable])

      const trackedViaValue = discoverSharedValues(() => mutable.value)
      expect(trackedViaValue).toEqual([mutable])
    })

    it('tracks conditional-branch SharedValues incrementally via union and survives frozen objects', () => {
      const svA = instrumentSharedValue({
        _v: 1,
        get value() {
          return this._v
        }
      })
      const svB = instrumentSharedValue({
        _v: 2,
        get value() {
          return this._v
        }
      })
      const frozen = Object.freeze({ value: 42, get: () => 42 })
      expect(() => instrumentSharedValue(frozen)).not.toThrow()

      let branch = false
      const first = discoverSharedValues(() => (branch ? svB.value : svA.value), null)
      expect(first).toEqual([svA])

      branch = true
      const second = discoverSharedValues(() => (branch ? svB.value : svA.value), first)
      expect(second).toEqual([svA, svB])
    })
  })

  describe('[M9] expo-file-system FileHandle offset, Append/ReadWrite modes, and streaming sync guard', () => {
    it('supports FileHandle.offset get/set and preserves existing bytes in Append and ReadWrite modes', async () => {
      const file = new File('file:///test/append-rw.bin')
      file.write(new Uint8Array([1, 2, 3, 4]))

      const appendHandle = file.open(FileMode.Append)
      expect(appendHandle.offset).toBe(4)
      await appendHandle.writeBytes(new Uint8Array([5, 6]))
      expect(appendHandle.offset).toBe(6)
      appendHandle.close()
      expect(Array.from(file.bytesSync())).toEqual([1, 2, 3, 4, 5, 6])

      const rwHandle = file.open(FileMode.ReadWrite)
      rwHandle.offset = 2
      await rwHandle.writeBytes(new Uint8Array([30, 40]))
      rwHandle.close()
      expect(Array.from(file.bytesSync())).toEqual([1, 2, 30, 40, 5, 6])
    })

    it('throws an explicit async-guidance error on synchronous reads of uncached streaming __sandbox-media/ URIs', () => {
      const streamUrl = 'https://orca.harmony.local/__sandbox-media/abcdef0123456789abcdef0123456789'
      registerRemoteVirtualFile(streamUrl, { size: 1024, mimeType: 'application/octet-stream' })
      const file = new File(streamUrl)

      expect(() => file.bytesSync()).toThrow(/streaming/i)
      expect(() => file.textSync()).toThrow(/streaming/i)
    })
  })

  describe('[L2] RefreshControl controller state allows lazy non-passive touchmove attachment', () => {
    it('stays in idle phase when touch starts mid-list and enters pending only at top of list', () => {
      const scroller = {
        scrollTop: 120,
        scrollHeight: 2000,
        clientHeight: 600,
        parentElement: null as unknown as never,
        firstElementChild: null
      }
      const wrapper = {
        scrollTop: 0,
        scrollHeight: 600,
        clientHeight: 600,
        parentElement: null,
        firstElementChild: scroller,
        children: [scroller]
      }
      scroller.parentElement = wrapper as unknown as never

      const controller = createPullRefreshGestureController(wrapper, {
        isEnabled: () => true,
        isRefreshing: () => false,
        onPullChange: vi.fn(),
        onTriggerHaptic: vi.fn(),
        onRefresh: vi.fn(),
        getDocumentScrollTop: () => 0
      })

      controller.onTouchStart({ touches: [{ clientX: 50, clientY: 100 }], target: scroller })
      expect(controller.getState().phase).toBe('idle')

      scroller.scrollTop = 0
      controller.onTouchStart({ touches: [{ clientX: 50, clientY: 100 }], target: scroller })
      expect(controller.getState().phase).toBe('pending')

      controller.onTouchEnd()
      expect(controller.getState().phase).toBe('idle')
    })
  })

  describe('[L4] AsyncStorage kvSetSync error check, Platform.Version, and bundler overrides', () => {
    it('rejects and avoids poisoning cache when native kvSetSync returns false', async () => {
      installMockBridge({
        kvSetSync: () => false
      })
      await expect(AsyncStorage.setItem('quota_key', 'huge')).rejects.toThrow(/kvSetSync failed/i)
      expect(await AsyncStorage.getItem('quota_key')).toBeNull()
    })

    it('exposes real osVersion on harmony-transport-platform', () => {
      installMockBridge()
      expect(HarmonyTransportPlatform.Version).toBe('6.0.2')
    })

    it('registers Round 2 bundler overrides and diagnostics transport-platform whitelist', () => {
      const keyboardOverride = HARMONY_SOURCE_OVERRIDES.get(
        'src/platform/keyboard/keyboard-close-blur'
      )
      expect(keyboardOverride?.replace(/\\/g, '/').endsWith('src/shims/harmony-keyboard-close-blur.ts')).toBe(
        true
      )
      expect(
        HARMONY_TRANSPORT_PLATFORM_MODULES.has('src/diagnostics/native-diagnostics-operations')
      ).toBe(true)
      expect(
        HARMONY_TRANSPORT_PLATFORM_MODULES.has('src/diagnostics/use-troubleshoot-diagnostics')
      ).toBe(true)
    })
  })
})
