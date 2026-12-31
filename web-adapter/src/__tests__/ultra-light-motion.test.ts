import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  bootRoute,
  preloadBootRoutes,
  scheduleCommonRouteWarmup,
  WARMUP_INITIAL_DELAY_MS,
  WARMUP_INTER_CHUNK_DELAY_MS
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

  it('keeps gentle Tier 1 + Tier 2 idle route warmup with >= 2000ms initial delay', async () => {
    vi.useFakeTimers()
    expect(WARMUP_INITIAL_DELAY_MS).toBeGreaterThanOrEqual(2000)
    expect(WARMUP_INTER_CHUNK_DELAY_MS).toBe(350)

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
      loaded.push('/h/[hostId]')
      return { default: () => null }
    }, '/h/[hostId]')

    // Preload /h/[hostId] so warmup skips already-loaded Tier 1 entries.
    await preloadBootRoutes('/h/host-1')
    expect(loaded).toEqual(['/h/[hostId]'])

    scheduleCommonRouteWarmup()
    await vi.advanceTimersByTimeAsync(WARMUP_INITIAL_DELAY_MS - 100)
    expect(loaded).toEqual(['/h/[hostId]'])

    // Tier 1 (/settings) warms before Tier 2 (/about).
    await vi.advanceTimersByTimeAsync(100)
    expect(loaded).toEqual(['/h/[hostId]', '/settings'])

    await vi.advanceTimersByTimeAsync(WARMUP_INTER_CHUNK_DELAY_MS - 50)
    expect(loaded).toEqual(['/h/[hostId]', '/settings'])

    await vi.advanceTimersByTimeAsync(50)
    expect(loaded).toEqual(['/h/[hostId]', '/settings', '/about'])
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

  it('keeps window.__orcaReduceTransparency=true and omits S1 NativeStackView interception', () => {
    const code = stripComments(
      readFileSync(resolve(projectRoot, 'web-adapter/scripts/build-harmony-web.mjs'), 'utf8')
    )
    expect(code).toContain('window.__orcaReduceTransparency=true')
    expect(code).not.toContain('harmony-native-stack-view')
    expect(code).not.toContain('views/NativeStackView')
  })
})
