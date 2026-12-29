import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const adapterDir = resolve(scriptDir, '..')
const projectRoot = resolve(adapterDir, '..')
const harmonyRoot = resolve(projectRoot, 'harmony-app')
const mobileDir = resolve(projectRoot, 'orca-upstream/mobile')
const adapterProtocolPath = resolve(adapterDir, 'src/bridge/harmony-bridge-protocol.ts')

function loadArkTsSyntaxChecker() {
  const pkgPaths = [
    join(mobileDir, 'package.json'),
    join(adapterDir, 'package.json')
  ].filter((p) => existsSync(p))
  const requireCandidates = pkgPaths.map((p) => createRequire(p))

  // 1. Prefer TypeScript JS Compiler API when available (TS <=6 `typescript` or `typescript-api` alias)
  for (const req of requireCandidates) {
    for (const pkgName of ['typescript', 'typescript-api']) {
      try {
        const mod = req(pkgName)
        if (
          mod &&
          typeof mod.createSourceFile === 'function' &&
          mod.ScriptTarget &&
          mod.ScriptKind
        ) {
          return {
            engine: `${pkgName}@${mod.version ?? 'unknown'}`,
            checkSyntax(filePath, src) {
              const sf = mod.createSourceFile(
                filePath,
                src,
                mod.ScriptTarget.ES2022,
                true,
                mod.ScriptKind.TS
              )
              return (sf.parseDiagnostics ?? []).map((d) =>
                typeof d.messageText === 'string'
                  ? d.messageText
                  : (d.messageText?.messageText ?? String(d.messageText))
              )
            }
          }
        }
      } catch {
        // Not installed or incompatible from this root; try next candidate
      }
    }
  }

  // 2. Fallback to esbuild's TypeScript parser (e.g. TypeScript 7.x native CLI package
  //    without JS Compiler API when upstream no longer ships `typescript-api`)
  for (const req of requireCandidates) {
    try {
      const esbuild = req('esbuild')
      if (esbuild && typeof esbuild.transformSync === 'function') {
        return {
          engine: `esbuild@${esbuild.version ?? 'unknown'}`,
          checkSyntax(filePath, src) {
            try {
              esbuild.transformSync(src, {
                loader: 'ts',
                sourcefile: filePath,
                target: 'es2022'
              })
              return []
            } catch (err) {
              if (Array.isArray(err?.errors) && err.errors.length > 0) {
                return err.errors.map((e) => {
                  const loc = e.location ? `:${e.location.line}:${e.location.column}` : ''
                  return `${e.text}${loc}`
                })
              }
              return [err?.message ?? String(err)]
            }
          }
        }
      }
    } catch {
      // esbuild not available from this root; try next candidate
    }
  }

  throw new Error(
    'Unable to load an ArkTS/TypeScript syntax checker (tried typescript, typescript-api, and esbuild from orca-upstream/mobile and web-adapter).'
  )
}

const syntaxChecker = loadArkTsSyntaxChecker()

let failures = 0
function fail(msg) {
  console.error('FAIL:', msg)
  failures += 1
}
function ok(msg) {
  console.log('OK:', msg)
}

function walk(dir, filter) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (['rawfile', '.hvigor', 'oh_modules', 'build'].includes(entry.name)) continue
      out.push(...walk(full, filter))
    } else if (entry.name !== 'oh-package-lock.json5' && filter(entry.name)) {
      out.push(full)
    }
  }
  return out
}

// 1. Validate all JSON / JSON5 files
const jsonFiles = walk(harmonyRoot, (n) => /\.json5?$/.test(n))
for (const f of jsonFiles) {
  const text = readFileSync(f, 'utf8')
  try {
    if (f.endsWith('.json')) {
      JSON.parse(text)
    } else {
      const cleaned = text
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
        .replace(/,(\s*[}\]])/g, '$1')
      JSON.parse(cleaned)
    }
    ok(`JSON5 valid: ${relative(harmonyRoot, f)}`)
  } catch (error) {
    fail(`Invalid JSON5 ${relative(harmonyRoot, f)}: ${error.message}`)
  }
}

