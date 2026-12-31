import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  HARMONY_BOOT_THEME_SCRIPT,
  HARMONY_BOOT_THEME_STYLE,
  renderHarmonyIndexHtml
} from '../../scripts/build-harmony-web.mjs'

const projectRoot = resolve(import.meta.dirname, '../../..')

function runBootScript(options: {
  kvAppearance?: string | null
  localStorageAppearance?: string | null
  prefersLight?: boolean
}) {
  const match = /<script id="orca-boot-theme-init">([\s\S]*?)<\/script>/.exec(
    HARMONY_BOOT_THEME_SCRIPT
  )
  expect(match?.[1]).toBeTruthy()
  const code = match![1]

  let getInitialStateCalled = false
  const style: Record<string, string> = {}
  const dataset: Record<string, string> = {}
  const fakeDoc = {
    documentElement: { style, dataset }
  }
  const fakeWindow: Record<string, unknown> = {
    OrcaHarmonyBridge:
      options.kvAppearance !== undefined
        ? {
            kvGetSync: (key: string) => (key === 'orca:appearance' ? options.kvAppearance : null),
            getInitialStateJson: () => {
              getInitialStateCalled = true
              return '{}'
            }
          }
        : undefined,
    localStorage:
      options.localStorageAppearance !== undefined
        ? {
            getItem: (key: string) =>
              key === 'orca_kv::orca:appearance' ? options.localStorageAppearance : null
          }
        : undefined,
    matchMedia:
      options.prefersLight !== undefined
        ? (q: string) => ({
            matches: q.includes('light') ? Boolean(options.prefersLight) : !options.prefersLight
          })
        : undefined
  }

  const fn = new Function('window', 'document', 'localStorage', code)
  fn(fakeWindow, fakeDoc, fakeWindow.localStorage)
  return {
    style,
    dataset,
    getInitialStateCalled,
    reduceTransparency: fakeWindow.__orcaReduceTransparency
  }
}

describe('adaptive light/dark cold-start flash protection', () => {
  it('renders color-scheme meta, adaptive boot CSS, and inline head init script in index.html', () => {
    const html = renderHarmonyIndexHtml({
      entryFileName: 'entry.js',
      scrollbarStyle: '::-webkit-scrollbar{width:0}'
    })

    expect(html).toContain('<meta name="color-scheme" content="light dark" />')
    expect(html).toContain(HARMONY_BOOT_THEME_STYLE)
    expect(html).toContain(HARMONY_BOOT_THEME_SCRIPT)
    expect(html).toContain('background-color:#ffffff')
    expect(html).toContain('@media (prefers-color-scheme: dark)')
    expect(html).toContain('background-color:#0a0a0a')
    expect(html).toContain('html[data-theme="dark"]')
    expect(html).toContain('html[data-theme="light"]')
    expect(html).toContain('window.__orcaReduceTransparency=true')
    expect(html).not.toContain('[style*="blur(')
    // Boot theme style & script must appear before the module script in <head>
    const headEnd = html.indexOf('</head>')
    const modulePos = html.indexOf('<script type="module"')
    expect(html.indexOf('id="orca-boot-theme"')).toBeLessThan(headEnd)
    expect(html.indexOf('id="orca-boot-theme-init"')).toBeLessThan(headEnd)
    expect(headEnd).toBeLessThan(modulePos)
  })

  it('inline boot script honors saved appearance and system scheme without calling destructive getInitialStateJson()', () => {
    const savedDarkInLightSystem = runBootScript({ kvAppearance: 'dark', prefersLight: true })
    expect(savedDarkInLightSystem.dataset.theme).toBe('dark')
    expect(savedDarkInLightSystem.style.backgroundColor).toBe('#0a0a0a')
    expect(savedDarkInLightSystem.getInitialStateCalled).toBe(false)
    expect(savedDarkInLightSystem.reduceTransparency).toBe(true)

    const savedLightInDarkSystem = runBootScript({ kvAppearance: 'light', prefersLight: false })
    expect(savedLightInDarkSystem.dataset.theme).toBe('light')
    expect(savedLightInDarkSystem.style.backgroundColor).toBe('#ffffff')
    expect(savedLightInDarkSystem.getInitialStateCalled).toBe(false)
    expect(savedLightInDarkSystem.reduceTransparency).toBe(true)

    const systemDark = runBootScript({ kvAppearance: 'system', prefersLight: false })
    expect(systemDark.dataset.theme).toBe('dark')
    expect(systemDark.style.backgroundColor).toBe('#0a0a0a')
    expect(systemDark.getInitialStateCalled).toBe(false)

    const systemLight = runBootScript({ kvAppearance: 'system', prefersLight: true })
    expect(systemLight.dataset.theme).toBe('light')
    expect(systemLight.style.backgroundColor).toBe('#ffffff')
    expect(systemLight.getInitialStateCalled).toBe(false)

    const defaultFallbackLight = runBootScript({ kvAppearance: null })
    expect(defaultFallbackLight.dataset.theme).toBe('light')
    expect(defaultFallbackLight.style.backgroundColor).toBe('#ffffff')
  })

  it('matches start_window_background to light (#FFFFFF) in base and dark (#0A0A0A) in dark resources', () => {
    const baseColor = JSON.parse(
      readFileSync(
        resolve(projectRoot, 'harmony-app/entry/src/main/resources/base/element/color.json'),
        'utf8'
      )
    ) as { color: Array<{ name: string; value: string }> }
    const darkColor = JSON.parse(
      readFileSync(
        resolve(projectRoot, 'harmony-app/entry/src/main/resources/dark/element/color.json'),
        'utf8'
      )
    ) as { color: Array<{ name: string; value: string }> }

    expect(baseColor.color.find((c) => c.name === 'start_window_background')?.value).toBe('#FFFFFF')
    expect(darkColor.color.find((c) => c.name === 'start_window_background')?.value).toBe('#0A0A0A')
  })

  it('uses native bindSheet with nestedScroll + layoutWeight(1) in LegalDocumentSheet to avoid bottom scroll clipping', () => {
    const sheet = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/components/LegalDocumentSheet.ets'),
      'utf8'
    )
    expect(sheet).toContain('.layoutWeight(1)')
    expect(sheet).not.toContain(".height('86%')")
    expect(sheet).toContain('padding({ bottom: Math.max(this.safeBottomVp, 8) })')
    expect(sheet).toContain('bottom: 32')
    expect(sheet).toContain('EdgeEffect.Spring')
    expect(sheet).toContain('NestedScrollMode.PARENT_FIRST')

    const indexPage = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/pages/Index.ets'),
      'utf8'
    )
    expect(indexPage).toContain('bindSheet($$this.pastePromptVisible')
    expect(indexPage).toContain('bindSheet($$this.legalDocVisible')
    expect(indexPage).toContain('SheetType.CENTER')

    const dialog = readFileSync(
      resolve(projectRoot, 'harmony-app/entry/src/main/ets/components/PrivacyConsentDialog.ets'),
      'utf8'
    )
    expect(dialog).toContain('.layoutWeight(this.activeDoc.length > 0 ? 1 : 0)')
    expect(dialog).toContain(".height(this.activeDoc.length > 0 ? '88%' : undefined)")
    expect(dialog).toContain('EdgeEffect.Spring')
  })
})
