import { createElement, lazy, useState, type ComponentType } from 'react'

type RouteComponent = ComponentType<Record<string, unknown>>
type RouteModule = { default: RouteComponent }
type Preload = () => Promise<unknown>

const scopedLayouts: { prefix: string; preload: Preload }[] = []
const screens: { pattern: string; preload: Preload; isLoaded: () => boolean }[] = []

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
    screens.push({ pattern: scope, preload, isLoaded: () => loaded !== null })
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

const SECONDARY_WARM_PATTERNS = [
  '/appearance-settings',
  '/host-settings',
  '/native-chat-settings',
  '/notifications',
  '/troubleshoot',
  '/about'
]

const NEXT_ROUTE_WARMUP_RULES: readonly { pattern: string; next: readonly string[] }[] = [
  {
    pattern: '/h/[hostId]',
    next: [
      '/h/[hostId]/session/[worktreeId]',
      '/h/[hostId]/tasks',
      '/h/[hostId]/automations',
      '/h/[hostId]/accounts',
      '/h/[hostId]/mcp'
    ]
  },
  {
    pattern: '/h/[hostId]/session/[worktreeId]',
    next: [
      '/h/[hostId]/source-control/[worktreeId]',
      '/h/[hostId]/files/[worktreeId]',
      '/h/[hostId]/files/preview/[worktreeId]',
      '/h/[hostId]/items/[worktreeId]',
      '/h/[hostId]/agent-history/[worktreeId]',
      '/h/[hostId]/review/[worktreeId]'
    ]
  },
  {
    pattern: '/h/[hostId]/source-control/[worktreeId]',
    next: ['/h/[hostId]/review/[worktreeId]']
  },
  {
    pattern: '/h/[hostId]/files/[worktreeId]',
    next: ['/h/[hostId]/files/preview/[worktreeId]']
  },
  {
    pattern: '/settings',
    next: SECONDARY_WARM_PATTERNS
  }
]

export const WARMUP_INITIAL_DELAY_MS = 2200
export const WARMUP_INTER_CHUNK_DELAY_MS = 350
export const NEXT_WARMUP_INITIAL_DELAY_MS = 2000
export const NEXT_WARMUP_INTER_CHUNK_DELAY_MS = 500
export const WARMUP_INTERACTION_QUIET_MS = 1200
export const WARMUP_IDLE_TIMEOUT_MS = 2000
export const WARMUP_MIN_IDLE_REMAINING_MS = 8

type IdleDeadlineLike = {
  didTimeout: boolean
  timeRemaining: () => number
}

type IdleWindowLike = {
  requestIdleCallback?: (cb: (deadline: IdleDeadlineLike) => void, opts?: { timeout: number }) => number
}

export interface RouteWarmupControllerOptions {
  queue: Preload[]
  initialDelayMs?: number
  interChunkDelayMs?: number
  interactionQuietMs?: number
  now?: () => number
  isHidden?: () => boolean
  win?: EventTarget & IdleWindowLike
  doc?: EventTarget & { visibilityState?: string }
  setTimer?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>
  clearTimer?: (id: ReturnType<typeof setTimeout>) => void
}

/**
 * Pure interaction-aware idle route warmup scheduler.
 * Defers chunk loading past cold-start settling, pauses whenever the user touches/scrolls/wheels,
 * pauses while hidden, and removes all global interaction listeners once the queue completes.
 */
