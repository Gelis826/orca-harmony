import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  entryStaticClosure,
  isScriptOutput,
  ROUTE_ENTRY_NAMESPACE
} from '../../scripts/build-harmony-web.mjs'
import {
  BackClaimScopeContext,
  RouteBackActiveContext,
  RouteShownContext,
  ScreenCoveredContext
} from '../shims/harmony-route-shown'
import { warmUpWebShell } from '../shims/harmony-native-module-stubs'

const buildScriptPath = resolve(import.meta.dirname, '../../scripts/build-harmony-web.mjs')

describe('Upstream v0.0.86 compatibility & CI standalone build isolation', () => {
  it('does not import upstream mobile-web-app-chunk-grouping or mobile-web-app-route-manifest (avoids root esbuild ERR_MODULE_NOT_FOUND in CI)', () => {
    const src = readFileSync(buildScriptPath, 'utf8')
    expect(src).not.toMatch(/['"][^'"]*mobile-web-app-(?:chunk-grouping|route-manifest)\.mjs['"]/)
    expect(ROUTE_ENTRY_NAMESPACE).toBe('orca-route-entry')
    expect(isScriptOutput('dist/entry.js')).toBe(true)
    expect(isScriptOutput('dist/logo.png')).toBe(false)
    const closure = entryStaticClosure(
      {
        outputs: {
          'dist/entry.js': {
            imports: [
              { kind: 'import-statement', path: 'dist/chunk-a.js' },
              { kind: 'dynamic-import', path: 'dist/lazy-route.js' }
            ]
          },
          'dist/chunk-a.js': { imports: [] },
          'dist/lazy-route.js': { imports: [] }
        }
      },
      'dist/entry.js'
    )
    expect([...closure]).toEqual(['dist/entry.js', 'dist/chunk-a.js'])
  })

  it('exports ScreenCoveredContext alongside RouteShownContext and RouteBackActiveContext', () => {
    expect(RouteShownContext).toBeDefined()
    expect(ScreenCoveredContext).toBeDefined()
    expect(BackClaimScopeContext).toBeDefined()
    expect(RouteBackActiveContext).toBeDefined()
  })

  it('exports no-op warmUpWebShell stub for upstream src/home/warm-up-web-shell.ts', () => {
    expect(typeof warmUpWebShell).toBe('function')
    expect(() => warmUpWebShell()).not.toThrow()
  })
})
