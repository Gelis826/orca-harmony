import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { __resetHarmonyBridgeForTests } from '../bridge/harmony-bridge-client'
import * as Clipboard from '../shims/expo-clipboard'
import {
  GLASS_EDGE_LIT,
  GLASS_ON,
  glassFillEdge,
  glassSurface,
  type GlassKind
} from '../shims/harmony-glass-surface'

describe('harmony-glass-surface shim (zero-blur edge highlight & shadow)', () => {
  it('keeps GLASS_ON false and GLASS_EDGE_LIT true', () => {
    expect(GLASS_ON).toBe(false)
    expect(GLASS_EDGE_LIT).toBe(true)
  })

  it('returns static 0.5px inner rim highlights for glassFillEdge without backdropFilter', () => {
    const dark = glassFillEdge('dark') as Record<string, unknown>
    const light = glassFillEdge('light') as Record<string, unknown>
    expect(String(dark.boxShadow)).toContain('inset 0 0.5px 0.5px')
    expect(String(light.boxShadow)).toContain('inset 0 0.5px 0.5px')
    expect(dark.backdropFilter).toBeUndefined()
    expect(light.backdropFilter).toBeUndefined()
  })

  it('adds static rim + shadow and clears hairline border on opaque non-sheet kinds without backdropFilter', () => {
    const kinds: GlassKind[] = ['bar', 'control', 'menu', 'composer', 'track', 'docked']
    for (const scheme of ['dark', 'light'] as const) {
      for (const kind of kinds) {
        const solid = {
          backgroundColor: scheme === 'dark' ? '#1E1E20' : '#FFFFFF',
          borderWidth: 1,
          borderColor: '#333333'
        }
        const result = glassSurface(kind, scheme, solid) as Record<string, unknown>
        expect(result.backgroundColor).toBe(solid.backgroundColor)
        expect(result.backdropFilter).toBeUndefined()
        expect(result.WebkitBackdropFilter).toBeUndefined()
        expect(result.borderWidth).toBe(0)
        expect(result.borderColor).toBe('transparent')
        expect(typeof result.boxShadow).toBe('string')
        expect(String(result.boxShadow)).toContain('inset 0 0.5px 0.5px')
      }
    }
  })

  it('returns solid untouched for sheet, empty object, or transparent background callers', () => {
    const sheetSolid = { backgroundColor: '#1C1C1E', borderWidth: 1 }
    expect(glassSurface('sheet', 'dark', sheetSolid)).toBe(sheetSolid)
    expect(glassSurface('sheet', 'light', {})).toEqual({})

    const empty = {}
    expect(glassSurface('composer', 'dark', empty)).toBe(empty)
    expect(glassSurface('bar', 'light', empty)).toBe(empty)

    const transparent = { backgroundColor: 'transparent', borderWidth: 1 }
    expect(glassSurface('control', 'dark', transparent)).toBe(transparent)
  })
})

describe('expo-clipboard copy confirmation haptic', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    __resetHarmonyBridgeForTests()
  })

  afterEach(() => {
    __resetHarmonyBridgeForTests()
    delete (globalThis as unknown as { window?: unknown }).window
    vi.useRealTimers()
  })

  it('triggers lightImpact haptic asynchronously only when HarmonyOS copy succeeds', async () => {
    const hapticsTrigger = vi.fn()
    let writeOk = true
    const g = globalThis as unknown as { window?: Record<string, unknown> }
    g.window = {
      OrcaHarmonyBridge: {
        isHarmonyOS: () => true,
        getBridgeVersion: () => '1.0.0',
        hapticsTrigger,
        invokeAsync: (callId: string) => {
          queueMicrotask(() => {
            const cb = g.window?.__orcaHarmonyCallback as
              | ((id: string, ok: boolean, payload: unknown) => void)
              | undefined
            cb?.(callId, true, { ok: writeOk })
          })
        }
      }
    }

    expect(await Clipboard.setStringAsync('hello')).toBe(true)
    expect(hapticsTrigger).not.toHaveBeenCalled()
    await vi.runAllTimersAsync()
    expect(hapticsTrigger).toHaveBeenCalledWith('lightImpact')

    hapticsTrigger.mockClear()
    writeOk = false
    expect(await Clipboard.setStringAsync('nope')).toBe(false)
    await vi.runAllTimersAsync()
    expect(hapticsTrigger).not.toHaveBeenCalled()
  })
})