export function startInteractionAwareWarmup(opts: RouteWarmupControllerOptions): () => void {
  const {
    queue,
    initialDelayMs = WARMUP_INITIAL_DELAY_MS,
    interChunkDelayMs = WARMUP_INTER_CHUNK_DELAY_MS,
    interactionQuietMs = WARMUP_INTERACTION_QUIET_MS,
    now = () => Date.now(),
    win = typeof window !== 'undefined' ? (window as unknown as EventTarget & Partial<IdleWindowLike>) : undefined,
    doc = typeof document !== 'undefined' ? (document as unknown as EventTarget & { visibilityState?: string }) : undefined,
    setTimer = (cb, ms) => setTimeout(cb, ms),
    clearTimer = (id) => clearTimeout(id)
  } = opts
  const isHidden =
    opts.isHidden ?? (() => Boolean(doc && typeof doc.visibilityState === 'string' && doc.visibilityState === 'hidden'))

  if (queue.length === 0) {
    return () => {}
  }

  let index = 0
  let disposed = false
  let pendingTimer: ReturnType<typeof setTimeout> | null = null
  let lastInteractionAt = 0

  const detachInteractionListeners = () => {
    if (!win || typeof win.removeEventListener !== 'function') {
      return
    }
    win.removeEventListener('touchstart', markInteraction, { capture: true })
    win.removeEventListener('pointerdown', markInteraction, { capture: true })
    win.removeEventListener('wheel', markInteraction, { capture: true })
    win.removeEventListener('scroll', markInteraction, { capture: true })
  }

  const dispose = () => {
    if (disposed) {
      return
    }
    disposed = true
    if (pendingTimer !== null) {
      clearTimer(pendingTimer)
      pendingTimer = null
    }
    detachInteractionListeners()
  }

  const scheduleAfter = (delayMs: number) => {
    if (disposed || index >= queue.length) {
      dispose()
      return
    }
    if (pendingTimer !== null) {
      clearTimer(pendingTimer)
    }
    pendingTimer = setTimer(() => {
      pendingTimer = null
      requestNextIdle()
    }, Math.max(50, delayMs))
  }

  const markInteraction = () => {
    lastInteractionAt = now()
  }

  const runOne = () => {
    if (disposed || index >= queue.length) {
      dispose()
      return
    }
    if (isHidden()) {
      scheduleAfter(interactionQuietMs)
      return
    }
    const quietElapsed = lastInteractionAt > 0 ? now() - lastInteractionAt : interactionQuietMs
    if (quietElapsed < interactionQuietMs) {
      scheduleAfter(interactionQuietMs - quietElapsed + 50)
      return
    }
    const task = queue[index++]
    if (!task) {
      dispose()
      return
    }
    void Promise.resolve()
      .then(() => task())
      .catch(() => {})
      .finally(() => {
        if (disposed || index >= queue.length) {
          dispose()
        } else {
          scheduleAfter(interChunkDelayMs)
        }
      })
  }

  const requestNextIdle = () => {
    if (disposed || index >= queue.length) {
      dispose()
      return
    }
    if (win && typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(
        (deadline) => {
          if (disposed) {
            return
          }
          if (
            !deadline.didTimeout &&
            typeof deadline.timeRemaining === 'function' &&
            deadline.timeRemaining() < WARMUP_MIN_IDLE_REMAINING_MS
          ) {
            scheduleAfter(250)
            return
          }
          runOne()
        },
        { timeout: WARMUP_IDLE_TIMEOUT_MS }
      )
    } else {
      runOne()
    }
  }

  if (win && typeof win.addEventListener === 'function') {
    win.addEventListener('touchstart', markInteraction, { passive: true, capture: true })
    win.addEventListener('pointerdown', markInteraction, { passive: true, capture: true })
    win.addEventListener('wheel', markInteraction, { passive: true, capture: true })
    win.addEventListener('scroll', markInteraction, { passive: true, capture: true })
  }

  scheduleAfter(initialDelayMs)
  return dispose
}

/**
 * Warms high-frequency routes one-by-one during genuine idle time after cold-start settling so
 * navigating from Home buttons feels instantaneous without janking the first 1-3s of interaction.
 * Tier 1 (core paths) runs before Tier 2 (lightweight settings subpages).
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
      if (entry.pattern === pattern && !entry.isLoaded()) {
        push(entry.preload)
      }
    }
  }
  for (const pattern of SECONDARY_WARM_PATTERNS) {
    for (const entry of screens) {
      if (entry.pattern === pattern && !entry.isLoaded()) {
        push(entry.preload)
      }
    }
  }
  if (queue.length === 0) {
    return
  }
  startInteractionAwareWarmup({ queue })
}

let disposeActiveNextWarmup: (() => void) | null = null

/**
 * Gently warms the likeliest next-hop routes for the active pathname after the user stays idle
 * for 2s (500ms between chunks). Pauses immediately on touch/scroll/background and cancels any
 * previously scheduled next-hop warmup when navigating elsewhere.
 */
export function scheduleNextRouteWarmup(rawPathname: string): () => void {
  if (disposeActiveNextWarmup) {
    disposeActiveNextWarmup()
    disposeActiveNextWarmup = null
  }
  const pathname = normalizePathname(rawPathname)
  const matchedRule = NEXT_ROUTE_WARMUP_RULES.find(({ pattern }) =>
    matchesRoutePattern(pathname, pattern)
  )
  if (!matchedRule) {
    return () => {}
  }
  const queue: Preload[] = []
  const seen = new Set<Preload>()
  for (const nextPattern of matchedRule.next) {
    for (const entry of screens) {
      if (entry.pattern === nextPattern && !entry.isLoaded() && !seen.has(entry.preload)) {
        seen.add(entry.preload)
        queue.push(entry.preload)
      }
    }
  }
  if (queue.length === 0) {
    return () => {}
  }
  const dispose = startInteractionAwareWarmup({
    queue,
    initialDelayMs: NEXT_WARMUP_INITIAL_DELAY_MS,
    interChunkDelayMs: NEXT_WARMUP_INTER_CHUNK_DELAY_MS
  })
  disposeActiveNextWarmup = dispose
  return () => {
    dispose()
    if (disposeActiveNextWarmup === dispose) {
      disposeActiveNextWarmup = null
    }
  }
}
