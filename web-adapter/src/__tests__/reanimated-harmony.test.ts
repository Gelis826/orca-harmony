import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { discoverSharedValuesWithResult } from '../shims/reanimated-tracker'

const {
  origUseSharedValue,
  origUseAnimatedStyle,
  origUseDerivedValue,
  origUseAnimatedReaction,
  origWithSpring,
  origWithTiming
} = vi.hoisted(() => ({
  origUseSharedValue: vi.fn(<T,>(initialValue: T) => {
    let raw = initialValue
    return {
      get value() {
        return raw
      },
      set value(next: T) {
        raw = next
      }
    }
  }),
  origUseAnimatedStyle: vi.fn(
    (updater: () => Record<string, unknown>, deps?: readonly unknown[]) => ({
      initial: { value: updater(), updater },
      deps
    })
  ),
  origUseDerivedValue: vi.fn((updater: () => unknown, deps?: readonly unknown[]) => ({
    value: updater(),
    updater,
    deps
  })),
  origUseAnimatedReaction: vi.fn(
    (
      prepare: () => unknown,
      react: (cur: unknown, prev: unknown) => void,
      deps?: readonly unknown[]
    ) => ({
      prepare,
      react,
      deps
    })
  ),
  origWithSpring: vi.fn((toValue: number) => ({
    type: 'spring',
    toValue,
    lastTimestamp: 0,
    velocity: 0,
    current: 0,
    onStart(animation: Record<string, unknown>, value: number, now: number, prev?: { velocity?: number }) {
      animation.current = value
      animation.lastTimestamp = now
      animation.velocity = prev?.velocity ?? 42
    },
    onFrame(animation: Record<string, unknown>, now: number) {
      animation.lastTimestamp = now
      return false
    }
  })),
  origWithTiming: vi.fn((toValue: number, config?: { duration?: number }) => {
    const duration = config?.duration ?? 300
    return {
      type: 'timing',
      toValue,
      startTime: 0,
      startValue: 0,
      current: 0,
      onStart(animation: Record<string, unknown>, value: number, now: number) {
        animation.startTime = now
        animation.startValue = value
        animation.current = value
      },
      onFrame(animation: Record<string, unknown>, now: number) {
        const elapsed = now - Number(animation.startTime)
        const progress = Math.min(1, Math.max(0, elapsed / duration))
        animation.current =
          Number(animation.startValue) + (toValue - Number(animation.startValue)) * progress
        return progress >= 1
      }
    }
  })
}))

vi.mock('../../../orca-upstream/mobile/web-entry/reanimated-page.mjs', () => ({
  default: {},
  cancelAnimation: vi.fn(),
  withSpring: origWithSpring,
  withTiming: origWithTiming,
  ReduceMotion: {},
  cubicBezier: vi.fn(),
  NativeEventsManager: vi.fn(),
  Easing: {},
  useAnimatedRef: vi.fn(),
  useAnimatedScrollHandler: vi.fn(),
  useEvent: vi.fn(),
  useFrameCallback: vi.fn(),
  useReducedMotion: vi.fn(),
  useSharedValue: origUseSharedValue,
  useAnimatedStyle: origUseAnimatedStyle,
  useDerivedValue: origUseDerivedValue,
  useAnimatedReaction: origUseAnimatedReaction,
  interpolateColor: vi.fn(),
  interpolate: vi.fn(),
  isSharedValue: vi.fn(),
  measure: vi.fn(),
  scrollTo: vi.fn(),
  setGestureState: vi.fn(),
  runOnJS: vi.fn(),
  runOnUI: vi.fn()
}))

vi.mock(
  '../../../orca-upstream/mobile/node_modules/react-native-reanimated/lib/module/layoutReanimation/defaultAnimations/Fade.js',
  () => ({
    FadeIn: {},
    FadeInDown: {},
    FadeInUp: {},
    FadeOut: {},
    FadeOutDown: {},
    FadeOutUp: {}
  })
)

vi.mock(
  '../../../orca-upstream/mobile/node_modules/react-native-reanimated/lib/module/layoutReanimation/defaultTransitions/index.js',
  () => ({
    LinearTransition: {},
    SequencedTransition: {},
    FadingTransition: {}
  })
)

import {
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withSpring,
  withTiming
} from '../shims/reanimated-harmony.mjs'