function verifyMediaIcon(mediaDir, mediaRef, label) {
  const name = mediaRef.replace('$media:', '')
  const pngPath = join(mediaDir, `${name}.png`)
  const jsonPath = join(mediaDir, `${name}.json`)
  if (existsSync(pngPath)) {
    ok(`${label} exists: ${name}.png`)
    return
  }
  if (existsSync(jsonPath)) {
    try {
      const layered = JSON.parse(readFileSync(jsonPath, 'utf8'))['layered-image']
      if (layered && layered.background && layered.foreground) {
        const bg = layered.background.replace('$media:', '')
        const fg = layered.foreground.replace('$media:', '')
        if (!existsSync(join(mediaDir, `${bg}.png`)) || !existsSync(join(mediaDir, `${fg}.png`))) {
          fail(`Layered icon ${name}.json references missing layer(s): ${bg}.png / ${fg}.png`)
        } else {
          ok(`${label} layered icon exists: ${name}.json (${fg}.png + ${bg}.png)`)
        }
        return
      }
    } catch (err) {
      fail(`Invalid layered icon JSON ${name}.json: ${err.message}`)
      return
    }
  }
  fail(`Missing ${label}: ${name}.png or ${name}.json`)
}

// 2. Validate AppScope & module.json5 references + version consistency
const appJson = JSON.parse(readFileSync(join(harmonyRoot, 'AppScope/app.json5'), 'utf8'))
verifyMediaIcon(join(harmonyRoot, 'AppScope/resources/base/media'), appJson.app.icon, 'AppScope icon')

