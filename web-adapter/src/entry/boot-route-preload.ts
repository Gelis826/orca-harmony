import { createElement, lazy, useState, type ComponentType } from 'react'

type RouteComponent = ComponentType<Record<string, unknown>>
type RouteModule = { default: RouteComponent }
type Preload = () => Promise<unknown>

const scopedLayouts: { prefix: string; preload: Preload }[] = []
const screens: { pattern: string; preload: Preload }[] = []

function isDynamicSegment(segment: string): boolean {
  return segment.startsWith('[') && segment.endsWith(']')
}

function isRestSegment(segment: string): boolean {
  return isDynamicSegment(segment) && segment.slice(1, -1).startsWith('...')
}

/** Matches Expo Router route patterns including `[param]` and trailing `[...rest]` segments. */
export function matchesRoutePattern(pathname: string, pattern: string): boolean {
  const actual = pathname.split('/')
  const expected = pattern.split('/')
  const hasTrailingRest = isRestSegment(expected[expected.length - 1] ?? '')
  const fixed = hasTrailingRest ? expected.length - 1 : expected.length
  if (hasTrailingRest ? actual.length <= fixed : actual.length !== fixed) {
    return false
  }
  return (
    expected.slice(0, fixed).every((segment, index) => {
      const value = actual[index]
      if (value === undefined) {
        return false
      }
      return isDynamicSegment(segment) ? value.length > 0 : segment === value
    }) && actual.slice(fixed).every((value) => value.length > 0)
  )
}

/**
 * Wraps a lazy-loaded route module so routes preloaded before initial render mount
 * synchronously without triggering a Suspense flash, while all other routes stay code-split.
 */
export function bootRoute(
  load: () => Promise<RouteModule>,
  scope: string | null,
  layoutPrefix?: string
): RouteModule {
  let loaded: RouteComponent | null = null
  let pending: Promise<RouteModule> | null = null
  const preload = (): Promise<RouteModule> =>
    (pending ??= load().then(
      (mod) => {
        loaded = mod.default
        return mod
      },
      (error: unknown) => {
        pending = null
        throw error
      }
    ))

  const Lazy = lazy(preload)
  function BootRoute(props: Record<string, unknown>) {
    const [Route] = useState<RouteComponent>(() => loaded ?? Lazy)
    return createElement(Route, props)
  }

  if (scope === 'layout') {
    scopedLayouts.push({ prefix: layoutPrefix ?? '/', preload })
  } else if (scope !== null) {
    screens.push({ pattern: scope, preload })
  }
  return { default: BootRoute }
}

function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') {
    return '/'
  }
  const trimmed = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/** Preloads only the layouts and screen matching the initial pathname before first render. */
export async function preloadBootRoutes(rawPathname: string): Promise<void> {
  const pathname = normalizePathname(rawPathname)
  const matchingLayouts = scopedLayouts.filter(
    ({ prefix }) =>
      prefix === '/' || pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
  const matchingScreens = screens.filter(({ pattern }) =>
    matchesRoutePattern(pathname, pattern)
  )
  const fixedScreens = matchingScreens.filter(
    ({ pattern }) => !pattern.split('/').some((segment) => segment.startsWith('[...'))
  )
  const targetScreens = fixedScreens.length > 0 ? fixedScreens : matchingScreens

  await Promise.allSettled([
    ...matchingLayouts.map(({ preload }) => preload()),
    ...targetScreens.map(({ preload }) => preload())
  ])
}

const COMMON_WARM_PATTERNS = [
  '/settings',
  '/h/[hostId]',
  '/h/[hostId]/session/[worktreeId]',
  '/pair-scan',
  '/pair'
]

/**
 * Warms high-frequency routes one-by-one during browser idle time after first paint so
 * navigating from Home buttons feels instantaneous without hurting cold-start time.
 */
export function scheduleCommonRouteWarmup(): void {
  const queue: Preload[] = []
  const seen = new Set<Preload>()
  const push = (fn: Preload) => {
    if (!seen.has(fn)) {
      seen.add(fn)
      queue.push(fn)
    }
  }
  for (const { preload } of scopedLayouts) {
    push(preload)
  }
  for (const pattern of COMMON_WARM_PATTERNS) {
    for (const entry of screens) {
      if (entry.pattern === pattern) {
        push(entry.preload)
      }
    }
  }
  if (queue.length === 0) {
    return
  }

  let index = 0
  const scheduleNext = () => {
    if (index >= queue.length) {
      return
    }
    const run = () => {
      const task = queue[index++]
      if (!task) return
      void Promise.resolve()
        .then(() => task())
        .catch(() => {})
        .finally(() => {
          setTimeout(scheduleNext, 120)
        })
    }
    const win = typeof window !== 'undefined' ? (window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void }) : null
    if (win && typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(run, { timeout: 1500 })
    } else {
      setTimeout(run, 200)
    }
  }

  setTimeout(scheduleNext, 800)
}
