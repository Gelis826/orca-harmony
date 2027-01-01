import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  ensureHarmonyBridgeReceivers,
  invokeHarmonyAsync,
  subscribeHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import {
  startInteractionAwareWarmup,
  WARMUP_INITIAL_DELAY_MS
} from '../entry/boot-route-preload'
import {
  createCachedScrollableResolver,
  type ScrollerCacheNodeLike
} from '../shims/gesture-handler-touch-action'
import {
  computeRefreshIndicatorVisualState,
  createTopBoundaryTouchMoveBinder,
  PULL_TRIGGER_PX
} from '../shims/harmony-refresh-control'
import {
  discoverSharedValuesWithResult,
  instrumentSharedValue,
  sameStyleSnapshot
} from '../shims/reanimated-tracker'
import * as SecureStore from '../shims/expo-secure-store'

function installBridge(overrides?: Partial<NativeOrcaHarmonyBridge>) {
  const bridge: NativeOrcaHarmonyBridge = {
    isHarmonyOS: () => true,
    getBridgeVersion: () => '1.0.0',
    getInitialStateJson: () =>
      JSON.stringify({
        bridgeVersion: '1.0.0',
        appVersion: '0.0.82.1',
        buildNumber: '8201',
        deviceModel: 'HUAWEI Mate 70 Pro',
        osVersion: '6.0.2',
        colorScheme: 'dark',
        safeAreaInsets: { top: 44, right: 0, bottom: 0, left: 0, nativeBottom: 28 },
        nativeBottomInset: 28,
        keyboardHeight: 0,
        locales: [{ languageTag: 'zh-Hans-CN', languageCode: 'zh', regionCode: 'CN' }],
        initialDeepLink: null,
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
    invokeAsync: () => {},
    ...overrides
  }
  const g = globalThis as unknown as { window?: Record<string, unknown> }
  g.window ??= {}
  g.window.OrcaHarmonyBridge = bridge
  return bridge
}

describe('P0/P1 UI & Rendering Performance Optimizations', () => {
  beforeEach(() => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = {}
    __resetHarmonyBridgeForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: unknown }).window
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  describe('[P0-1] RefreshControl boundary non-passive touchmove & direct indicator visual math', () => {
    it('attaches non-passive touchmove only while at top and avoids redundant add/remove calls', () => {
      const add = vi.fn()
      const remove = vi.fn()
      const handler = vi.fn()
      const binder = createTopBoundaryTouchMoveBinder(
        { addEventListener: add, removeEventListener: remove },
        handler
      )

      binder.sync(true)
      binder.sync(true)
      expect(binder.isAttached()).toBe(true)
      expect(add).toHaveBeenCalledTimes(1)
      expect(add).toHaveBeenCalledWith('touchmove', handler, { passive: false })

      binder.sync(false)
      binder.sync(false)
      expect(binder.isAttached()).toBe(false)
      expect(remove).toHaveBeenCalledTimes(1)
      expect(remove).toHaveBeenCalledWith('touchmove', handler)

      binder.sync(true)
      expect(add).toHaveBeenCalledTimes(2)
      binder.dispose()
      expect(binder.isAttached()).toBe(false)
      expect(remove).toHaveBeenCalledTimes(2)
    })

    it('computes indicator visibility, transform, opacity, and armed scale deterministically', () => {
      expect(computeRefreshIndicatorVisualState(0, false, false).visible).toBe(false)
      expect(computeRefreshIndicatorVisualState(2, false, false).visible).toBe(false)

      const pulling = computeRefreshIndicatorVisualState(24, false, false)
      expect(pulling.visible).toBe(true)
      expect(pulling.opacity).toBe(1)
      expect(pulling.translateY).toBe(Math.min(52, Math.round(24 * 0.8)) - 14)

      const armed = computeRefreshIndicatorVisualState(PULL_TRIGGER_PX, true, false)
      expect(armed.visible).toBe(true)
      expect(armed.scale).toBe(1.06)

      const refreshing = computeRefreshIndicatorVisualState(0, false, true)
      expect(refreshing).toEqual({ visible: true, translateY: 14, opacity: 1, scale: 1 })
    })
  })

  describe('[P0-2] GestureDetector cached scroller resolver eliminates repeated subtree scans', () => {
    it('scans querySelectorAll("div") once and serves subsequent touches from WeakMap cache in O(1)', () => {
      const contentChild: ScrollerCacheNodeLike = { scrollTop: 0, isConnected: true }
      const scroller: ScrollerCacheNodeLike = {
        scrollTop: 0,
        isConnected: true,
        style: { overflowY: 'auto' },
        contains: (other) => other === scroller || other === contentChild
      }
      contentChild.parentElement = scroller

      const querySpy = vi.fn(() => [scroller])
      const root: ScrollerCacheNodeLike = {
        scrollTop: 0,
        isConnected: true,
        contains: (other) => other === root || other === scroller || other === contentChild,
        querySelectorAll: querySpy
      }
      scroller.parentElement = root

      const isScrollableSpy = vi.fn((el: ScrollerCacheNodeLike) => el.style?.overflowY === 'auto')
      const resolver = createCachedScrollableResolver(isScrollableSpy)

      expect(resolver.resolve(root, null)).toBe(scroller)
      expect(querySpy).toHaveBeenCalledTimes(1)
      const initialChecks = isScrollableSpy.mock.calls.length
      expect(initialChecks).toBe(2) // checked root + scroller once on initial scan

      // Subsequent touches inside scroller hit the WeakMap cache without DOM traversal
      expect(resolver.resolve(root, contentChild)).toBe(scroller)
      expect(resolver.resolve(root, scroller)).toBe(scroller)
      expect(querySpy).toHaveBeenCalledTimes(1)
      expect(isScrollableSpy).toHaveBeenCalledTimes(initialChecks)

      // When the cached scroller disconnects, resolver automatically re-scans
      scroller.isConnected = false
      const replacement: ScrollerCacheNodeLike = {
        scrollTop: 0,
        isConnected: true,
        style: { overflowY: 'auto' },
        contains: (other) => other === replacement
      }
      root.contains = (other) => other === root || other === replacement
      querySpy.mockReturnValueOnce([replacement])

      expect(resolver.resolve(root, null)).toBe(replacement)
      expect(querySpy).toHaveBeenCalledTimes(2)
    })
  })

  describe('[P1-1] Reanimated style snapshot diffing skips redundant DOM style flushes', () => {
    it('discovers SharedValues while returning updater result and compares transform arrays shallowly', () => {
      const sv = instrumentSharedValue({
        _v: 12,
        get value() {
          return this._v
        }
      })

      const probed = discoverSharedValuesWithResult(() => ({
        opacity: 1,
        transform: [{ translateY: sv.value }]
      }))
      expect(probed.tracked).toEqual([sv])
      expect(probed.hasResult).toBe(true)
      expect(probed.result).toEqual({ opacity: 1, transform: [{ translateY: 12 }] })

      // Identical snapshots compare equal -> skip runner(true)
      expect(
        sameStyleSnapshot(
          { opacity: 1, transform: [{ translateY: 12 }, { scale: 1 }] },
          { opacity: 1, transform: [{ translateY: 12 }, { scale: 1 }] }
        )
      ).toBe(true)

      // Changed transform or property -> trigger runner(true)
      expect(
        sameStyleSnapshot(
          { opacity: 1, transform: [{ translateY: 12 }] },
          { opacity: 1, transform: [{ translateY: 16 }] }
        )
      ).toBe(false)
      expect(sameStyleSnapshot({ height: 0, opacity: 0 }, { height: 48, opacity: 1 })).toBe(false)
      expect(sameStyleSnapshot({ opacity: 1 }, { opacity: 1, display: 'none' })).toBe(false)
    })
  })

  describe('[P1-2] Route warmup defers past cold start, yields to user interaction, and cleans up listeners', () => {
    it('pauses warmup during active scroll/touch windows and detaches listeners on completion', async () => {
      vi.useFakeTimers()
      let nowMs = 0
      let hidden = false
      const listeners = new Map<string, Set<() => void>>()
      const win = {
        addEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
          let set = listeners.get(type)
          if (!set) {
            set = new Set()
            listeners.set(type, set)
          }
          set.add(cb as () => void)
        }),
        removeEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject) => {
          listeners.get(type)?.delete(cb as () => void)
        })
      }

      const ran: string[] = []
      const dispose = startInteractionAwareWarmup({
        queue: [
          async () => {
            ran.push('route-1')
          },
          async () => {
            ran.push('route-2')
          }
        ],
        initialDelayMs: WARMUP_INITIAL_DELAY_MS,
        interChunkDelayMs: 350,
        interactionQuietMs: 1200,
        now: () => nowMs,
        isHidden: () => hidden,
        win: win as unknown as EventTarget
      })

      expect(WARMUP_INITIAL_DELAY_MS).toBeGreaterThanOrEqual(1200)
      expect(WARMUP_INITIAL_DELAY_MS).toBeLessThanOrEqual(1500)

      // User scrolls at t = 1000ms (just before initial timer at 1400ms)
      nowMs = 1000
      for (const cb of listeners.get('scroll') ?? []) {
        cb()
      }
      await vi.advanceTimersByTimeAsync(1400)
      expect(ran).toEqual([]) // paused due to recent scroll!

      // Still quiet-waiting while hidden
      hidden = true
      nowMs = 4000
      await vi.advanceTimersByTimeAsync(1500)
      expect(ran).toEqual([])

      // Resume visible + quiet -> warms route-1 first, then route-2 after inter-chunk delay
      hidden = false
      nowMs = 6000
      await vi.advanceTimersByTimeAsync(1200)
      expect(ran).toEqual(['route-1'])

      nowMs = 7000
      await vi.advanceTimersByTimeAsync(500)
      expect(ran).toEqual(['route-1', 'route-2'])
      expect(win.removeEventListener).toHaveBeenCalledTimes(4)
      dispose()
    })
  })

  describe('[P1-3] SecureStore readiness-gated null cache & direct-object JSBridge callbacks', () => {
    it('caches missing-key null when isSecureStoreReady() is true and invalidates on write/delete', async () => {
      const store = new Map<string, string>()
      const getSpy = vi.fn((k: string) => (store.has(k) ? store.get(k)! : null))
      let ready = false
      installBridge({
        isSecureStoreReady: () => ready,
        secureGetSync: getSpy,
        secureSetSync: (k, v) => {
          store.set(k, v)
          return true
        },
        secureDeleteSync: (k) => {
          store.delete(k)
          return true
        }
      })

      // Not ready yet -> null is NOT cached
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(getSpy).toHaveBeenCalledTimes(2)

      // Now HUKS is ready -> null IS cached, eliminating repeated AssetStore IPCs
      ready = true
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(getSpy).toHaveBeenCalledTimes(3)

      // Writing invalidates null cache and caches new value
      await SecureStore.setItemAsync('missing_key', 'tok-123')
      expect(await SecureStore.getItemAsync('missing_key')).toBe('tok-123')
      expect(getSpy).toHaveBeenCalledTimes(3)

      // Deleting clears value cache and re-queries once (then caches null again)
      await SecureStore.deleteItemAsync('missing_key')
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(await SecureStore.getItemAsync('missing_key')).toBeNull()
      expect(getSpy).toHaveBeenCalledTimes(4)
    })

    it('accepts pre-parsed JS objects in __orcaHarmonyCallback and __orcaHarmonyEvent without double JSON.parse', async () => {
      const events: Array<unknown> = []
      const unsub = subscribeHarmonyEvent('keyboardHeightChange', (payload) => {
        events.push(payload)
      })
      ensureHarmonyBridgeReceivers()

      // Direct object event (no JSON string)
      window.__orcaHarmonyEvent?.('keyboardHeightChange', { height: 280 })
      // Backwards-compatible string event
      window.__orcaHarmonyEvent?.('keyboardHeightChange', '{"height":0}')
      expect(events).toEqual([{ height: 280 }, { height: 0 }])

      // Direct object success & error callbacks
      installBridge({
        invokeAsync: (callId, method) => {
          queueMicrotask(() => {
            if (method === 'network.getIpAddress') {
              window.__orcaHarmonyCallback?.(callId, true, { ip: '10.0.0.8' })
            } else {
              window.__orcaHarmonyCallback?.(callId, false, { message: 'direct-err' })
            }
          })
        }
      })

      await expect(invokeHarmonyAsync('network.getIpAddress', {})).resolves.toEqual({
        ip: '10.0.0.8'
      })
      await expect(invokeHarmonyAsync('system.openAppSettings', {})).rejects.toThrow('direct-err')
      unsub()
    })
  })
})