describe('reanimated-harmony zero-overhead explicit-deps pass-through', () => {
  beforeEach(() => {
    origUseSharedValue.mockClear()
    origUseAnimatedStyle.mockClear()
    origUseDerivedValue.mockClear()
    origUseAnimatedReaction.mockClear()
    origWithTiming.mockClear()
  })

  it('re-exports upstream useSharedValue directly without SharedValue.value getter hijacking', () => {
    expect(useSharedValue).toBe(origUseSharedValue)
    const sv = useSharedValue(0.25)
    expect(sv.value).toBe(0.25)
    const probed = discoverSharedValuesWithResult(() => sv.value)
    expect(probed.tracked).toEqual([])
  })

  it('passes explicit-deps useAnimatedStyle/useDerivedValue/useAnimatedReaction straight to upstream hooks', () => {
    const sv = useSharedValue(12)
    const styleUpdater = () => ({ transform: [{ translateY: sv.value }] })
    const derivedUpdater = () => sv.value * 2
    const prepare = () => sv.value
    const react = () => {}

    function Harness() {
      useAnimatedStyle(styleUpdater, [sv])
      useDerivedValue(derivedUpdater, [sv])
      useAnimatedReaction(prepare, react, [sv])
      return null
    }

    renderToStaticMarkup(React.createElement(Harness))

    // Exact caller closures forwarded (no Proxy wrapper, no extra useLayoutEffect)
    expect(origUseAnimatedStyle).toHaveBeenCalledWith(styleUpdater, [sv], undefined, false)
    expect(origUseDerivedValue).toHaveBeenCalledWith(derivedUpdater, [sv])
    expect(origUseAnimatedReaction).toHaveBeenCalledWith(prepare, react, [sv])
  })

  it('preserves withTiming frame-1 lag anchoring during heavy mount frames', () => {
    const prevWin = (globalThis as { window?: unknown }).window
    const prevRaf = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame
    ;(globalThis as { window?: unknown }).window = {}
    ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1
    try {
      const anim = withTiming(1, { duration: 240 }) as {
        startTime: number
        current: number
        onStart: (a: unknown, v: number, now: number, prev?: unknown) => void
        onFrame: (a: unknown, now: number) => boolean
      }
      anim.onStart(anim, 0, 1000)
      // Simulate heavy 120ms mount lag on frame 1 -> startTime anchors to 1120 - 16 = 1104
      const finished = anim.onFrame(anim, 1120)
      expect(finished).toBe(false)
      expect(anim.startTime).toBe(1104)
      expect(anim.current).toBeCloseTo(16 / 240, 4)
    } finally {
      ;(globalThis as { window?: unknown }).window = prevWin
      ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = prevRaf
    }
  })

  it('anchors withSpring frame-1 lag on fresh start without overriding previousAnimation continuity', () => {
    const prevWin = (globalThis as { window?: unknown }).window
    const prevRaf = (globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame
    ;(globalThis as { window?: unknown }).window = {}
    ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = () => 1
    try {
      const freshSeenLag: number[] = []
      origWithSpring.mockImplementationOnce(() => ({
        type: 'spring',
        toValue: 1,
        lastTimestamp: 0,
        velocity: 0,
        current: 0,
        onStart(animation: Record<string, unknown>, value: number, now: number) {
          animation.current = value
          animation.lastTimestamp = now
          animation.velocity = 42
        },
        onFrame(animation: Record<string, unknown>, now: number) {
          freshSeenLag.push(now - Number(animation.lastTimestamp))
          animation.lastTimestamp = now
          return false
        }
      }))
      const fresh = withSpring(1) as {
        lastTimestamp: number
        velocity: number
        onStart: (a: unknown, v: number, now: number, prev?: unknown) => void
        onFrame: (a: unknown, now: number) => boolean
      }
      fresh.onStart(fresh, 0, 1000)
      fresh.onFrame(fresh, 1120)
      expect(freshSeenLag).toEqual([16])
      expect(fresh.velocity).toBe(42)

      // When previousAnimation is present (drag release), velocity & timestamp must NOT be re-anchored.
      const seenLag: number[] = []
      origWithSpring.mockImplementationOnce(() => ({
        type: 'spring',
        toValue: 1,
        lastTimestamp: 0,
        velocity: 0,
        current: 0,
        onStart(animation: Record<string, unknown>, value: number, now: number) {
          animation.current = value
          animation.lastTimestamp = now
          animation.velocity = 800
        },
        onFrame(animation: Record<string, unknown>, now: number) {
          seenLag.push(now - Number(animation.lastTimestamp))
          animation.lastTimestamp = now
          return false
        }
      }))
      const continued = withSpring(1) as {
        lastTimestamp: number
        velocity: number
        onStart: (a: unknown, v: number, now: number, prev?: unknown) => void
        onFrame: (a: unknown, now: number) => boolean
      }
      continued.onStart(continued, 0, 1000, { velocity: 800 })
      continued.onFrame(continued, 1120)
      expect(seenLag).toEqual([120])
      expect(continued.velocity).toBe(800)
    } finally {
      ;(globalThis as { window?: unknown }).window = prevWin
      ;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame = prevRaf
    }
  })
})