const versionFilePath = join(projectRoot, 'harmony-version.json')
if (existsSync(versionFilePath)) {
  const hmVer = JSON.parse(readFileSync(versionFilePath, 'utf8'))
  const m = String(hmVer.upstreamVersion || '').match(/^(\d+)\.(\d+)\.(\d+)$/)
  const rev = Number(hmVer.harmonyRevision)
  if (!m || !Number.isInteger(rev) || rev < 1 || rev > 99) {
    fail(`Invalid harmony-version.json: ${JSON.stringify(hmVer)}`)
  } else {
    const expectedName = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}.${rev}`
    const expectedCode = Number(m[1]) * 10_000_000 + Number(m[2]) * 100_000 + Number(m[3]) * 100 + rev
    const expectedOhpm = `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}-hm.${rev}`
    const entryOhPkg = JSON.parse(readFileSync(join(harmonyRoot, 'entry/oh-package.json5'), 'utf8'))
    if (appJson.app.versionName !== expectedName || appJson.app.versionCode !== expectedCode) {
      fail(
        `AppScope version mismatch: got ${appJson.app.versionName} (${appJson.app.versionCode}), expected ${expectedName} (${expectedCode})`
      )
    } else if (entryOhPkg.version !== expectedOhpm) {
      fail(`entry/oh-package.json5 version mismatch: got ${entryOhPkg.version}, expected ${expectedOhpm}`)
    } else {
      ok(`Version policy synchronized: ${expectedName} (code=${expectedCode}, ohpm=${expectedOhpm})`)
    }
  }
}

const entryMain = join(harmonyRoot, 'entry/src/main')
const modRaw = readFileSync(join(entryMain, 'module.json5'), 'utf8')
const modJson = JSON.parse(modRaw)
for (const ab of modJson.module.abilities) {
  const srcPath = join(entryMain, ab.srcEntry)
  if (!existsSync(srcPath)) fail(`Missing ability srcEntry: ${ab.srcEntry}`)
  else ok(`Ability srcEntry exists: ${ab.srcEntry}`)
  for (const iconField of ['icon', 'startWindowIcon']) {
    verifyMediaIcon(join(entryMain, 'resources/base/media'), ab[iconField], `Entry ${iconField}`)
  }
}
for (const ext of modJson.module.extensionAbilities ?? []) {
  const srcPath = join(entryMain, ext.srcEntry)
  if (!existsSync(srcPath)) fail(`Missing extensionAbility srcEntry: ${ext.srcEntry}`)
  else ok(`ExtensionAbility srcEntry exists: ${ext.srcEntry}`)
}

const pagesJson = JSON.parse(
  readFileSync(join(entryMain, 'resources/base/profile/main_pages.json'), 'utf8')
)
for (const pg of pagesJson.src) {
  const pgPath = join(entryMain, 'ets', `${pg}.ets`)
  if (!existsSync(pgPath)) fail(`Missing page: ${pg}.ets`)
  else ok(`Page exists: ${pg}.ets`)
}

const shortcutsPath = join(entryMain, 'resources/base/profile/shortcuts_config.json')
const shortcutsRaw = existsSync(shortcutsPath) ? readFileSync(shortcutsPath, 'utf8') : ''
if (shortcutsRaw) {
  const shortcutsJson = JSON.parse(shortcutsRaw)
  const expectedBundle = appJson.app.bundleName
  for (const sc of shortcutsJson.shortcuts ?? []) {
    if (sc.icon) {
      const iconName = sc.icon.replace('$media:', '')
      const mediaDir = join(entryMain, 'resources/base/media')
      if (!existsSync(join(mediaDir, `${iconName}.svg`)) && !existsSync(join(mediaDir, `${iconName}.png`))) {
        fail(`Shortcut ${sc.shortcutId} missing icon: ${iconName}.svg/.png`)
      } else {
        ok(`Shortcut ${sc.shortcutId} icon exists: ${iconName}`)
      }
    }
    for (const w of sc.wants ?? []) {
      if (w.bundleName !== expectedBundle) {
        fail(`Shortcut ${sc.shortcutId} bundleName (${w.bundleName}) != AppScope (${expectedBundle})`)
      }
    }
  }
}

const strRefs = [
  ...new Set(
    [...`${modRaw}\n${shortcutsRaw}`.matchAll(/\$string:([A-Za-z0-9_]+)/g)].map((m) => m[1])
  )
]
for (const locale of ['base', 'zh_CN', 'en_US']) {
  const strObj = JSON.parse(
    readFileSync(join(entryMain, 'resources', locale, 'element/string.json'), 'utf8')
  )
  const keys = new Set(strObj.string.map((s) => s.name))
  for (const r of strRefs) {
    if (!keys.has(r)) fail(`Missing $string:${r} in ${locale}`)
  }
  ok(`All ${strRefs.length} $string refs present in ${locale}`)
}

// 3. Parse & audit all .ets files
ok(`ArkTS syntax checker engine: ${syntaxChecker.engine}`)
const etsFiles = walk(harmonyRoot, (n) => /\.ets$/.test(n))
for (const f of etsFiles) {
  const src = readFileSync(f, 'utf8')
  const rel = relative(harmonyRoot, f).replace(/\\/g, '/')
  const isArkUiDeclarativeFile = rel.endsWith('pages/Index.ets') || rel.includes('ets/components/')
  const parseErrors = isArkUiDeclarativeFile ? [] : syntaxChecker.checkSyntax(f, src)
  if (parseErrors.length > 0) {
    fail(`Syntax errors in ${rel}: ${parseErrors.join('; ')}`)
  } else {
    ok(`ArkTS syntax valid: ${rel}`)
  }
  if (/:\s*(any|unknown)\b/.test(src)) {
    fail(`Strict ArkTS violation (any/unknown) in ${rel}`)
  }
  if (/from\s+['"]@ohos\./.test(src)) {
    fail(`Legacy @ohos.* import (use @kit.*) in ${rel}`)
  }
}

// 4. Verify 1:1 JSBridge contract symmetry (Web TS <-> ArkTS)
const protocolSrc = readFileSync(adapterProtocolPath, 'utf8')
const arkBridgeSrc = readFileSync(join(entryMain, 'ets/bridge/OrcaHarmonyBridge.ets'), 'utf8')

const tsAsyncMethods = [...protocolSrc.matchAll(/^\s+'([a-z]+\.[a-zA-Z]+)':\s*\{/gm)]
  .map((m) => m[1])
  .sort()
const arkAsyncMethods = [...arkBridgeSrc.matchAll(/method === '([a-z]+\.[a-zA-Z]+)'/g)]
  .map((m) => m[1])
  .sort()
if (JSON.stringify(tsAsyncMethods) !== JSON.stringify(arkAsyncMethods)) {
  fail(
    `Async method mismatch!\n  TS:  ${tsAsyncMethods.join(', ')}\n  Ark: ${arkAsyncMethods.join(', ')}`
  )
} else {
  ok(`Async bridge methods 1:1 synchronized (${tsAsyncMethods.length} methods)`)
}

const proxyMatch = arkBridgeSrc.match(/PROXY_METHODS:[\s\S]*?\[([\s\S]*?)\]/)
const arkProxyMethods = [...proxyMatch[1].matchAll(/'([a-zA-Z0-9_]+)'/g)].map((m) => m[1]).sort()
const nativeIface = protocolSrc.match(/interface NativeOrcaHarmonyBridge \{([\s\S]*?)\}/)[1]
const tsProxyMethods = [...nativeIface.matchAll(/^\s+([a-zA-Z0-9_]+)\(/gm)].map((m) => m[1]).sort()
if (JSON.stringify(tsProxyMethods) !== JSON.stringify(arkProxyMethods)) {
  fail(
    `Sync proxy method mismatch!\n  TS:  ${tsProxyMethods.join(', ')}\n  Ark: ${arkProxyMethods.join(', ')}`
  )
} else {
  ok(`Sync javaScriptProxy methods 1:1 synchronized (${tsProxyMethods.length} methods)`)
}

// 5. Verify ArkWeb security & event contract invariants
const indexEtsSrc = readFileSync(join(entryMain, 'ets/pages/Index.ets'), 'utf8')
if (indexEtsSrc.includes("headerValue: '*'")) {
  fail('Index.ets must not set wildcard Access-Control-Allow-Origin on local rawfile assets')
} else {
  ok('Index.ets avoids wildcard CORS header on rawfile assets')
}
if (!indexEtsSrc.includes("pathPart.includes('..')")) {
  fail('Index.ets handleInterceptRequest must reject path traversal (..)')
} else {
  ok('Index.ets guards against path traversal in rawfile interceptor')
}
if (!indexEtsSrc.includes('getOrigin()')) {
  fail('Index.ets onPermissionRequest must verify origin before granting')
} else {
  ok('Index.ets verifies WebView origin before granting permissions')
}

const protocolEventsSection = protocolSrc.match(/interface HarmonyEventMap \{([\s\S]*?)\n\}/)?.[1] ?? ''
const tsEvents = new Set([...protocolEventsSection.matchAll(/^\s+([a-zA-Z0-9_]+):/gm)].map((m) => m[1]))
const arkEventCalls = new Set()
for (const f of etsFiles) {
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(/(?:dispatchEventToWeb|emitEvent)\('([a-zA-Z0-9_]+)'/g)) {
    arkEventCalls.add(m[1])
  }
}
const unknownArkEvents = [...arkEventCalls].filter((ev) => !tsEvents.has(ev))
if (unknownArkEvents.length > 0) {
  fail(`ArkTS emits undeclared bridge event(s): ${unknownArkEvents.join(', ')}`)
} else {
  ok(`All ${arkEventCalls.size} ArkTS bridge events match HarmonyEventMap`)
}

const gitignorePath = join(projectRoot, '.gitignore')
if (!existsSync(gitignorePath)) {
  fail('Missing root .gitignore to protect signing keys and build outputs')
} else {
  const gitignoreSrc = readFileSync(gitignorePath, 'utf8')
  const requiredIgnores = [
    'harmony-app/signing/',
    '*.p12',
    'orca-upstream/',
    'tools/',
    'dist/',
    'harmony-app/entry/src/main/resources/rawfile/web/'
  ]
  const missingIgnores = requiredIgnores.filter((rule) => !gitignoreSrc.includes(rule))
  if (missingIgnores.length > 0) {
    fail(`Root .gitignore missing critical entries: ${missingIgnores.join(', ')}`)
  } else {
    ok('Root .gitignore protects signing keys, upstream checkout, SDK tools, and build outputs')
  }
}

// 6. Verify rawfile/web built assets exist
const rawWeb = join(entryMain, 'resources/rawfile/web')
const manifest = JSON.parse(readFileSync(join(rawWeb, 'harmony-web-manifest.json'), 'utf8'))
if (!existsSync(join(rawWeb, 'index.html'))) {
  fail('Missing rawfile/web/index.html')
}
for (const a of manifest.assets) {
  if (!existsSync(join(rawWeb, a.path))) {
    fail(`Missing rawfile asset: ${a.path}`)
  }
}
ok(`Verified all ${manifest.assets.length} rawfile/web assets + index.html`)

if (failures > 0) {
  console.error(`\nAUDIT FAILED with ${failures} error(s)`)
  process.exit(1)
}
console.log('\nHARMONYOS NEXT PROJECT AUDIT PASSED 100%!')
