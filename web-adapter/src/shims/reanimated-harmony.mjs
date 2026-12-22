// Extends upstream's lightweight web-entry/reanimated-page.mjs with layout animations used on root
// Home tabs AND automatic SharedValue dependency tracking for web builds without the Babel plugin.
import { useLayoutEffect, useRef } from 'react'
import {
  useAnimatedReaction as origUseAnimatedReaction,
  useAnimatedStyle as origUseAnimatedStyle,
  useDerivedValue as origUseDerivedValue,
  useSharedValue as origUseSharedValue,
  withTiming as origWithTiming
} from '../../../orca-upstream/mobile/web-entry/reanimated-page.mjs'
import {
  createLatestCallbackProxy,
  discoverSharedValues,
  instrumentSharedValue,
  sameSharedValueList
} from './reanimated-tracker'

export { default } from '../../../orca-upstream/mobile/web-entry/reanimated-page.mjs'
export {
  cancelAnimation,
  withSpring,
  ReduceMotion,
  cubicBezier,
  NativeEventsManager,
  Easing,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useEvent,
  useFrameCallback,
  useReducedMotion,
  interpolateColor,
  interpolate,
  isSharedValue,
  measure,
  scrollTo,
  setGestureState,
  runOnJS,
  runOnUI
} from '../../../orca-upstream/mobile/web-entry/reanimated-page.mjs'
export {
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  FadeOutUp
} from '../../../orca-upstream/mobile/node_modules/react-native-reanimated/lib/module/layoutReanimation/defaultAnimations/Fade.js'
export {
  LinearTransition,
  SequencedTransition,
  FadingTransition
} from '../../../orca-upstream/mobile/node_modules/react-native-reanimated/lib/module/layoutReanimation/defaultTransitions/index.js'

export { instrumentSharedValue }

/**
 * Anchors the first animation tick when a `withTiming` animation starts during a heavy mount
 * frame (such as presenting `HomeMoreSheet` / `BottomDrawer`), so mount + initial raster time
 * does not consume the opening 80%+ of an ease-out curve and teleport the sheet on Frame 1.
 */
export function withTiming(toValue, userConfig, callback) {
  const anim = origWithTiming(toValue, userConfig, callback)
  if (!anim || typeof anim !== 'object') {
    return anim
  }
  const duration =
    typeof userConfig?.duration === 'number' && Number.isFinite(userConfig.duration)
      ? userConfig.duration
      : 300
  const origOnStart = anim.onStart
  const origOnFrame = anim.onFrame
  if (typeof origOnStart === 'function' && typeof origOnFrame === 'function' && duration > 48) {
    anim.onStart = (animation, value, now, previousAnimation) => {
      const continuingSame =
        previousAnimation &&
        previousAnimation.type === 'timing' &&
        previousAnimation.toValue === toValue &&
        previousAnimation.startTime
      origOnStart(animation, value, now, previousAnimation)
      animation.__harmonyHasMoved = Boolean(continuingSame)
    }
    anim.onFrame = (animation, now) => {
      if (!animation.__harmonyHasMoved && typeof animation.startTime === 'number') {
        const lag = now - animation.startTime
        if (lag > 0) {
          animation.__harmonyHasMoved = true
          if (
            typeof window !== 'undefined' &&
            typeof requestAnimationFrame === 'function' &&
            lag > 32 &&
            lag < duration
          ) {
            animation.startTime = now - 16
          }
        }
      }
      return origOnFrame(animation, now)
    }
  }
  return anim
}

export function useSharedValue(initialValue) {
  return instrumentSharedValue(origUseSharedValue(initialValue))
}

export function useAnimatedStyle(updater, dependencies, adapters, isAnimatedProps = false) {
  const latestUpdaterRef = useRef(updater)
  latestUpdaterRef.current = updater

  const stableWrapperRef = useRef(null)
  if (!stableWrapperRef.current) {
    stableWrapperRef.current = createLatestCallbackProxy(latestUpdaterRef)
  }

  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  const autoTrack = dependencies === undefined && !updater?.__closure
  if (autoTrack) {
    // Union newly reached conditional-branch SharedValues with previously discovered ones so
    // turning a branch on later immediately subscribes to its SharedValues.
    const discovered = discoverSharedValues(updater, trackedRef.current)
    if (!sameSharedValueList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }

  const useStableProxy = !updater?.__closure

  // Trigger an immediate style sync whenever the component re-renders with updated React props/state
  // (for example, `AutoHeight`'s `measured: false -> true`, `DragReorderRow`'s `ready`, or
  // `display` switching). Running in `useLayoutEffect` paints updated DOM styles BEFORE browser
  // paint so `AutoHeight` never flashes a 1-frame collapse to 0px while switching to position:absolute.
  const handle = origUseAnimatedStyle(
    useStableProxy ? stableWrapperRef.current : updater,
    resolvedDeps,
    adapters,
    isAnimatedProps
  )

  const prevDepsRef = useRef(resolvedDeps)
  const didMountRef = useRef(false)

  useLayoutEffect(() => {
    const depsChanged =
      autoTrack || !sameSharedValueList(prevDepsRef.current, resolvedDeps)
    prevDepsRef.current = resolvedDeps
    if (!didMountRef.current) {
      didMountRef.current = true
      return
    }
    if (!depsChanged || !handle) {
      return
    }
    if (handle.initial && useStableProxy) {
      handle.initial.updater = stableWrapperRef.current
    }
    const runner = handle.styleUpdaterContainer?.current
    if (typeof runner === 'function') {
      try {
        runner(true)
      } catch {
        // Best-effort live sync
      }
    }
  })

  return handle
}

export function useDerivedValue(updater, dependencies) {
  const latestUpdaterRef = useRef(updater)
  latestUpdaterRef.current = updater

  const stableWrapperRef = useRef(null)
  if (!stableWrapperRef.current) {
    stableWrapperRef.current = createLatestCallbackProxy(latestUpdaterRef)
  }

  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  const autoTrack = dependencies === undefined && !updater?.__closure
  if (autoTrack) {
    const discovered = discoverSharedValues(updater, trackedRef.current)
    if (!sameSharedValueList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }
  return instrumentSharedValue(
    origUseDerivedValue(autoTrack ? stableWrapperRef.current : updater, resolvedDeps)
  )
}

export function useAnimatedReaction(prepare, react, dependencies) {
  const latestPrepareRef = useRef(prepare)
  latestPrepareRef.current = prepare
  const latestReactRef = useRef(react)
  latestReactRef.current = react

  const stablePrepareRef = useRef(null)
  if (!stablePrepareRef.current) {
    stablePrepareRef.current = createLatestCallbackProxy(latestPrepareRef)
  }
  const stableReactRef = useRef(null)
  if (!stableReactRef.current) {
    stableReactRef.current = createLatestCallbackProxy(latestReactRef)
  }

  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  const autoTrack = dependencies === undefined && !prepare?.__closure
  if (autoTrack) {
    const discovered = discoverSharedValues(prepare, trackedRef.current)
    if (!sameSharedValueList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }
  return origUseAnimatedReaction(
    autoTrack ? stablePrepareRef.current : prepare,
    autoTrack ? stableReactRef.current : react,
    resolvedDeps
  )
}
