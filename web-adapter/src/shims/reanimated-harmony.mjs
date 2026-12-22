// Extends upstream's lightweight web-entry/reanimated-page.mjs with layout animations used on root
// Home tabs AND automatic SharedValue dependency tracking for web builds without the Babel plugin.
import { useEffect, useRef } from 'react'
import {
  useAnimatedReaction as origUseAnimatedReaction,
  useAnimatedStyle as origUseAnimatedStyle,
  useDerivedValue as origUseDerivedValue,
  useSharedValue as origUseSharedValue
} from '../../../orca-upstream/mobile/web-entry/reanimated-page.mjs'

export { default } from '../../../orca-upstream/mobile/web-entry/reanimated-page.mjs'
export {
  cancelAnimation,
  withSpring,
  withTiming,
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

let activeSharedValueTracker = null

function instrumentSharedValue(sv) {
  if (!sv || typeof sv !== 'object' || sv.__orcaTracked) {
    return sv
  }
  const desc = Object.getOwnPropertyDescriptor(sv, 'value')
  if (desc && desc.configurable && typeof desc.get === 'function') {
    Object.defineProperty(sv, 'value', {
      configurable: true,
      enumerable: desc.enumerable ?? true,
      get() {
        if (activeSharedValueTracker) {
          activeSharedValueTracker.add(sv)
        }
        return desc.get.call(this)
      },
      set: desc.set
    })
  }
  try {
    Object.defineProperty(sv, '__orcaTracked', {
      value: true,
      enumerable: false,
      configurable: false
    })
  } catch {
    sv.__orcaTracked = true
  }
  return sv
}

function discoverSharedValues(fn) {
  const prev = activeSharedValueTracker
  const tracked = new Set()
  activeSharedValueTracker = tracked
  try {
    fn()
  } catch {
    // Ignore probe errors if updater depends on transient state
  } finally {
    activeSharedValueTracker = prev
  }
  return Array.from(tracked)
}

function sameList(a, b) {
  if (!a || !b || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false
    }
  }
  return true
}

export function useSharedValue(initialValue) {
  return instrumentSharedValue(origUseSharedValue(initialValue))
}

export function useAnimatedStyle(updater, dependencies, adapters, isAnimatedProps = false) {
  const latestUpdaterRef = useRef(updater)
  latestUpdaterRef.current = updater

  const stableWrapperRef = useRef(null)
  if (!stableWrapperRef.current) {
    stableWrapperRef.current = () => latestUpdaterRef.current()
  }

  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  if (dependencies === undefined && !updater?.__closure) {
    const discovered = discoverSharedValues(updater)
    if (!sameList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }

  // Trigger an immediate style sync whenever the component re-renders with updated React props/state
  // (for example, `display` switching between 'used' and 'remaining' or `reduceMotion` toggling).
  const handle = origUseAnimatedStyle(
    dependencies === undefined && !updater?.__closure ? stableWrapperRef.current : updater,
    resolvedDeps,
    adapters,
    isAnimatedProps
  )

  useEffect(() => {
    if (dependencies === undefined && !updater?.__closure && handle?.initial) {
      handle.initial.updater = stableWrapperRef.current
    }
  })

  return handle
}

export function useDerivedValue(updater, dependencies) {
  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  if (dependencies === undefined && !updater?.__closure) {
    const discovered = discoverSharedValues(updater)
    if (!sameList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }
  return instrumentSharedValue(origUseDerivedValue(updater, resolvedDeps))
}

export function useAnimatedReaction(prepare, react, dependencies) {
  const trackedRef = useRef(null)
  let resolvedDeps = dependencies
  if (dependencies === undefined && !prepare?.__closure) {
    const discovered = discoverSharedValues(prepare)
    if (!sameList(trackedRef.current, discovered)) {
      trackedRef.current = discovered
    }
    resolvedDeps = trackedRef.current
  }
  return origUseAnimatedReaction(prepare, react, resolvedDeps)
}
