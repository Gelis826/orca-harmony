import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetHarmonyBridgeForTests,
  emitHarmonyEvent
} from '../bridge/harmony-bridge-client'
import type { NativeOrcaHarmonyBridge } from '../bridge/harmony-bridge-protocol'
import { findFallbackAvoidanceTarget } from '../shims/harmony-fallback-keyboard-avoidance'
import {
  createVerticalDrawerTopDragGuard,
  isLongPressScrollContainerGesture,
  isVerticalDrawerSimultaneousPan,
  resolveHarmonyDefaultTouchAction
} from '../shims/gesture-handler-touch-action'
import {
  __resetHomeOverlayInsetForTests,
  getHomeFullBleedBottom,
  getLatestKeyboardHeight,
  getLatestNativeBottomInset,
  getVisibleHarmonyModalCount,
  registerVisibleHarmonyModal,
  resolveEffectiveHarmonySafeAreaInsets,
  resolveHomeTabBarRenderMode,
  setHomeFullBleedBottom,
  setLatestHarmonyModalMetrics,
  subscribeHomeOverlayNeedsBottomInset,
  subscribeVisibleHarmonyModalCount
} from '../shims/harmony-home-overlay-inset'
import {
  createPullRefreshGestureController,
  hasBlockingStartAncestor,
  type ScrollableElementLike
} from '../shims/harmony-refresh-control'
import {
  __resetAppearanceForTests,
  setMobileAppearancePreference,
  startMobileAppearance
} from '../shims/harmony-mobile-appearance'
import { getMobileColorScheme } from '../../../orca-upstream/mobile/src/theme/mobile-theme'
import { postMobileFeedback } from '../shims/harmony-mobile-feedback-post'
import { phoneSharedAgentCloud } from '../shims/harmony-phone-shared-agent-cloud'
import { HARMONY_SOURCE_OVERRIDES } from '../../scripts/build-harmony-web.mjs'
import { createLatestCallbackProxy } from '../shims/reanimated-tracker'

function installMockBridge(overrides?: Partial<NativeOrcaHarmonyBridge>) {
  const asyncCalls: Array<{ callId: string; method: string; params: Record<string, unknown> }> = []
  const kv = new Map<string, string>()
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
        colorScheme: 'light',
        safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0, nativeBottom: 28 },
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
    kvGetSync: (k) => (kv.has(k) ? kv.get(k)! : null),
    kvSetSync: (k, v) => {
      kv.set(k, v)
      return true
    },
    kvRemoveSync: (k) => {
      kv.delete(k)
      return true
    },
    kvGetAllKeysJson: () => JSON.stringify([...kv.keys()]),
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
      asyncCalls.push({ callId, method, params: JSON.parse(paramsJson) })
    },
    ...overrides
  }
  const g = globalThis as unknown as {
    window?: Record<string, unknown>
  }
  g.window ??= {}
  g.window.OrcaHarmonyBridge = bridge
  return { bridge, asyncCalls, kv }
}

