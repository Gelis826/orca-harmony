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

export function discoverSharedValuesWithResult<TResult>(
  fn: () => TResult,
  existing: readonly object[] | null = null
): { tracked: object[]; hasResult: boolean; result: TResult | undefined } {
  const prev = activeSharedValueTracker
  const tracked = new Set<object>(existing ?? [])
  activeSharedValueTracker = tracked
  let hasResult = false
  let result: TResult | undefined
  try {
    result = fn()
    hasResult = true
  } catch {
    // Ignore probe errors if updater depends on transient state
  } finally {
    activeSharedValueTracker = prev
  }
  return { tracked: Array.from(tracked), hasResult, result }
}

export function discoverSharedValues(
  fn: () => unknown,
  existing: readonly object[] | null = null
): object[] {
  return discoverSharedValuesWithResult(fn, existing).tracked
}

function sameTransformList(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true
  }
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    const itemA = a[i]
    const itemB = b[i]
    if (itemA === itemB) {
      continue
    }
    if (
      !itemA ||
      !itemB ||
      typeof itemA !== 'object' ||
      typeof itemB !== 'object'
    ) {
      return false
    }
    const keysA = Object.keys(itemA as Record<string, unknown>)
    const keysB = Object.keys(itemB as Record<string, unknown>)
    if (keysA.length !== keysB.length) {
      return false
    }
    for (let k = 0; k < keysA.length; k += 1) {
      const key = keysA[k]!
      if (
        !Object.prototype.hasOwnProperty.call(itemB, key) ||
        !Object.is(
          (itemA as Record<string, unknown>)[key],
          (itemB as Record<string, unknown>)[key]
        )
      ) {
        return false
      }
    }
  }
  return true
}

/**
 * Shallowly compares two plain animated style objects (including `transform` entry arrays)
 * so HarmonyOS's auto-tracked `useAnimatedStyle` skips redundant synchronous `runner(true)`
 * DOM style flushes on unrelated React re-renders.
 */
export function sameStyleSnapshot(prev: unknown, next: unknown): boolean {
  if (Object.is(prev, next)) {
    return true
  }
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object') {
    return false
  }
  if (Array.isArray(prev) || Array.isArray(next)) {
    return false
  }
  const objA = prev as Record<string, unknown>
  const objB = next as Record<string, unknown>
  const keysA = Object.keys(objA)
  const keysB = Object.keys(objB)
  if (keysA.length !== keysB.length) {
    return false
  }
  for (let i = 0; i < keysA.length; i += 1) {
    const key = keysA[i]!
    if (!Object.prototype.hasOwnProperty.call(objB, key)) {
      return false
    }
    const valA = objA[key]
    const valB = objB[key]
    if (key === 'transform') {
      if (!sameTransformList(valA, valB)) {
        return false
      }
    } else if (!Object.is(valA, valB)) {
      return false
    }
  }
  return true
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
