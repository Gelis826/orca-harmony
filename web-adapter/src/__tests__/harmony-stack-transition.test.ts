import React from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router/build/react-navigation/elements', () => ({
  getHeaderTitle: (_opts: unknown, name: string) => name,
  Header: () => null,
  HeaderBackButton: () => null,
  HeaderBackContext: React.createContext(undefined),
  SafeAreaProviderCompat: ({ children }: { children: React.ReactNode }) => children,
  Screen: ({ children }: { children: React.ReactNode }) => children,
  useHeaderHeight: () => 0
}))
vi.mock('expo-router/build/react-navigation/native', () => ({
  useLinkBuilder: () => ({ buildHref: () => undefined })
}))
vi.mock('expo-router/build/react-navigation/native-stack/utils/useAnimatedHeaderHeight', () => ({
  AnimatedHeaderHeightContext: React.createContext(undefined)
}))
vi.mock('expo-router/build/react-navigation/native-stack/views/headerAppearance', () => ({
  getPlatformHeaderTransparent: () => false
}))
vi.mock('../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme', () => ({
  useMobileColorScheme: () => 'dark'
}))

import {
  __resetStackTransitionStateForTests,
  clearStackPopTransition,
  isStackPopTransitionActive,
  markStackPopTransition,
  POP_TAB_BAR_REVEAL_DELAY_MS
} from '../shims/harmony-stack-transition-state'
import {
  classifyStackTransition,
  POP_DURATION_MS,
  POP_EASING,
  POP_KEYFRAMES,
  PUSH_DURATION_MS,
  PUSH_EASING,
  PUSH_KEYFRAMES,
  resolveStackCardPalette,
  shouldSkipStackTransition,
  type StackDescriptor,
  type StackRoute
} from '../shims/harmony-native-stack-view'

const projectRoot = resolve(import.meta.dirname, '../../..')

function makeRoute(key: string, name = key): StackRoute {
  return { key, name, params: undefined } as unknown as StackRoute
}

function makeDescriptor(
  route: StackRoute,
  options: { presentation?: string; animation?: string } = {}
): StackDescriptor {
  return {
    route,
    options,
    navigation: {} as StackDescriptor['navigation'],
    render: () => null
  } as unknown as StackDescriptor
}

function makeSnapshot(
  routes: StackRoute[],
  optionsByKey: Record<string, { presentation?: string; animation?: string }> = {}
) {
  const activeDescriptors: Record<string, StackDescriptor> = {}
  for (const route of routes) {
    activeDescriptors[route.key] = makeDescriptor(route, optionsByKey[route.key])
  }
  return {
    activeRoutes: routes,
    activeKeysSignature: routes.map((r) => r.key).join('\0'),
    activeDescriptors,
    topKey: routes.at(-1)?.key ?? null,
    index: Math.max(0, routes.length - 1)
  }
}