describe('Round 3 Red-Team Fixes (R3-C1, R3-H1..H5, R3-M1..M4, R3-L1..L3)', () => {
  beforeEach(() => {
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = { innerHeight: 844 }
    __resetHarmonyBridgeForTests()
    __resetHomeOverlayInsetForTests()
    __resetAppearanceForTests('light')
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    __resetHomeOverlayInsetForTests()
    delete (globalThis as unknown as { window?: unknown }).window
    vi.restoreAllMocks()
  })

  describe('[R3-C1] Fallback keyboard avoidance never collapses fixed-height textareas or stretches flex rows', () => {
    function makeFakeEl(opts: {
      tag: string
      height?: number
      overflowY?: string
      flexDirection?: string
      display?: string
      parent?: Record<string, unknown> | null
    }) {
      const el: Record<string, unknown> = {
        tagName: opts.tag,
        style: {
          overflowY: opts.overflowY ?? 'visible',
          flexDirection: opts.flexDirection ?? '',
          display: opts.display ?? '',
          paddingBottom: '',
          boxSizing: ''
        },
        parentElement: opts.parent ?? null,
        getBoundingClientRect: () => ({ height: opts.height ?? 0, width: 360 }),
        closest: () => null
      }
      return el
    }

    it('targets outer vertical ScrollView instead of a fixed-height form <textarea>', () => {
      const scrollContainer = makeFakeEl({ tag: 'DIV', height: 700, overflowY: 'auto' })
      const formField = makeFakeEl({ tag: 'DIV', height: 96, parent: scrollContainer })
      const textarea = makeFakeEl({ tag: 'TEXTAREA', height: 90, parent: formField })

      expect(findFallbackAvoidanceTarget(textarea as unknown as HTMLElement)).toBe(scrollContainer)
    })

    it('targets a full-screen self-scrolling editor <textarea> when no outer ScrollView exists', () => {
      const editContainer = makeFakeEl({ tag: 'DIV', height: 760 })
      const fullScreenTextarea = makeFakeEl({ tag: 'TEXTAREA', height: 720, parent: editContainer })

      expect(findFallbackAvoidanceTarget(fullScreenTextarea as unknown as HTMLElement)).toBe(
        fullScreenTextarea
      )
    })

    it('returns null rather than collapsing a small orphan <textarea> without a scrollable ancestor', () => {
      const box = makeFakeEl({ tag: 'DIV', height: 120 })
      const smallTextarea = makeFakeEl({ tag: 'TEXTAREA', height: 90, parent: box })

      expect(findFallbackAvoidanceTarget(smallTextarea as unknown as HTMLElement)).toBeNull()
    })

    it('never stretches a horizontal flex-row parent for an <input> without a ScrollView', () => {
      const pageContainer = makeFakeEl({ tag: 'DIV', height: 780, flexDirection: 'column' })
      const rowContainer = makeFakeEl({
        tag: 'DIV',
        height: 44,
        display: 'flex',
        flexDirection: 'row',
        parent: pageContainer
      })
      const input = makeFakeEl({ tag: 'INPUT', height: 40, parent: rowContainer })

      const target = findFallbackAvoidanceTarget(input as unknown as HTMLElement)
      expect(target).not.toBe(rowContainer)
      expect(target).toBe(pageContainer)
    })
  })

  describe('[R3-H1 + R3-M1] RNGH touch-action & vertical drawer top-drag guard', () => {
    it('keeps leaf DragReorderRow long-press grip handles on default touch-action: none while granting pan-x pan-y to scrollable diff lists', () => {
      const longPressPan = {
        handlerName: 'PanGestureHandler',
        config: { activateAfterLongPress: 250 }
      }
      const grip = React.createElement('div', { 'aria-label': 'Drag to reorder' }, 'grip')
      expect(isLongPressScrollContainerGesture(longPressPan, grip)).toBe(false)
      expect(resolveHarmonyDefaultTouchAction(longPressPan, grip, undefined)).toBeUndefined()

      const ScrollList = () => null
      ScrollList.displayName = 'FlatList'
      const diffView = React.createElement(
        'div',
        null,
        React.createElement(ScrollList, { data: [1, 2], renderItem: () => null } as Record<
          string,
          unknown
        >)
      )
      expect(isLongPressScrollContainerGesture(longPressPan, diffView)).toBe(true)
      expect(resolveHarmonyDefaultTouchAction(longPressPan, diffView, undefined)).toBe('pan-x pan-y')
    })

    it('detects vertical BottomDrawer/Sheet simultaneous pans and excludes horizontal RightDrawer pans', () => {
      const nativeScroll = { handlerName: 'NativeViewGestureHandler', config: {} }
      const nestedScroll = React.createElement(
        'div',
        null,
        React.createElement('div', { gesture: nativeScroll } as Record<string, unknown>)
      )

      const verticalDrawerPan = {
        handlerName: 'PanGestureHandler',
        config: {
          simultaneousWith: [nativeScroll],
          activeOffsetYStart: -8,
          activeOffsetYEnd: 8
        }
      }
      const horizontalDrawerPan = {
        handlerName: 'PanGestureHandler',
        config: {
          simultaneousWith: [nativeScroll],
          activeOffsetXStart: -8,
          activeOffsetXEnd: 8
        }
      }

      expect(isVerticalDrawerSimultaneousPan(verticalDrawerPan, nestedScroll)).toBe(true)
      expect(isVerticalDrawerSimultaneousPan(horizontalDrawerPan, nestedScroll)).toBe(false)
    })

    it('top-drag guard calls preventDefault only for top-edge downward drags and yields on upward or mid-list scroll', () => {
      const scroller = { scrollTop: 0 }
      const guard = createVerticalDrawerTopDragGuard(() => scroller)
      const preventDefault = vi.fn()

      // 1. At scrollTop === 0, downward drag >= 3px -> preventDefault to stop Blink pointercancel
      guard.onTouchStart({ touches: [{ clientX: 100, clientY: 200 }], target: {} })
      guard.onTouchMove({ touches: [{ clientX: 100, clientY: 205 }], cancelable: true, preventDefault })
      expect(preventDefault).toHaveBeenCalledTimes(1)
      guard.onTouchEnd()

      // 2. At scrollTop === 0, upward drag -> yields to native scroll
      preventDefault.mockClear()
      guard.onTouchStart({ touches: [{ clientX: 100, clientY: 200 }], target: {} })
      guard.onTouchMove({ touches: [{ clientX: 100, clientY: 185 }], cancelable: true, preventDefault })
      expect(preventDefault).not.toHaveBeenCalled()
      guard.onTouchEnd()

      // 3. When scrolled mid-content (scrollTop > 0), downward drag scrolls back up natively
      scroller.scrollTop = 120
      guard.onTouchStart({ touches: [{ clientX: 100, clientY: 200 }], target: {} })
      guard.onTouchMove({ touches: [{ clientX: 100, clientY: 230 }], cancelable: true, preventDefault })
      expect(preventDefault).not.toHaveBeenCalled()
      guard.onTouchEnd()
    })
  })

  describe('[R3-H3 + More-Sheet Hotfix] Modal-local bottom safe-area inset & zero raw Web tab bar / zero root re-render', () => {
    it('restores nativeBottom inset inside Modal over full-bleed Home and zeroes it while keyboard is open', () => {
      const base = { top: 0, right: 0, bottom: 0, left: 0, nativeBottom: 28 }

      // Normal full-bleed Home (no overlay): bottom stays 0
      expect(resolveEffectiveHarmonySafeAreaInsets(base, 0, false).bottom).toBe(0)

      // Overlay active over full-bleed Home (e.g. HomeMoreSheet / BottomDrawer / Artifacts): bottom = 28
      expect(resolveEffectiveHarmonySafeAreaInsets(base, 0, true).bottom).toBe(28)

      // Keyboard open over overlay: bottom reverts to 0 to avoid double-adding nav bar onto keyboardHeight
      expect(resolveEffectiveHarmonySafeAreaInsets(base, 310, true).bottom).toBe(0)
    })

    it('never leaks the raw flat Web tab bar for HomeMoreSheet PreviewTabBar on HarmonyOS', () => {
      // Primary Home bar on HarmonyOS -> delegates to native ArkUI ImmersiveTabBar
      expect(
        resolveHomeTabBarRenderMode({ hasNativeBridge: true, isHostBar: true, insideModal: false })
      ).toBe('native-host')

      // HomeMoreSheet PreviewTabBar inside <Modal> on HarmonyOS -> transparent safe-area spacer only
      expect(
        resolveHomeTabBarRenderMode({ hasNativeBridge: true, isHostBar: true, insideModal: true })
      ).toBe('harmony-modal-spacer')
      expect(
        resolveHomeTabBarRenderMode({ hasNativeBridge: true, isHostBar: false, insideModal: true })
      ).toBe('harmony-modal-spacer')

      // Side rail on tablet/2in1 -> stays on Web/upstream rail layout
      expect(
        resolveHomeTabBarRenderMode({
          hasNativeBridge: true,
          isHostBar: true,
          insideModal: false,
          rail: true
        })
      ).toBe('web-fallback')

      // Non-Harmony browser preview -> standard Web fallback tab bar
      expect(
        resolveHomeTabBarRenderMode({ hasNativeBridge: false, isHostBar: true, insideModal: false })
      ).toBe('web-fallback')
      expect(
        resolveHomeTabBarRenderMode({ hasNativeBridge: false, isHostBar: true, insideModal: true })
      ).toBe('web-fallback')
    })

    it('tracks visible Modals in O(1) and supplies live Modal metrics without notifying root SafeArea listeners', () => {
      const rootOverlayListener = vi.fn()
      const unsubRoot = subscribeHomeOverlayNeedsBottomInset(rootOverlayListener)
      const modalCounts: number[] = []
      const unsubCount = subscribeVisibleHarmonyModalCount((c) => modalCounts.push(c))

      setHomeFullBleedBottom(true)
      setLatestHarmonyModalMetrics({ nativeBottomInset: 28, keyboardHeight: 0 })
      expect(getHomeFullBleedBottom()).toBe(true)
      expect(getLatestNativeBottomInset()).toBe(28)
      expect(getLatestKeyboardHeight()).toBe(0)

      const release1 = registerVisibleHarmonyModal()
      const release2 = registerVisibleHarmonyModal()
      expect(getVisibleHarmonyModalCount()).toBe(2)

      // Idempotent double release must never underflow
      release2()
      release2()
      expect(getVisibleHarmonyModalCount()).toBe(1)
      release1()
      expect(getVisibleHarmonyModalCount()).toBe(0)
      expect(modalCounts).toEqual([1, 2, 1, 0])

      // Opening/closing Modals must NEVER trigger root SafeArea re-renders
      expect(rootOverlayListener).not.toHaveBeenCalled()

      unsubRoot()
      unsubCount()
    })

    it('delegates unwrapped MobileHomeTabBar (no HomeTabBarUnderKeyboard) to native HdsTabs and never renders upstream Web tab bar', async () => {
      const tabBarStates: Array<Record<string, unknown>> = []
      installMockBridge({
        setBottomTabBarJson: (json: string) => {
          tabBarStates.push(JSON.parse(json) as Record<string, unknown>)
        }
      })

      const upstreamTabBarSpy = vi.fn(() =>
        React.createElement('div', { 'data-testid': 'upstream-lens-bar' }, 'LensBar')
      )

      vi.resetModules()
      vi.doMock('react-native-safe-area-context', () => ({
        SafeAreaInsetsContext: React.createContext({ top: 0, right: 0, bottom: 0, left: 0 }),
        useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 })
      }))
      vi.doMock('../shims/harmony-modal', () => ({
        InsideHarmonyModalContext: React.createContext(false)
      }))
      vi.doMock('@orca-upstream-mobile-home-tab-bar', () => ({
        homeTabBarHeight: (inset: number) => 56 + inset,
        HomeTabPane: ({ children }: { children: React.ReactNode }) => children,
        MobileHomeTabBar: upstreamTabBarSpy,
        useHomeTabLabels: () => ({
          feed: 'Feed',
          bots: 'Bots',
          agents: 'Threads',
          workspaces: 'Workspaces',
          usage: 'Usage',
          activity: 'Activity',
          automations: 'Automations',
          tasks: 'Tasks',
          artifacts: 'Artifacts'
        })
      }))

      const prevActEnv = (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean })
        .IS_REACT_ACT_ENVIRONMENT
      ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
        true
      try {
        const [{ create, act }, { MobileHomeTabBar }] = await Promise.all([
          import('react-test-renderer'),
          import('../shims/harmony-mobile-home-tab-bar')
        ])

        let renderer!: ReturnType<typeof create>
        await act(async () => {
          renderer = create(
            React.createElement(MobileHomeTabBar, {
              order: ['agents', 'workspaces', 'bots'],
              active: 'feed',
              bottomInset: 28,
              badges: { feed: 2 },
              moreOpen: false,
              onSelect: vi.fn(),
              onMore: vi.fn()
            })
          )
        })

        expect(upstreamTabBarSpy).not.toHaveBeenCalled()
        expect(tabBarStates.length).toBeGreaterThanOrEqual(1)
        const latestState = tabBarStates.at(-1)!
        expect(latestState.visible).toBe(true)
        expect(latestState.fullBleedBottom).toBe(true)
        expect(Array.isArray(latestState.tabs)).toBe(true)
        expect((latestState.tabs as Array<{ id: string }>).map((t) => t.id)).toContain('feed')

        const treeJson = JSON.stringify(renderer.toJSON())
        expect(treeJson).toMatch(/transparent|rgba\(0,0,0,0(\.0+)?\)/)
        expect(treeJson).toContain('"height":"104px"')
        expect(treeJson).toContain('"children":null')
        expect(treeJson).not.toContain('LensBar')
        expect(treeJson).not.toContain('upstream-lens-bar')

        await act(async () => {
          renderer.unmount()
        })
      } finally {
        vi.doUnmock('@orca-upstream-mobile-home-tab-bar')
        vi.doUnmock('../shims/harmony-modal')
        vi.doUnmock('react-native-safe-area-context')
        vi.resetModules()
        ;(
          globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
        ).IS_REACT_ACT_ENVIRONMENT = prevActEnv
      }
    })
  })

  describe('[R3-H5] RefreshControl horizontal-scroll & jitter immunity', () => {
    function makeTree() {
      const wrapper: ScrollableElementLike = {
        scrollTop: 0,
        scrollHeight: 800,
        clientHeight: 800,
        parentElement: null,
        firstElementChild: null,
        children: [],
        style: { overflowX: 'hidden', overflowY: 'hidden' }
      }
      const scroller: ScrollableElementLike = {
        scrollTop: 0,
        scrollHeight: 2000,
        clientHeight: 800,
        parentElement: wrapper,
        firstElementChild: null,
        children: [],
        style: { overflowX: 'hidden', overflowY: 'auto' }
      }
      const horizRail: ScrollableElementLike = {
        scrollTop: 0,
        scrollHeight: 48,
        clientHeight: 48,
        scrollWidth: 900,
        clientWidth: 360,
        parentElement: scroller,
        firstElementChild: null,
        children: [],
        style: { overflowX: 'auto', overflowY: 'hidden' }
      }
      const chip: ScrollableElementLike = {
        scrollTop: 0,
        scrollHeight: 36,
        clientHeight: 36,
        parentElement: horizRail,
        firstElementChild: null,
        children: []
      }
      const textRow: ScrollableElementLike = {
        scrollTop: 0,
        scrollHeight: 60,
        clientHeight: 60,
        parentElement: scroller,
        firstElementChild: null,
        children: []
      }
      const inputEl: ScrollableElementLike = {
        tagName: 'INPUT',
        scrollTop: 0,
        scrollHeight: 40,
        clientHeight: 40,
        parentElement: scroller,
        firstElementChild: null,
        children: []
      }
      wrapper.firstElementChild = scroller
      wrapper.children = [scroller]
      scroller.firstElementChild = textRow
      scroller.children = [horizRail, textRow, inputEl]
      return { wrapper, scroller, horizRail, chip, textRow, inputEl }
    }

    it('skips pull-to-refresh when touch starts inside a horizontally scrollable sub-container or input field', () => {
      const { wrapper, chip, inputEl } = makeTree()
      expect(hasBlockingStartAncestor(wrapper, chip)).toBe(true)
      expect(hasBlockingStartAncestor(wrapper, inputEl)).toBe(true)

      const ctrl = createPullRefreshGestureController(wrapper, {
        isEnabled: () => true,
        isRefreshing: () => false,
        onPullChange: vi.fn(),
        onTriggerHaptic: vi.fn(),
        onRefresh: vi.fn(),
        getDocumentScrollTop: () => 0
      })

      ctrl.onTouchStart({ touches: [{ clientX: 150, clientY: 120 }], target: chip })
      expect(ctrl.getState().phase).toBe('idle')

      ctrl.onTouchStart({ touches: [{ clientX: 150, clientY: 120 }], target: inputEl })
      expect(ctrl.getState().phase).toBe('idle')
    })

    it('does not call preventDefault on 1-2px vertical jitter so horizontal swipes at scrollTop === 0 stay unlocked', () => {
      const { wrapper, textRow } = makeTree()
      const preventDefault = vi.fn()
      const ctrl = createPullRefreshGestureController(wrapper, {
        isEnabled: () => true,
        isRefreshing: () => false,
        onPullChange: vi.fn(),
        onTriggerHaptic: vi.fn(),
        onRefresh: vi.fn(),
        getDocumentScrollTop: () => 0
      })

      ctrl.onTouchStart({ touches: [{ clientX: 200, clientY: 150 }], target: textRow })
      // 1px vertical jitter before horizontal swipe
      ctrl.onTouchMove({
        touches: [{ clientX: 200, clientY: 151 }],
        target: textRow,
        cancelable: true,
        preventDefault
      })
      expect(preventDefault).not.toHaveBeenCalled()

      // User continues swiping horizontally -> cleanly yields to idle
      ctrl.onTouchMove({
        touches: [{ clientX: 180, clientY: 151 }],
        target: textRow,
        cancelable: true,
        preventDefault
      })
      expect(preventDefault).not.toHaveBeenCalled()
      expect(ctrl.getState().phase).toBe('idle')
    })
  })

  describe('[R3-M3] System appearance restore after manual dark/light override', () => {
    it('restores real OS color scheme when switching dark -> system and receiving native colorSchemeChange', async () => {
      const nativeCalls: string[] = []
      installMockBridge({
        setAppColorScheme: (pref: string) => {
          nativeCalls.push(pref)
          if (pref === 'system') {
            emitHarmonyEvent('colorSchemeChange', { colorScheme: 'light' })
          }
        }
      })

      await startMobileAppearance(Promise.resolve('system'))
      expect(getMobileColorScheme()).toBe('light')

      await setMobileAppearancePreference('dark')
      expect(getMobileColorScheme()).toBe('dark')

      // Switching back to system triggers native setAppColorScheme('system') -> emits real OS 'light'
      await setMobileAppearancePreference('system')
      expect(nativeCalls).toContain('dark')
      expect(nativeCalls.at(-1)).toBe('system')
      expect(getMobileColorScheme()).toBe('light')
    })
  })

  describe('[R3-M4] Native cloudFetch proxy for diagnostics feedback and shared-agent cloud', () => {
    it('copies diagnostic feedback locally instead of posting to orca.dev/v1/feedback', async () => {
      const { asyncCalls } = installMockBridge({
        invokeAsync: (callId, method, paramsJson) => {
          asyncCalls.push({ callId, method, params: JSON.parse(paramsJson) })
          queueMicrotask(() => {
            window.__orcaHarmonyCallback?.(callId, true, JSON.stringify({ ok: true }))
          })
        }
      })

      const result = await postMobileFeedback({
        feedback: 'diag report',
        submissionType: 'connection_diagnostics',
        appVersion: '0.0.83.1',
        platform: 'harmony'
      })

      expect(result).toEqual({ ok: true })
      expect(asyncCalls).toHaveLength(1)
      expect(asyncCalls[0]!.method).toBe('clipboard.writeText')
      expect(String(asyncCalls[0]!.params.text)).toContain('https://github.com/Gelis826/orca-harmony/issues')
      expect(asyncCalls.some((c) => c.method === 'network.cloudFetch')).toBe(false)
    })

    it('routes phoneSharedAgentCloud GET/POST through network.cloudFetch in HarmonyOS mode', async () => {
      const { asyncCalls } = installMockBridge({
        invokeAsync: (callId, method, paramsJson) => {
          const parsed = JSON.parse(paramsJson) as Record<string, unknown>
          asyncCalls.push({ callId, method, params: parsed })
          const replyBody =
            parsed.method === 'POST'
              ? JSON.stringify({ status: 'held' })
              : JSON.stringify({ v: 1, held: [] })
          queueMicrotask(() => {
            window.__orcaHarmonyCallback?.(
              callId,
              true,
              JSON.stringify({ status: 200, body: replyBody })
            )
          })
        }
      })

      const cloud = phoneSharedAgentCloud({
        connectorOrigin: 'https://cloud.orca.dev',
        credential: 'cred-token-1',
        shareId: 'share-abc'
      })

      const heldRes = await cloud.held()
      expect(heldRes).toEqual({ ok: true, value: { v: 1, held: [] } })

      const holdRes = await cloud.hold({
        v: 1,
        clientMessageId: 'msg-1',
        sealed: 'YWJj'
      })
      expect(holdRes).toEqual({ ok: true, value: { status: 'held' } })
      expect(asyncCalls.map((c) => c.method)).toEqual(['network.cloudFetch', 'network.cloudFetch'])
      expect(asyncCalls[0]!.params.method).toBe('GET')
      expect(asyncCalls[1]!.params.method).toBe('POST')
    })

    it('registers both Round 3 cloudFetch shims in HARMONY_SOURCE_OVERRIDES', () => {
      expect(
        HARMONY_SOURCE_OVERRIDES.get('src/diagnostics/mobile-feedback-post')
          ?.replace(/\\/g, '/')
          .endsWith('src/shims/harmony-mobile-feedback-post.ts')
      ).toBe(true)
      expect(
        HARMONY_SOURCE_OVERRIDES.get('src/bots/shared-agents/phone-shared-agent-cloud')
          ?.replace(/\\/g, '/')
          .endsWith('src/shims/harmony-phone-shared-agent-cloud.ts')
      ).toBe(true)
    })
  })

  describe('[R3-L3] Reanimated useDerivedValue & useAnimatedReaction fresh-closure proxy', () => {
    it('keeps a stable wrapper reference while always invoking the latest updated closure', () => {
      let multiplier = 2
      const latestRef = { current: (x: number) => x * multiplier }
      const proxy = createLatestCallbackProxy(latestRef)
      expect(proxy(5)).toBe(10)

      // Simulate re-render with updated React prop/state captured in a new closure
      multiplier = 7
      latestRef.current = (x: number) => x * multiplier + 1
      expect(proxy(5)).toBe(36)
    })
  })
})
