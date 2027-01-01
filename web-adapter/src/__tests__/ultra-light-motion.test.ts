import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  bootRoute,
  COMMON_WARM_PATTERNS,
  preloadBootRoutes,
  scheduleCommonRouteWarmup,
  WARMUP_INITIAL_DELAY_MS,
  WARMUP_INTER_CHUNK_DELAY_MS,
  WARMUP_INTERACTION_QUIET_MS
} from '../entry/boot-route-preload'

const projectRoot = resolve(import.meta.dirname, '../../..')

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

describe('Zero-flicker baseline guards & gentle idle route warmup', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('prioritizes session, group, and shared chat routes before settings and host list with tuned idle warmup', async () => {
    vi.useFakeTimers()
    expect(WARMUP_INITIAL_DELAY_MS).toBeGreaterThanOrEqual(1200)
    expect(WARMUP_INITIAL_DELAY_MS).toBeLessThanOrEqual(1500)
    expect(WARMUP_INTER_CHUNK_DELAY_MS).toBeGreaterThanOrEqual(250)
    expect(WARMUP_INTER_CHUNK_DELAY_MS).toBeLessThanOrEqual(300)
    expect(WARMUP_INTERACTION_QUIET_MS).toBeGreaterThanOrEqual(700)
    expect(WARMUP_INTERACTION_QUIET_MS).toBeLessThanOrEqual(800)

    const sessionIdx = COMMON_WARM_PATTERNS.indexOf('/h/[hostId]/session/[worktreeId]')
    const groupIdx = COMMON_WARM_PATTERNS.indexOf('/h/[hostId]/group/[groupId]')
    const sharedIdx = COMMON_WARM_PATTERNS.indexOf('/h/[hostId]/shared/[environmentId]/[sessionId]')
    const settingsIdx = COMMON_WARM_PATTERNS.indexOf('/settings')
    const hostIdx = COMMON_WARM_PATTERNS.indexOf('/h/[hostId]')
    expect(sessionIdx).toBe(0)
    expect(groupIdx).toBeGreaterThan(sessionIdx)
    expect(sharedIdx).toBeGreaterThan(sessionIdx)
    expect(sessionIdx).toBeLessThan(settingsIdx)
    expect(sessionIdx).toBeLessThan(hostIdx)
    expect(groupIdx).toBeLessThan(settingsIdx)
    expect(sharedIdx).toBeLessThan(settingsIdx)

    const loaded: string[] = []
    bootRoute(async () => {
      loaded.push('/settings')
      return { default: () => null }
    }, '/settings')
    bootRoute(async () => {
      loaded.push('/about')
      return { default: () => null }
    }, '/about')
    bootRoute(async () => {
      loaded.push('/h/[hostId]/session/[worktreeId]')
      return { default: () => null }
    }, '/h/[hostId]/session/[worktreeId]')
    bootRoute(async () => {
      loaded.push('/h/[hostId]')
      return { default: () => null }
    }, '/h/[hostId]')

    // Preload /h/[hostId] so warmup skips already-loaded Tier 1 entries.
    await preloadBootRoutes('/h/host-1')
    expect(loaded).toEqual(['/h/[hostId]'])

    scheduleCommonRouteWarmup()
    await vi.advanceTimersByTimeAsync(WARMUP_INITIAL_DELAY_MS - 100)
    expect(loaded).toEqual(['/h/[hostId]'])

    // Session warms before /settings, and Tier 1 warms before Tier 2 (/about).
    await vi.advanceTimersByTimeAsync(100)
    expect(loaded).toEqual(['/h/[hostId]', '/h/[hostId]/session/[worktreeId]'])

    await vi.advanceTimersByTimeAsync(WARMUP_INTER_CHUNK_DELAY_MS - 50)
    expect(loaded).toEqual(['/h/[hostId]', '/h/[hostId]/session/[worktreeId]'])

    await vi.advanceTimersByTimeAsync(50)
    expect(loaded).toEqual(['/h/[hostId]', '/h/[hostId]/session/[worktreeId]', '/settings'])

    await vi.advanceTimersByTimeAsync(WARMUP_INTER_CHUNK_DELAY_MS)
    expect(loaded).toEqual([
      '/h/[hostId]',
      '/h/[hostId]/session/[worktreeId]',
      '/settings',
      '/about'
    ])
  })

  it('keeps HomeTabPane pure passthrough (no S4 fade) and preserves HdsTabs host detection & secondTaps', () => {
    const code = stripComments(
      readFileSync(
        resolve(projectRoot, 'web-adapter/src/shims/harmony-mobile-home-tab-bar.tsx'),
        'utf8'
      )
    )
    expect(code).not.toContain('HOME_TAB_PANE_FADE_MS')
    expect(code).not.toContain('HOME_TAB_PANE_FROM_OPACITY')
    expect(code).not.toContain('HOME_TAB_PANE_EASING')
    expect(code).not.toContain('el.animate(')
    expect(code).toContain('effectiveIsHostBar = hostCtx.isHostBar || (!insideModal && !props.rail)')
    expect(code).toContain('secondTaps')
  })

  it('keeps window.__orcaReduceTransparency=true and wires S1 v2 NativeStackView interception', () => {
    const code = stripComments(
      readFileSync(resolve(projectRoot, 'web-adapter/scripts/build-harmony-web.mjs'), 'utf8')
    )
    expect(code).toContain('window.__orcaReduceTransparency=true')
    expect(code).toContain('harmony-native-stack-view.tsx')
    expect(code).toContain('views/NativeStackView')
  })
})