describe('S1 v2 single-layer opaque card stack transition', () => {
  beforeEach(() => {
    __resetStackTransitionStateForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    __resetStackTransitionStateForTests()
  })

  it('keeps opacity strictly 1 (no fade keyframes, no MutationObserver, no tapShield, uses overflow: clip)', () => {
    for (const kf of [...PUSH_KEYFRAMES, ...POP_KEYFRAMES]) {
      expect(kf).not.toHaveProperty('opacity')
      expect(kf).toHaveProperty('transform')
    }
    expect(PUSH_KEYFRAMES).toEqual([
      { transform: 'translate3d(100%, 0, 0)' },
      { transform: 'translate3d(0, 0, 0)' }
    ])
    expect(POP_KEYFRAMES).toEqual([
      { transform: 'translate3d(0, 0, 0)' },
      { transform: 'translate3d(100%, 0, 0)' }
    ])
    expect(PUSH_DURATION_MS).toBe(260)
    expect(PUSH_EASING).toBe('cubic-bezier(0.2, 0.8, 0.2, 1)')
    expect(POP_DURATION_MS).toBe(240)
    expect(POP_EASING).toBe('cubic-bezier(0.2, 0.85, 0.25, 1)')

    const src = readFileSync(
      resolve(projectRoot, 'web-adapter/src/shims/harmony-native-stack-view.tsx'),
      'utf8'
    )
    expect(src).toContain("overflow: 'clip'")
    expect(src).not.toContain("overflow: 'hidden'")
    expect(src).not.toContain('MutationObserver')
    expect(src).not.toContain('tapShield')
    expect(src).toContain('opacity: 1')
    expect(src).toContain('borderLeft')
    expect(src).not.toContain('boxShadow')
    expect(src).toContain('RouteBackActiveContext.Provider value={!leaving}')
  })

  it('resolves opaque light/dark card palettes with zero-blur 1px left edge matching document theme or color scheme', () => {
    vi.stubGlobal('document', {
      documentElement: { dataset: { theme: 'dark' } },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    })
    expect(resolveStackCardPalette('light')).toEqual({
      backgroundColor: '#0a0a0a',
      leftEdgeBorder: '1px solid rgba(255, 255, 255, 0.08)'
    })

    vi.stubGlobal('document', { documentElement: { dataset: { theme: 'light' } } })
    expect(resolveStackCardPalette('dark')).toEqual({
      backgroundColor: '#ffffff',
      leftEdgeBorder: '1px solid rgba(0, 0, 0, 0.08)'
    })

    vi.stubGlobal('document', { documentElement: { dataset: {} } })
    expect(resolveStackCardPalette('dark').backgroundColor).toBe('#0a0a0a')
    expect(resolveStackCardPalette('light').backgroundColor).toBe('#ffffff')
  })

  it('strictly skips transparentModal, containedTransparentModal, modal, animation=none, and reduced motion', () => {
    expect(
      shouldSkipStackTransition({ presentation: 'transparentModal', prefersReducedMotion: false })
    ).toBe(true)
    expect(
      shouldSkipStackTransition({
        presentation: 'containedTransparentModal',
        prefersReducedMotion: false
      })
    ).toBe(true)
    expect(
      shouldSkipStackTransition({ presentation: 'modal', prefersReducedMotion: false })
    ).toBe(true)
    expect(
      shouldSkipStackTransition({ animation: 'none', prefersReducedMotion: false })
    ).toBe(true)
    expect(
      shouldSkipStackTransition({ presentation: 'card', prefersReducedMotion: true })
    ).toBe(true)
    expect(
      shouldSkipStackTransition({ presentation: 'card', animation: 'default', prefersReducedMotion: false })
    ).toBe(false)
    expect(shouldSkipStackTransition({ prefersReducedMotion: false })).toBe(false)
  })

  it('classifies push, pop, skipped routes, and replace cleanly', () => {
    const home = makeRoute('index')
    const settings = makeRoute('settings')
    const newWorkspace = makeRoute('new-workspace')
    const appearance = makeRoute('appearance')

    const push = classifyStackTransition({
      prev: makeSnapshot([home]),
      next: makeSnapshot([home, settings]),
      nextId: 1,
      prefersReducedMotion: false
    })
    expect(push).toEqual({
      id: 1,
      kind: 'push',
      cardKey: 'settings',
      underKey: 'index'
    })

    const pop = classifyStackTransition({
      prev: makeSnapshot([home, settings]),
      next: makeSnapshot([home]),
      nextId: 2,
      prefersReducedMotion: false
    })
    expect(pop?.kind).toBe('pop')
    expect(pop?.cardKey).toBe('settings')
    expect(pop?.underKey).toBe('index')
    expect(pop?.leaving?.insertIndex).toBe(1)

    // Pushing or popping transparentModal / animation:none skips animation completely.
    expect(
      classifyStackTransition({
        prev: makeSnapshot([home]),
        next: makeSnapshot([home, newWorkspace], {
          'new-workspace': { presentation: 'transparentModal', animation: 'none' }
        }),
        nextId: 3,
        prefersReducedMotion: false
      })
    ).toBeNull()

    expect(
      classifyStackTransition({
        prev: makeSnapshot([home, newWorkspace], {
          'new-workspace': { presentation: 'transparentModal', animation: 'none' }
        }),
        next: makeSnapshot([home]),
        nextId: 4,
        prefersReducedMotion: false
      })
    ).toBeNull()

    // Replace (same length, different top key) skips animation.
    expect(
      classifyStackTransition({
        prev: makeSnapshot([home, settings]),
        next: makeSnapshot([home, appearance]),
        nextId: 5,
        prefersReducedMotion: false
      })
    ).toBeNull()
  })

  it('cancels in-flight WAAPI animation cleanly on rapid push/pop and delays leaving unmount', async () => {
    vi.useFakeTimers()
    const rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = []
    let nextRafId = 1
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextRafId++
      rafQueue.push({ id, cb })
      return id
    })
    const cancelRaf = vi.fn((id: number) => {
      const idx = rafQueue.findIndex((entry) => entry.id === id)
      if (idx !== -1) rafQueue.splice(idx, 1)
    })
    vi.stubGlobal('cancelAnimationFrame', cancelRaf)
    vi.stubGlobal('document', {
      documentElement: { dataset: { theme: 'dark' } },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    })

    const animations: Array<{
      keyframes: Keyframe[]
      options: KeyframeAnimationOptions
      cancel: ReturnType<typeof vi.fn>
      onfinish: (() => void) | null
    }> = []

    const createMockNode = () => ({
      style: {
        transform: '',
        opacity: '1',
        backgroundColor: '',
        borderLeft: '',
        boxSizing: '',
        willChange: '',
        visibility: ''
      },
      animate(keyframes: Keyframe[], options: KeyframeAnimationOptions) {
        const record = {
          keyframes,
          options,
          cancel: vi.fn(),
          onfinish: null as (() => void) | null,
          finished: new Promise<void>(() => {})
        }
        animations.push(record)
        return record as unknown as Animation
      }
    })

    const mockNodes = new Map<string, ReturnType<typeof createMockNode>>()

    vi.resetModules()
    vi.doMock('expo-router/build/react-navigation/elements', () => ({
      getHeaderTitle: (_opts: unknown, name: string) => name,
      Header: () => null,
      HeaderBackButton: () => null,
      HeaderBackContext: React.createContext(undefined),
      SafeAreaProviderCompat: ({ children }: { children: React.ReactNode }) => children,
      Screen: ({ children }: { children: React.ReactNode }) => children,
      useHeaderHeight: () => 0
    }))
    vi.doMock('expo-router/build/react-navigation/native', () => ({
      useLinkBuilder: () => ({ buildHref: () => undefined })
    }))
    vi.doMock('expo-router/build/react-navigation/native-stack/utils/useAnimatedHeaderHeight', () => ({
      AnimatedHeaderHeightContext: React.createContext(undefined)
    }))
    vi.doMock('expo-router/build/react-navigation/native-stack/views/headerAppearance', () => ({
      getPlatformHeaderTransparent: () => false
    }))
    vi.doMock('../../../orca-upstream/mobile/src/theme/use-mobile-color-scheme', () => ({
      useMobileColorScheme: () => 'dark'
    }))

    const prevActEnv = (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean })
      .IS_REACT_ACT_ENVIRONMENT
    ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true
    try {
      const [{ create, act }, { NativeStackView }] = await Promise.all([
        import('react-test-renderer'),
        import('../shims/harmony-native-stack-view')
      ])
      const { isStackPopTransitionActive: isPopActive, clearStackPopTransition: clearPop } =
        await import('../shims/harmony-stack-transition-state')
      clearPop()

      const home = makeRoute('index')
      const settings = makeRoute('settings')
      const appearance = makeRoute('appearance')
      const descriptors = {
        index: makeDescriptor(home),
        settings: makeDescriptor(settings),
        appearance: makeDescriptor(appearance)
      }

      const renderStack = (routes: StackRoute[]) =>
        React.createElement(NativeStackView, {
          state: {
            key: 'stack-1',
            type: 'stack',
            stale: false,
            index: routes.length - 1,
            routeNames: routes.map((r) => r.name),
            routes
          } as Parameters<typeof NativeStackView>[0]['state'],
          descriptors,
          emit: vi.fn() as Parameters<typeof NativeStackView>[0]['emit'],
          isPreloaded: () => false,
          isRemovalPrevented: () => false,
          pop: vi.fn()
        })

      const createNodeMock = (element: React.ReactElement) => {
        const props = element.props as Record<string, unknown>
        if (element.type === 'div' && typeof props?.['data-testid'] === 'string') {
          const testId = props['data-testid']
          let node = mockNodes.get(testId)
          if (!node) {
            node = createMockNode()
            mockNodes.set(testId, node)
          }
          return node
        }
        return null
      }

      let renderer!: ReturnType<typeof create>
      await act(async () => {
        renderer = create(renderStack([home]), { createNodeMock })
      })
      expect(animations).toHaveLength(0)

      // Push Home -> Settings (double rAF before starting WAAPI)
      await act(async () => {
        renderer.update(renderStack([home, settings]))
      })
      expect(rafQueue).toHaveLength(1)
      await act(async () => {
        rafQueue.shift()!.cb(0)
      })
      expect(animations).toHaveLength(0)
      expect(rafQueue).toHaveLength(1)
      await act(async () => {
        rafQueue.shift()!.cb(16)
      })
      expect(animations).toHaveLength(1)
      expect(animations[0].keyframes).toEqual(PUSH_KEYFRAMES)
      expect(animations[0].options.duration).toBe(260)

      // Rapid Pop Settings -> Home before push finishes: cancels push, marks pop window, keeps Settings alive
      await act(async () => {
        renderer.update(renderStack([home]))
      })
      expect(animations[0].cancel).toHaveBeenCalledTimes(1)
      expect(isPopActive()).toBe(true)
      const jsonDuringPop = JSON.stringify(renderer.toJSON())
      expect(jsonDuringPop).toContain('harmony-stack-card-settings')

      // Flush both rAF frames for Pop
      await act(async () => {
        rafQueue.shift()!.cb(32)
      })
      expect(animations).toHaveLength(1)
      await act(async () => {
        rafQueue.shift()!.cb(48)
      })
      expect(animations).toHaveLength(2)
      expect(animations[1].keyframes).toEqual(POP_KEYFRAMES)
      expect(animations[1].options.duration).toBe(240)

      // Rapid Push Home -> Appearance while Pop is in flight: cancels pop cleanly and drops Settings
      await act(async () => {
        renderer.update(renderStack([home, appearance]))
      })
      expect(animations[1].cancel).toHaveBeenCalledTimes(1)
      expect(isPopActive()).toBe(false)
      const jsonAfterRapidPush = JSON.stringify(renderer.toJSON())
      expect(jsonAfterRapidPush).not.toContain('harmony-stack-card-settings')
      expect(jsonAfterRapidPush).toContain('harmony-stack-card-appearance')

      // Cancel mid-double-rAF (after rAF 1, before rAF 2 fires) must call cancelAnimationFrame cleanly
      await act(async () => {
        rafQueue.shift()!.cb(64)
      })
      expect(rafQueue).toHaveLength(1)
      const pendingRaf2Id = rafQueue[0].id
      await act(async () => {
        renderer.unmount()
      })
      expect(cancelRaf).toHaveBeenCalledWith(pendingRaf2Id)
    } finally {
      // Note: top-level vi.mock handles expo-router & use-mobile-color-scheme
      vi.resetModules()
      ;(
        globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      ).IS_REACT_ACT_ENVIRONMENT = prevActEnv
    }
  })

  it('coordinates MobileHomeTabBar: delays reveal by 180ms on Pop, hides immediately on Push, cancels on rapid Push/unmount', async () => {
    vi.useFakeTimers()
    const tabBarStates: Array<{ visible: boolean }> = []
    let currentRouteShown = true

    const mockBridge = {
      isHarmonyOS: () => true,
      getBridgeVersion: () => '1.0.0',
      getInitialStateJson: () =>
        JSON.stringify({
          bridgeVersion: '1.0.0',
          colorScheme: 'dark',
          safeAreaInsets: { top: 0, right: 0, bottom: 0, left: 0, nativeBottom: 28 },
          nativeBottomInset: 28,
          keyboardHeight: 0
        }),
      kvGetSync: () => null,
      kvSetSync: () => undefined,
      kvRemoveSync: () => undefined,
      setBackClaimActive: vi.fn(),
      setBottomTabBarJson: (json: string) => {
        tabBarStates.push(JSON.parse(json) as { visible: boolean })
      }
    }
    vi.stubGlobal('OrcaHarmonyBridge', mockBridge)
    vi.stubGlobal('window', {
      OrcaHarmonyBridge: mockBridge,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    })

    vi.resetModules()
    vi.doMock('react-native-safe-area-context', () => ({
      SafeAreaInsetsContext: React.createContext({ top: 0, right: 0, bottom: 0, left: 0 }),
      useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 })
    }))
    vi.doMock('../shims/harmony-modal', () => ({
      InsideHarmonyModalContext: React.createContext(false)
    }))
    vi.doMock('../shims/harmony-route-shown', () => ({
      useRouteShown: () => currentRouteShown
    }))
    vi.doMock('@orca-upstream-mobile-home-tab-bar', () => ({
      HOME_RAIL_MIN_HEIGHT: 260,
      homeTabBarHeight: (inset: number) => 56 + inset,
      HomeTabPane: ({ children }: { children: React.ReactNode }) => children,
      MobileHomeTabBar: () => null,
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
      const [
        { create, act },
        { MobileHomeTabBar },
        { markStackPopTransition: markPop, clearStackPopTransition: clearPop }
      ] = await Promise.all([
        import('react-test-renderer'),
        import('../shims/harmony-mobile-home-tab-bar'),
        import('../shims/harmony-stack-transition-state')
      ])

      const renderBar = () =>
        React.createElement(MobileHomeTabBar, {
          order: ['agents', 'workspaces', 'bots'],
          active: 'feed',
          bottomInset: 28,
          badges: {},
          moreOpen: false,
          onSelect: vi.fn(),
          onMore: vi.fn()
        })

      // 1. Initial mount on Home: reveals immediately (0ms).
      let renderer!: ReturnType<typeof create>
      await act(async () => {
        renderer = create(renderBar())
      })
      expect(tabBarStates.map((s) => s.visible)).toEqual([true])

      // 2. Push subpage: hides immediately (0ms).
      currentRouteShown = false
      await act(async () => {
        renderer.update(renderBar())
      })
      expect(tabBarStates.map((s) => s.visible)).toEqual([true, false])

      // 3. Animated Pop back to Home: waits 180ms before sending visible=true.
      markPop(POP_DURATION_MS + 32)
      currentRouteShown = true
      await act(async () => {
        renderer.update(renderBar())
      })
      expect(tabBarStates.map((s) => s.visible)).toEqual([true, false])

      await act(async () => {
        await vi.advanceTimersByTimeAsync(POP_TAB_BAR_REVEAL_DELAY_MS - 10)
      })
      expect(tabBarStates.map((s) => s.visible)).toEqual([true, false])

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10)
      })
      expect(tabBarStates.map((s) => s.visible)).toEqual([true, false, true])

      // 4. Rapid Push during pending 180ms reveal cancels the reveal timer.
      currentRouteShown = false
      await act(async () => {
        renderer.update(renderBar())
      })
      markPop(POP_DURATION_MS + 32)
      currentRouteShown = true
      await act(async () => {
        renderer.update(renderBar())
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50)
      })
      currentRouteShown = false
      await act(async () => {
        renderer.update(renderBar())
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300)
      })
      expect(tabBarStates.at(-1)?.visible).toBe(false)

      // 5. Non-animated Pop (no pop window, e.g., closing + drawer) reveals immediately (0ms).
      clearPop()
      currentRouteShown = true
      await act(async () => {
        renderer.update(renderBar())
      })
      expect(tabBarStates.at(-1)?.visible).toBe(true)

      await act(async () => {
        renderer.unmount()
      })
      expect(tabBarStates.at(-1)?.visible).toBe(false)
    } finally {
      vi.doUnmock('@orca-upstream-mobile-home-tab-bar')
      vi.doUnmock('../shims/harmony-route-shown')
      vi.doUnmock('../shims/harmony-modal')
      vi.doUnmock('react-native-safe-area-context')
      vi.resetModules()
      ;(
        globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      ).IS_REACT_ACT_ENVIRONMENT = prevActEnv
    }
  })

  it('tracks pop transition window duration cleanly', () => {
    markStackPopTransition(272, 1000)
    expect(isStackPopTransitionActive(1000)).toBe(true)
    expect(isStackPopTransitionActive(1271)).toBe(true)
    expect(isStackPopTransitionActive(1272)).toBe(false)
    clearStackPopTransition()
    expect(isStackPopTransitionActive(1000)).toBe(false)
    expect(POP_TAB_BAR_REVEAL_DELAY_MS).toBe(180)
  })
})
