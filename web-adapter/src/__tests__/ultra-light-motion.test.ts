import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('expo-router/build/react-navigation/elements', () => ({
  getHeaderTitle: (_opts: unknown, name: string) => name,
  Header: () => null,
  HeaderBackButton: () => null,
  HeaderBackContext: { Provider: ({ children }: { children: unknown }) => children },
  SafeAreaProviderCompat: ({ children }: { children: unknown }) => children,
  Screen: ({ children }: { children: unknown }) => children,
  useHeaderHeight: () => 0
}))
vi.mock('expo-router/build/react-navigation/native', () => ({
  useLinkBuilder: () => ({ buildHref: () => undefined })
}))
vi.mock('expo-router/build/react-navigation/native-stack/utils/useAnimatedHeaderHeight', () => ({
  AnimatedHeaderHeightContext: { Provider: ({ children }: { children: unknown }) => children }
}))
vi.mock('expo-router/build/react-navigation/native-stack/views/headerAppearance', () => ({
  getPlatformHeaderTransparent: () => false
}))
vi.mock('expo-router/build/react-navigation/core/useIsFocused', () => ({
  IsFocusedContext: { Provider: ({ children }: { children: unknown }) => children }
}))

import {
  bootRoute,
  NEXT_WARMUP_INITIAL_DELAY_MS,
  NEXT_WARMUP_INTER_CHUNK_DELAY_MS,
  scheduleNextRouteWarmup
} from '../entry/boot-route-preload'
import {
  runUltraLightStackTransition,
  shouldSkipStackAnimation,
  STACK_POP_DURATION_MS,
  STACK_POP_EASING,
  STACK_POP_TO_OPACITY,
  STACK_POP_TO_SHIFT_PCT,
  STACK_PUSH_DURATION_MS,
  STACK_PUSH_EASING,
  STACK_PUSH_FROM_OPACITY,
  STACK_PUSH_FROM_SHIFT_PCT,
  STACK_REDUCED_EASING,
  STACK_REDUCED_FADE_MS
} from '../shims/harmony-native-stack-view'

const projectRoot = resolve(import.meta.dirname, '../../..')

