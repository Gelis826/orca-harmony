let activeSharedValueTracker: Set<object> | null = null
const trackedSharedValues = new WeakSet<object>()

/**
 * Instruments a Reanimated SharedValue so reads via `.value` (and `.get()`, which in Reanimated v4
 * `makeMutable` delegates directly to `mutable.value`) are automatically recorded while probing a
 * worklet updater.
 *
 * CRITICAL: Reanimated v4's `makeMutable` defines `sv.get` and `sv.set` with
 * `{ configurable: false, enumerable: false, writable: false }`. Never attempt to redefine or
 * assign a non-configurable/non-writable `get` property (throws `TypeError: Cannot assign to read
 * only property 'get'` in strict mode and trips the root React ErrorBoundary on startup).
 * Also tracks instrumentation state in a `WeakSet` so frozen/sealed objects never throw.
 */
export function instrumentSharedValue<T>(sv: T): T {
  if (!sv || typeof sv !== 'object') {
    return sv
  }
  const obj = sv as Record<string, unknown>
  if (trackedSharedValues.has(obj)) {
    return sv
  }
  trackedSharedValues.add(obj)

  const desc = Object.getOwnPropertyDescriptor(obj, 'value')
  if (desc && desc.configurable && typeof desc.get === 'function') {
    try {
      Object.defineProperty(obj, 'value', {
        configurable: true,
        enumerable: desc.enumerable ?? true,
        get() {
          if (activeSharedValueTracker) {
            activeSharedValueTracker.add(obj)
          }
          return desc.get!.call(this)
        },
        set: desc.set
      })
    } catch {
      // Ignore if descriptor unexpectedly refuses redefinition
    }
  }

  const getDesc = Object.getOwnPropertyDescriptor(obj, 'get')
  if (
    typeof obj.get === 'function' &&
    (!getDesc || getDesc.configurable || getDesc.writable)
  ) {
    const origGet = obj.get as (...args: unknown[]) => unknown
    const trackedGet = function trackedGet(this: unknown, ...args: unknown[]) {
      if (activeSharedValueTracker) {
        activeSharedValueTracker.add(obj)
      }
      return origGet.apply(this, args)
    }
    try {
      if (!getDesc || getDesc.configurable) {
        Object.defineProperty(obj, 'get', {
          configurable: true,
          enumerable: getDesc ? getDesc.enumerable : false,
          writable: true,
          value: trackedGet
        })
      } else if (getDesc.writable) {
        obj.get = trackedGet
      }
    } catch {
      // Best-effort for non-standard SharedValue implementations
    }
  }

  return sv
}

export function discoverSharedValues(
  fn: () => unknown,
  existing: readonly object[] | null = null
): object[] {
  const prev = activeSharedValueTracker
  const tracked = new Set<object>(existing ?? [])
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

export function sameSharedValueList(
  a: readonly object[] | null,
  b: readonly object[] | null
): boolean {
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

/**
 * Creates a referentially stable wrapper that always invokes the latest callback stored in `ref`.
 * Prevents stale React props/state closures in auto-tracked Reanimated hooks (`useAnimatedStyle`,
 * `useDerivedValue`, `useAnimatedReaction`) when `resolvedDeps` stays unchanged across renders.
 */
export function createLatestCallbackProxy<TArgs extends unknown[], TResult>(ref: {
  current: (...args: TArgs) => TResult
}): (...args: TArgs) => TResult {
  return (...args: TArgs) => ref.current(...args)
}