function createFakeAnimatedEl() {
  const props = new Map<string, string>()
  let lastKeyframes: Keyframe[] | null = null
  let lastOptions: KeyframeAnimationOptions | null = null
  const anim: {
    onfinish: (() => void) | null
    oncancel: (() => void) | null
    cancel: ReturnType<typeof vi.fn>
  } = {
    onfinish: null,
    oncancel: null,
    cancel: vi.fn()
  }
  const style = {
    get willChange() {
      return props.get('will-change') ?? ''
    },
    set willChange(v: string) {
      props.set('will-change', v)
    },
    removeProperty: vi.fn((k: string) => {
      props.delete(k)
    })
  }
  const el = {
    style,
    animate: vi.fn((keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
      lastKeyframes = keyframes
      lastOptions = options
      return anim
    })
  }
  return {
    el: el as unknown as HTMLElement,
    props,
    anim,
    getLastKeyframes: () => lastKeyframes,
    getLastOptions: () => lastOptions
  }
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('Ultra-light S1 + gentle S2 + ultra-light S4', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('S1: uses ultra-light single-layer timing, easing, and cleans up styles immediately', () => {
    expect(STACK_PUSH_DURATION_MS).toBe(200)
    expect(STACK_POP_DURATION_MS).toBe(180)
    expect(STACK_REDUCED_FADE_MS).toBe(100)
    expect(STACK_PUSH_EASING).toBe('cubic-bezier(0.2, 0.85, 0.25, 1)')
    expect(STACK_POP_EASING).toBe('cubic-bezier(0.32, 0, 0.67, 0)')
    expect(STACK_PUSH_FROM_SHIFT_PCT).toBe(24)
    expect(STACK_PUSH_FROM_OPACITY).toBe(0.72)
    expect(STACK_POP_TO_SHIFT_PCT).toBe(28)
    expect(STACK_POP_TO_OPACITY).toBe(0)

    // Skip modal/transparent/none presentations
    expect(shouldSkipStackAnimation({ presentation: 'transparentModal' })).toBe(true)
    expect(shouldSkipStackAnimation({ presentation: 'containedTransparentModal' })).toBe(true)
    expect(shouldSkipStackAnimation({ presentation: 'modal' })).toBe(true)
    expect(shouldSkipStackAnimation({ animation: 'none' })).toBe(true)
    expect(shouldSkipStackAnimation({ presentation: 'card' })).toBe(false)
    expect(shouldSkipStackAnimation(undefined)).toBe(false)

    // Push transition
    const pushTarget = createFakeAnimatedEl()
    const pushDone = vi.fn()
    runUltraLightStackTransition({
      kind: 'push',
      moving: pushTarget.el,
      reducedMotion: false,
      onDone: pushDone
    })
    expect(pushTarget.props.get('will-change')).toBe('transform, opacity')
    expect(pushTarget.getLastKeyframes()).toEqual([
      { transform: 'translate3d(24%, 0, 0)', opacity: 0.72 },
      { transform: 'translate3d(0, 0, 0)', opacity: 1 }
    ])
    expect(pushTarget.getLastOptions()).toEqual({
      duration: 200,
      easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
      fill: 'none'
    })
    pushTarget.anim.onfinish?.()
    expect(pushDone).toHaveBeenCalledTimes(1)
    expect(pushTarget.el.style.removeProperty).toHaveBeenCalledWith('will-change')
    expect(pushTarget.el.style.removeProperty).toHaveBeenCalledWith('transform')
    expect(pushTarget.el.style.removeProperty).toHaveBeenCalledWith('opacity')

    // Pop transition
    const popTarget = createFakeAnimatedEl()
    const popDone = vi.fn()
    runUltraLightStackTransition({
      kind: 'pop',
      moving: popTarget.el,
      reducedMotion: false,
      onDone: popDone
    })
    expect(popTarget.getLastKeyframes()).toEqual([
      { transform: 'translate3d(0, 0, 0)', opacity: 1 },
      { transform: 'translate3d(28%, 0, 0)', opacity: 0 }
    ])
    expect(popTarget.getLastOptions()).toEqual({
      duration: 180,
      easing: 'cubic-bezier(0.32, 0, 0.67, 0)',
      fill: 'none'
    })
    popTarget.anim.onfinish?.()
    expect(popDone).toHaveBeenCalledTimes(1)
    expect(popTarget.el.style.removeProperty).toHaveBeenCalledWith('will-change')
    expect(popTarget.el.style.removeProperty).toHaveBeenCalledWith('transform')
    expect(popTarget.el.style.removeProperty).toHaveBeenCalledWith('opacity')

    // Reduced motion degrades to 100ms pure fade
    const reducedTarget = createFakeAnimatedEl()
    const reducedDone = vi.fn()
    runUltraLightStackTransition({
      kind: 'push',
      moving: reducedTarget.el,
      reducedMotion: true,
      onDone: reducedDone
    })
    expect(reducedTarget.props.get('will-change')).toBe('opacity')
    expect(reducedTarget.getLastKeyframes()).toEqual([{ opacity: 0 }, { opacity: 1 }])
    expect(reducedTarget.getLastOptions()).toEqual({
      duration: 100,
      easing: STACK_REDUCED_EASING,
      fill: 'none'
    })
    reducedTarget.anim.onfinish?.()
    expect(reducedDone).toHaveBeenCalledTimes(1)

    // Safety timeout cleans up if onfinish never fires
    vi.useFakeTimers()
    const timeoutTarget = createFakeAnimatedEl()
    const timeoutDone = vi.fn()
    runUltraLightStackTransition({
      kind: 'pop',
      moving: timeoutTarget.el,
      reducedMotion: false,
      onDone: timeoutDone
    })
    vi.advanceTimersByTime(350)
    expect(timeoutDone).toHaveBeenCalledTimes(1)
    expect(timeoutTarget.anim.cancel).toHaveBeenCalledTimes(1)
    expect(timeoutTarget.el.style.removeProperty).toHaveBeenCalledWith('will-change')

    // Cancel path does not invoke onDone and cleans up immediately
    const cancelTarget = createFakeAnimatedEl()
    const cancelDone = vi.fn()
    const cancel = runUltraLightStackTransition({
      kind: 'push',
      moving: cancelTarget.el,
      reducedMotion: false,
      onDone: cancelDone
    })
    cancel()
    expect(cancelDone).not.toHaveBeenCalled()
    expect(cancelTarget.anim.cancel).toHaveBeenCalledTimes(1)
    expect(cancelTarget.el.style.removeProperty).toHaveBeenCalledWith('opacity')
  })

  it('S1: omits heavy parallax, dim overlay, tapShield, MutationObserver, and outer overflow:hidden', () => {
    const code = stripComments(
      readFileSync(
        resolve(projectRoot, 'web-adapter/src/shims/harmony-native-stack-view.tsx'),
        'utf8'
      )
    )
    expect(code).not.toContain('host-stack-motion')
    expect(code).not.toContain('MutationObserver')
    expect(code).not.toContain('tapShield')
    expect(code).not.toContain('UNDER_SHIFT_PCT')
    expect(code).not.toContain('UNDER_DIM_OPACITY')
    expect(code).not.toContain("overflow: 'hidden'")
    expect(code).toContain('scheduleNextRouteWarmup')
  })

  it('S2: schedules gentle next-route warmup with 2000ms initial delay and 500ms inter-chunk delay', async () => {
    vi.useFakeTimers()
    expect(NEXT_WARMUP_INITIAL_DELAY_MS).toBe(2000)
    expect(NEXT_WARMUP_INTER_CHUNK_DELAY_MS).toBe(500)

    const loaded: string[] = []
    bootRoute(async () => {
      loaded.push('/appearance-settings')
      return { default: () => null }
    }, '/appearance-settings')
    bootRoute(async () => {
      loaded.push('/about')
      return { default: () => null }
    }, '/about')

    const dispose = scheduleNextRouteWarmup('/settings')
    await vi.advanceTimersByTimeAsync(1900)
    expect(loaded).toEqual([])

    await vi.advanceTimersByTimeAsync(150)
    expect(loaded).toEqual(['/appearance-settings'])

    await vi.advanceTimersByTimeAsync(400)
    expect(loaded).toEqual(['/appearance-settings'])

    await vi.advanceTimersByTimeAsync(150)
    expect(loaded).toEqual(['/appearance-settings', '/about'])
    dispose()
  })

  it('S4: keeps HomeTabPane pure opacity fade (100ms 0.72->1, zero translate3d) and preserves HdsTabs host detection', () => {
    const code = stripComments(
      readFileSync(
        resolve(projectRoot, 'web-adapter/src/shims/harmony-mobile-home-tab-bar.tsx'),
        'utf8'
      )
    )
    expect(code).toContain('HOME_TAB_PANE_FADE_MS = 100')
    expect(code).toContain('HOME_TAB_PANE_FROM_OPACITY = 0.72')
    expect(code).toContain("HOME_TAB_PANE_EASING = 'ease-out'")
    expect(code).toContain('effectiveIsHostBar = hostCtx.isHostBar || (!insideModal && !props.rail)')
    expect(code).toContain('secondTaps')
    expect(code).not.toContain('translate3d')
    expect(code).not.toContain('transform:')
    expect(code).toContain("el.style.removeProperty('will-change')")
    expect(code).toContain("el.style.removeProperty('opacity')")
  })
})
