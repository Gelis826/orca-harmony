import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const adapterDir = resolve(scriptDir, '..')
const projectRoot = resolve(adapterDir, '..')
const upstreamRoot = resolve(projectRoot, 'orca-upstream')
const mobileDir = resolve(upstreamRoot, 'mobile')
const mobileAppDir = resolve(mobileDir, 'app')
const mobileNodeModules = resolve(mobileDir, 'node_modules')
const localeCatalogDir = resolve(mobileDir, 'src/i18n/locales')
const entryPoint = resolve(adapterDir, 'src/entry/index.tsx')
const outDir = resolve(projectRoot, 'harmony-app/entry/src/main/resources/rawfile/web')

if (!existsSync(join(mobileNodeModules, 'esbuild'))) {
  console.error(
    '[build-harmony-web] Upstream mobile/node_modules missing. Run pnpm -C orca-upstream/mobile install first.'
  )
  process.exit(1)
}

const requireFromMobile = createRequire(join(mobileDir, 'package.json'))
const esbuild = requireFromMobile('esbuild')

const {
  MOBILE_WEB_APP_NATIVE_PARITY_STYLE,
  MOBILE_WEB_APP_ROOT_RESET,
  readMobileWebScrollbarStyle
} = await import(
  '../../orca-upstream/config/scripts/build/mobile-web-app/mobile-web-app-page-styles.mjs'
)
const { PAGE_GLOBALS_BANNER } = await import(
  '../../orca-upstream/config/scripts/build/mobile-web-app/page-globals-banner.mjs'
)
const { reactNativeSvgWebPlugin } = await import(
  '../../orca-upstream/config/scripts/build/mobile-web-app/react-native-svg-web-plugin.mjs'
)
// Retained locally for esbuild chunk grouping & anchoring so build-harmony-web.mjs never
// transitively imports `esbuild` from root `orca-upstream/node_modules` (which is not installed
// in standalone mobile/CI builds after upstream mobile-web-app-chunk-grouping.mjs began importing
// mobile-web-app-route-manifest.mjs).
export const ROUTE_ENTRY_NAMESPACE = 'orca-route-entry'

export const isScriptOutput = (path) => path.endsWith('.js')

export function entryStaticClosure(metafile, entryOutputPath) {
  const reached = new Set([entryOutputPath])
  for (const current of reached) {
    for (const imported of metafile.outputs[current]?.imports ?? []) {
      if (imported.kind !== 'import-statement' || reached.has(imported.path)) {
        continue
      }
      reached.add(imported.path)
    }
  }
  return reached
}

const MERGED_SHARED_CHUNK_MAX_BYTES = 18 * 1024
const MERGED_WIDELY_SHARED_UNUSED_MAX_BYTES = 4 * 1024

export function sharedModulesToMerge(metafile, entryOutputPath) {
  const { inputs, outputs } = metafile
  const boot = entryStaticClosure(metafile, entryOutputPath)
  const routeEntries = Object.entries(outputs).filter(([, output]) =>
    output.entryPoint?.startsWith(`${ROUTE_ENTRY_NAMESPACE}:`)
  )
  const routeReach = new Map()
  for (const [routePath] of routeEntries) {
    for (const path of entryStaticClosure(metafile, routePath)) {
      routeReach.set(path, (routeReach.get(path) ?? 0) + 1)
    }
  }
  const costsLittleMerged = (path, bytes) =>
    bytes <= MERGED_SHARED_CHUNK_MAX_BYTES ||
    (bytes * (routeEntries.length - routeReach.get(path))) / routeEntries.length <=
      MERGED_WIDELY_SHARED_UNUSED_MAX_BYTES
  const merged = new Set(
    Object.entries(outputs)
      .filter(
        ([path, output]) =>
          isScriptOutput(path) &&
          !output.entryPoint &&
          !boot.has(path) &&
          routeReach.has(path) &&
          costsLittleMerged(path, output.bytes) &&
          Object.keys(output.inputs).every((input) => inputs[input]?.format === 'esm')
      )
      .map(([path]) => path)
  )
  const importsUnmerged = (path) =>
    outputs[path].imports.some(
      ({ kind, path: imported }) =>
        kind === 'import-statement' && !boot.has(imported) && !merged.has(imported)
    )
  for (let dropped = true; dropped; ) {
    dropped = false
    for (const path of merged) {
      if (importsUnmerged(path)) {
        merged.delete(path)
        dropped = true
      }
    }
  }
  const realBase = existsSync(mobileDir) ? realpathSync(mobileDir) : mobileDir
  return [...merged]
    .flatMap((path) => Object.keys(outputs[path].inputs))
    .sort()
    .map((input) => {
      const direct = resolve(mobileDir, input)
      return existsSync(direct) ? direct : resolve(realBase, input)
    })
}

// Retained locally for esbuild chunk anchoring after upstream v0.0.83 migrated its helper
// to rolldown's `chunksToAbsorb`.
function lazyModulesToAnchor(metafile, entryOutputPath) {
  const { outputs } = metafile
  const boot = entryStaticClosure(metafile, entryOutputPath)
  const bootLoadsLazily = new Set(
    [...boot].flatMap((path) =>
      outputs[path].imports
        .filter(({ kind }) => kind === 'dynamic-import')
        .map(({ path: imported }) => imported)
    )
  )
  const sharesBootModules = ({ imports }) =>
    imports.some(
      ({ kind, path }) =>
        kind === 'import-statement' &&
        boot.has(path) &&
        Object.keys(outputs[path].inputs).length > 0
    )
  return new Map(
    Object.entries(outputs)
      .filter(
        ([path, output]) =>
          output.entryPoint &&
          !boot.has(path) &&
          !bootLoadsLazily.has(path) &&
          sharesBootModules(output)
      )
      .map(([, output]) => {
        const direct = resolve(mobileDir, output.entryPoint)
        const target = existsSync(direct) ? direct : resolve(mobileRealDir, output.entryPoint)
        return [realpathSync(target), output.exports]
      })
  )
}

// Inline locale-catalog scoping (mirrors upstream mobile-web-locale-catalog-scope.mjs without
// pulling root `typescript-api` from orca-upstream/node_modules).
const KEY_LITERAL_RE = /['"`]([A-Za-z][\w-]*(?:\.[\w-]+)+)['"`]/g
const DYNAMIC_KEY_HEAD_RE =
  /\b(?:t|translate\w*)\(\s*(?:`([A-Za-z][\w-]*\.[\w.-]*)\$\{|['"]([A-Za-z][\w-]*\.[\w.-]*)['"]\s*\+)/g
const PLURAL_FAMILY_RE = /^(.*)_(?:zero|one|two|few|many|other)$/
const SOURCE_INPUT_RE = /\.[cm]?[jt]sx?$/
const VIRTUAL_INPUT_RE = /^[\w-]{2,}:/

function addCatalogEvidenceFromText(text, literals, dynamicPrefixes) {
  for (const match of text.matchAll(KEY_LITERAL_RE)) {
    literals.add(match[1])
  }
  for (const match of text.matchAll(DYNAMIC_KEY_HEAD_RE)) {
    const head = match[1] ?? match[2]
    if (head) dynamicPrefixes.add(head)
  }
}

async function collectFilesRecursively(dir, out = []) {
  if (!existsSync(dir)) return out
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue
      await collectFilesRecursively(full, out)
    } else if (entry.isFile() && (SOURCE_INPUT_RE.test(entry.name) || entry.name.endsWith('.json'))) {
      out.push(full)
    }
  }
  return out
}

export async function collectCatalogKeyEvidence(metafile, absWorkingDir) {
  const literals = new Set()
  const dynamicPrefixes = new Set()
  const scannedPaths = new Set()
  const workingDirs = [absWorkingDir]
  try {
    const realWorkingDir = realpathSync(absWorkingDir)
    if (realWorkingDir !== absWorkingDir) {
      workingDirs.push(realWorkingDir)
    }
  } catch {
    // Ignore realpath failures on non-existent dirs
  }

  const scanFile = async (absPath) => {
    const norm = process.platform === 'win32' ? absPath.toLowerCase() : absPath
    if (scannedPaths.has(norm) || !existsSync(absPath)) return
    scannedPaths.add(norm)
    addCatalogEvidenceFromText(await readFile(absPath, 'utf8'), literals, dynamicPrefixes)
  }

  const sources = Object.keys(metafile.inputs).filter(
    (input) =>
      !input.includes('node_modules') &&
      !VIRTUAL_INPUT_RE.test(input) &&
      SOURCE_INPUT_RE.test(input)
  )
  for (const input of sources) {
    let found = null
    for (const baseDir of workingDirs) {
      const candidate = resolve(baseDir, input)
      if (existsSync(candidate)) {
        found = candidate
        break
      }
    }
    if (found) {
      await scanFile(found)
    }
  }

  // Always scan web-adapter shims, brand files, and explicit override targets so localized keys
  // used inside HarmonyOS overrides are never stripped even across junctioned worktrees.
  const extraFiles = [
    ...(await collectFilesRecursively(resolve(adapterDir, 'src/shims'))),
    ...(await collectFilesRecursively(resolve(adapterDir, 'src/brand'))),
    ...HARMONY_SOURCE_OVERRIDES.values(),
    ...HARMONY_ROUTE_OVERRIDES.values()
  ]
  for (const absPath of extraFiles) {
    await scanFile(absPath)
  }

  return { literals, dynamicPrefixes }
}

export function buildCatalogKeyFilter({ literals, dynamicPrefixes }) {
  const prefixes = [...dynamicPrefixes]
  const familyOf = (key) => PLURAL_FAMILY_RE.exec(key)?.[1]
  const liveFamilies = new Set([...literals].map(familyOf).filter(Boolean))
  const named = (key) => literals.has(key) || prefixes.some((prefix) => key.startsWith(prefix))
  return (key) => {
    const family = familyOf(key)
    return named(key) || (family !== undefined && (named(family) || liveFamilies.has(family)))
  }
}

export function scopeLocaleCatalog(catalog, keep, prefix = '') {
  const scoped = {}
  for (const [key, value] of Object.entries(catalog)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') {
      if (keep(path)) scoped[key] = value
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const child = scopeLocaleCatalog(value, keep, path)
      if (Object.keys(child).length > 0) scoped[key] = child
    }
  }
  return scoped
}

const HARMONY_I18N_OVERRIDES_PATH = resolve(adapterDir, 'src/brand/harmony-i18n-overrides.json')
const HARMONY_I18N_OVERRIDES = existsSync(HARMONY_I18N_OVERRIDES_PATH)
  ? JSON.parse(readFileSync(HARMONY_I18N_OVERRIDES_PATH, 'utf8'))
  : {}

function deepMergeCatalog(target, overlay) {
  if (!overlay || typeof overlay !== 'object') {
    return target
  }
  const out = { ...target }
  for (const [key, value] of Object.entries(overlay)) {
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      const existing = out[key]
      out[key] = deepMergeCatalog(
        typeof existing === 'object' && existing !== null && !Array.isArray(existing)
          ? existing
          : {},
        value
      )
    } else {
      out[key] = value
    }
  }
  return out
}

function localeCatalogScopePlugin(catalogDir, keep) {
  return {
    name: 'orca-locale-catalog-scope',
    setup(build) {
      const dirs = new Set([catalogDir, realpathSync(catalogDir)])
      build.onLoad({ filter: /[\\/]locales[\\/][^\\/]+\.json$/ }, async ({ path }) => {
        const fileName = basename(path)
        if (!dirs.has(dirname(path)) || fileName === 'en.json') {
          return undefined
        }
        const localeKey = fileName.replace(/\.json$/, '')
        const catalog = JSON.parse(await readFile(path, 'utf8'))
        const scoped = scopeLocaleCatalog(catalog, keep)
        const overlay = HARMONY_I18N_OVERRIDES[localeKey]
        const merged = overlay ? deepMergeCatalog(scoped, overlay) : scoped
        return { contents: JSON.stringify(merged), loader: 'json' }
      })
    }
  }
}

const ROUTE_FILE = /\.[tj]sx?$/
const NOT_A_ROUTE = /(\.(test|spec|d)\.|\+api\.|\+middleware\.|\+native-intent\.)/
const ROUTE_MODULE_SYNCHRONOUS_EXPORTS = ['unstable_settings', 'ErrorBoundary']
const STAR_REEXPORT = /^export \* from "(.*)";$/gm
const LAZY_ENTRY_NAMESPACE = 'orca-harmony-lazy-entry'
const ZOD_LOCALE_TABLE_INPUT = /\/zod\/v4\/locales\/(?!en\.js$|index\.js$)[^/]+$/

const HARMONY_BANNER =
  `${PAGE_GLOBALS_BANNER}\n` +
  `globalThis.ErrorUtils ??= (function(){let h=(e)=>{console.error(e);};return{getGlobalHandler:()=>h,setGlobalHandler:(fn)=>{if(typeof fn==='function')h=fn;},reportFatalError:(e)=>h(e,true),reportError:(e)=>h(e,false)};})();`

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Routes where the `.web.tsx` sibling should be selected because the `.tsx` sibling
// mounts the native nested OrcaMobileWebShellView (which throws in browser/ArkWeb).
// Note: `app/_layout.tsx` and `app/h/[hostId]/edit.tsx` deliberately keep their native `.tsx`!
function shouldUseWebRouteSibling(relRoutePath) {
  const norm = relRoutePath.replace(/\\/g, '/')
  if (norm === '_layout.tsx' || norm === 'h/[hostId]/edit.tsx') {
    return false
  }
  return norm.startsWith('h/')
}

function routePathnameFromKey(key) {
  const segments = key.replace(/^\.\//, '').replace(ROUTE_FILE, '').split('/')
  const last = segments.at(-1)
  if (last === undefined || last.startsWith('_')) {
    return null
  }
  if (last === 'index') {
    segments.pop()
  }
  return `/${segments.join('/')}`
}

function layoutPrefixFromKey(key) {
  const rel = key.replace(/^\.\//, '').replace(/\/?_layout\.[tj]sx?$/, '')
  return rel.length > 0 ? `/${rel}` : '/'
}

async function routeHasSynchronousExports(modulePath) {
  const result = await esbuild.build({
    entryPoints: [modulePath],
    bundle: false,
    write: false,
    format: 'esm',
    metafile: true,
    loader: { '.js': 'jsx' },
    outdir: 'route-exports',
    logLevel: 'silent'
  })
  const [output] = Object.values(result.metafile.outputs)
  const named = (output?.exports ?? []).filter((name) =>
    ROUTE_MODULE_SYNCHRONOUS_EXPORTS.includes(name)
  )
  const starExports = [...result.outputFiles[0].text.matchAll(STAR_REEXPORT)].map((m) => m[1])
  return named.length > 0 || starExports.length > 0
}

async function collectAllRoutes() {
  const routes = []
  async function walk(dir) {
    const entries = await readdir(dir, { withFileTypes: true })
    const fileSet = new Set(entries.filter((e) => e.isFile()).map((e) => e.name))
    for (const entry of entries) {
      const fullPath = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(fullPath)
      } else if (
        entry.isFile() &&
        ROUTE_FILE.test(entry.name) &&
        !NOT_A_ROUTE.test(entry.name) &&
        !entry.name.includes('.web.') &&
        !entry.name.includes('.ios.') &&
        !entry.name.includes('.android.')
      ) {
        const rel = relative(mobileAppDir, fullPath).replace(/\\/g, '/')
        const stem = entry.name.slice(0, entry.name.length - extname(entry.name).length)
        const webCandidate = ['.web.tsx', '.web.ts']
          .map((ext) => `${stem}${ext}`)
          .find((candidate) => fileSet.has(candidate))
        const selected =
          HARMONY_ROUTE_OVERRIDES.get(`./${rel}`) ??
          (webCandidate && shouldUseWebRouteSibling(rel)
            ? join(dir, webCandidate)
            : fullPath)
        routes.push({
          key: `./${rel}`,
          module: selected,
          isStatic: false
        })
      }
    }
  }
  await walk(mobileAppDir)
  routes.sort((a, b) => (a.key < b.key ? -1 : 1))

  // Inspect route exports: routes exposing synchronous expo-router hooks (`ErrorBoundary`,
  // `unstable_settings`) stay statically imported; all other routes are code-split via import().
  const syncFlags = await Promise.all(
    routes.map((route) => routeHasSynchronousExports(route.module))
  )
  routes.forEach((route, index) => {
    route.isStatic = route.key === './_layout.tsx' || syncFlags[index]
  })
  return routes
}

function renderRouteManifest(routes) {
  const staticImports = []
  const entries = []

  routes.forEach((route, index) => {
    if (route.isStatic) {
      staticImports.push(`import * as route_${index} from ${JSON.stringify(route.module)};`)
      entries.push(`  ${JSON.stringify(route.key)}: route_${index}`)
      return
    }
    const isLayout = route.key.endsWith('/_layout.tsx') || route.key === './_layout.tsx'
    const scope = isLayout ? 'layout' : routePathnameFromKey(route.key)
    const layoutPrefix = isLayout ? layoutPrefixFromKey(route.key) : undefined
    const args = isLayout
      ? `() => import(${JSON.stringify(route.module)}), "layout", ${JSON.stringify(layoutPrefix)}`
      : `() => import(${JSON.stringify(route.module)}), ${JSON.stringify(scope)}`
    entries.push(`  ${JSON.stringify(route.key)}: bootRoute(${args})`)
  })

  return `import { bootRoute } from "./src/entry/boot-route-preload";
${staticImports.join('\n')}
const modules = {
${entries.join(',\n')}
};
const keys = Object.keys(modules);
function routeContext(id) {
  if (!Object.prototype.hasOwnProperty.call(modules, id)) {
    throw new Error('[orca-harmony-web] no route module for ' + id);
  }
  return modules[id];
}
routeContext.keys = () => keys.slice();
routeContext.resolve = (id) => {
  if (!Object.prototype.hasOwnProperty.call(modules, id)) {
    throw new Error('[orca-harmony-web] cannot resolve route ' + id);
  }
  return id;
};
routeContext.id = 'orca-harmony-web-routes';
export default routeContext;
`
}

// Route-A shell-bridge `.web.*` files that MUST resolve to the real native `.ts(x)` file
// in standalone HarmonyOS mode so real WebSocket/E2EE/host-store/pairing/settings work directly.
export const FORCE_NATIVE_OVER_WEB = new Set([
  'src/account/computers/phone-computers',
  'src/account/computers/renew-computer',
  'src/account/service-phone-account',
  'src/components/list/RefreshControl',
  'src/diagnostics/crash/crash-test-parts',
  'src/home/use-home-sent-workspaces',
  'src/home/MobileHomeAppUpdateCard',
  'src/home/bots/home-shared-agents',
  'src/host-credentials/host-credential-cleanup',
  'src/host-credentials/host-device-token-store',
  'src/i18n/ui-language-preference',
  'src/layout/side-rail',
  'src/navigation/open-on-app-stack',
  'src/navigation/route-modal',
  'src/navigation/use-app-return',
  'src/navigation/use-app-screen-focus',
  'src/navigation/use-hold-screen',
  'src/notifications/mobile-notifications',
  'src/onboarding/home-onboarding',
  'src/pairing/open-pairing-with-code',
  'src/query/native-query-persistence',
  'src/settings/app-update-facts',
  'src/settings/native-notification-settings-operations',
  'src/settings/notification-delivery-store',
  'src/settings/notification-display-test-run',
  'src/settings/phone-speech',
  'src/settings/settings-app-facts',
  'src/transport/connection/use-followed-computers',
  'src/transport/connection/client-context',
  'src/host-catalog/host-store',
  'src/host-catalog/host-removal-lifecycle',
  'src/host-catalog/host-connection-history',
  'src/host-catalog/host-direct-endpoint-persistence',
  'src/host-credentials/host-device-key-store',
  'src/host-descriptors/host-app-version-store',
  'src/host-descriptors/host-descriptor-persistence',
  'src/worktree/execution-hosts/direct-pairing-installations-read',
  'src/query/orca-query-provider',
  'src/bots/shared-agents/use-shared-agent-views',
  'src/bots/hosts/kept-server-bot-store',
  'src/browser/screencast/browser-screencast-request',
  'src/browser/screencast/use-browser-binary-screencast-grant',
  'src/files/preview/documents/use-html-preview-link-grant',
  'src/layout/reserved-regions',
  'src/layout/use-fold-split',
  'src/layout/use-shell-side-rail',
  'src/navigation/home-tab-request',
  'src/navigation/host-stack',
  'src/navigation/open-beside',
  'src/navigation/restore/launch-place-session',
  'src/navigation/route-handoff',
  'src/navigation/use-workspace-peer-route-support',
  'src/notifications/foreground-delivery/desktop-notification-channel',
  'src/notifications/push-registration/app-icon-badge',
  'src/notifications/push-registration/push-token',
  'src/platform/accessibility/accessibility-announcer',
  'src/platform/audio-capture/dictation-capture',
  'src/platform/clipboard/clipboard',
  'src/platform/external-links/external-link',
  'src/platform/haptics/haptics',
  'src/platform/media-picking/media-picker',
  'src/platform/shell-storage/shell-storage',
  'src/platform/speech/on-device-speech',
  'src/terminal/session/accessory-keys/shell-terminal-key-rail',
  'src/terminal/session/accessory-keys/terminal-in-installed-app',
  'src/terminal/session/streaming/terminal-snapshot-byte-budget',
  'src/app-update/use-wall-app-update'
])

// Route-level files replaced directly inside the generated route manifest.
export const HARMONY_ROUTE_OVERRIDES = new Map([
  [
    './mobile-onboarding.tsx',
    resolve(adapterDir, 'src/shims/harmony-mobile-onboarding-route.tsx')
  ]
])

// Specific upstream source modules replaced by our HarmonyOS bridge shims
export const HARMONY_SOURCE_OVERRIDES = new Map([
  [
    'src/settings/about-screen',
    resolve(adapterDir, 'src/shims/harmony-about-screen.tsx')
  ],
  [
    'src/settings/mobile-settings-menu-items',
    resolve(adapterDir, 'src/shims/harmony-settings-menu-items.ts')
  ],
  [
    'src/onboarding/NotificationOnboardingPreview',
    resolve(adapterDir, 'src/shims/harmony-notification-onboarding-preview.tsx')
  ],
  [
    'src/components/host-connection/ProtocolBlockScreen',
    resolve(adapterDir, 'src/shims/harmony-protocol-block-screen.tsx')
  ],
  [
    'src/navigation/use-open-host-stack-route',
    resolve(adapterDir, 'src/shims/harmony-open-host-stack-route.ts')
  ],
  [
    'src/navigation/use-back-claim',
    resolve(adapterDir, 'src/shims/harmony-back-claim.ts')
  ],
  [
    'src/navigation/route-shown',
    resolve(adapterDir, 'src/shims/harmony-route-shown.ts')
  ],
  [
    'src/platform/image-actions/image-actions',
    resolve(adapterDir, 'src/shims/harmony-image-actions.ts')
  ],
  [
    'src/platform/file-sharing/file-sharer',
    resolve(adapterDir, 'src/shims/harmony-file-sharer.ts')
  ],
  [
    'src/platform/document-viewing/document-opener',
    resolve(adapterDir, 'src/shims/harmony-document-opener.ts')
  ],
  [
    'src/mobile-web-shell/routing/page-owns-host-area',
    resolve(adapterDir, 'src/shims/harmony-page-owns-host-area.ts')
  ],
  [
    'src/transport/encryption/mobile-relay-client-platform',
    resolve(adapterDir, 'src/shims/harmony-mobile-relay-client-platform.ts')
  ],
  [
    'src/transport/encryption/websocket-payload-bytes',
    resolve(adapterDir, 'src/shims/harmony-websocket-payload-bytes.ts')
  ],
  [
    'src/mobile-web-shell/generations/generation-store-file-system',
    resolve(adapterDir, 'src/shims/harmony-generation-store-file-system.ts')
  ],
  [
    'src/layout/side-safe-area',
    resolve(adapterDir, 'src/shims/harmony-side-safe-area.tsx')
  ],
  [
    'src/platform/keyboard/keyboard-occlusion',
    resolve(adapterDir, 'src/shims/harmony-keyboard-occlusion.ts')
  ],
  [
    'src/platform/keyboard/keyboard-close-blur',
    resolve(adapterDir, 'src/shims/harmony-keyboard-close-blur.ts')
  ],
  [
    'src/platform/host-os',
    resolve(adapterDir, 'src/shims/harmony-host-os.ts')
  ],
  [
    'src/platform/text-input/live-input-composing-range',
    resolve(adapterDir, 'src/shims/harmony-live-input-composing-range.ts')
  ],
  [
    'src/platform/text-selection/inline-text-selection',
    resolve(adapterDir, 'src/shims/harmony-inline-text-selection.ts')
  ],
  [
    'src/session/native-chat/visual/use-mobile-native-chat-visual-frame-grant',
    resolve(adapterDir, 'src/shims/harmony-visual-frame-grant.ts')
  ],
  [
    'src/home/tabs/MobileHomeTabBar',
    resolve(adapterDir, 'src/shims/harmony-mobile-home-tab-bar.tsx')
  ],
  [
    'src/theme/mobile-appearance',
    resolve(adapterDir, 'src/shims/harmony-mobile-appearance.ts')
  ],
  [
    'src/components/glass/glass-surface',
    resolve(adapterDir, 'src/shims/harmony-glass-surface.ts')
  ],
  [
    'src/components/nav-bar/BottomSearchBar',
    resolve(adapterDir, 'src/shims/harmony-bottom-search-bar.tsx')
  ],
  [
    'src/components/nav-bar/NavBar',
    resolve(adapterDir, 'src/shims/harmony-nav-bar.tsx')
  ],
  [
    'src/home/tabs/MobileHomeTabHeader',
    resolve(adapterDir, 'src/shims/harmony-mobile-home-tab-header.tsx')
  ],
  [
    'src/diagnostics/mobile-feedback-post',
    resolve(adapterDir, 'src/shims/harmony-mobile-feedback-post.ts')
  ],
  [
    'src/bots/shared-agents/phone-shared-agent-cloud',
    resolve(adapterDir, 'src/shims/harmony-phone-shared-agent-cloud.ts')
  ],
  [
    'modules/orca-gzip-utf8-codec/src/index',
    resolve(adapterDir, 'src/shims/orca-gzip-utf8-codec.ts')
  ],
  [
    'modules/orca-mobile-web-shell/src/index',
    resolve(adapterDir, 'src/shims/harmony-native-module-stubs.ts')
  ]
])

// Shared upstream modules outside `orca-upstream/mobile/` replaced by HarmonyOS shims.
export const HARMONY_UPSTREAM_SHARED_OVERRIDES = new Map([
  [
    'src/shared/remote-runtime/relay/client/relay-director-resolve',
    resolve(adapterDir, 'src/shims/harmony-relay-director-resolve.ts')
  ],
  [
    'src/shared/native-chat/media/remote-chat-image-url',
    resolve(adapterDir, 'src/shims/harmony-remote-chat-image-url.ts')
  ]
])

// Whitelisted non-UI transport, pairing, relay credential, device-key, and network-revival
// modules that receive HarmonyOS-aware `Platform.OS === 'harmony'` (instead of RNW's `'web'`).
// UI/DOM modules keep `react-native-web`'s `Platform.OS === 'web'` untouched.
export const HARMONY_TRANSPORT_PLATFORM_MODULES = new Set([
  'src/transport/connection/host-logical-client',
  'src/pairing/pre-profile-pairing-coordinator',
  'src/pairing/mobile-relay-pairing-journal-store',
  'src/pairing/mobile-relay-pairing-recovery',
  'src/host-credentials/mobile-relay-credential-bundle',
  'src/transport/relay/mobile-relay-direct-upgrade-journal',
  'src/diagnostics/connection/connection-revival-triggers',
  'src/diagnostics/native-diagnostics-operations',
  'src/diagnostics/use-troubleshoot-diagnostics',
  'src/host-credentials/host-device-key-store',
  'src/pairing/mobile-device-key-registration',
  'src/pairing/mobile-host-device-key-migration',
  'src/host-credentials/reported-device-label-store',
  'src/host-credentials/host-device-token-store',
  'src/query/native-query-persistence'
])

const HARMONY_TRANSPORT_RN_SHIM = resolve(adapterDir, 'src/shims/harmony-transport-react-native.ts')
const HARMONY_TRANSPORT_PLATFORM_SHIM = resolve(
  adapterDir,
  'src/shims/harmony-transport-platform.ts'
)

// Upstream single-copy redirects compatible with full standalone Expo Router (keeps root Stack).
const SINGLE_COPY_REDIRECTS = [
  {
    from: 'react-native-web/dist/cjs/exports/StyleSheet/compiler/createReactDOMStyle.js',
    to: 'react-native-web/dist/exports/StyleSheet/compiler/createReactDOMStyle.js'
  },
  {
    from: 'react-native-web/dist/cjs/exports/StyleSheet/preprocess.js',
    to: 'react-native-web/dist/exports/StyleSheet/preprocess.js'
  },
  {
    from: 'entities',
    to: 'entities/lib/decode.js',
    importer: /[\\/]markdown-it[\\/]/
  },
  {
    from: '../layouts/StackClient',
    to: 'expo-router/build/layouts/stack-router.js',
    importer: /[\\/]expo-router[\\/]build[\\/]views[\\/]Navigator\.js$/
  },
  {
    from: '../react-navigation/bottom-tabs',
    to: 'expo-router/build/react-navigation/bottom-tabs/utils/BottomTabBarHeightContext.js',
    importer: /[\\/]expo-router[\\/]build[\\/]views[\\/]Toast\.js$/
  },
  {
    from: '@react-native/normalize-colors',
    to: '@react-native/normalize-colors',
    via: 'expo-router'
  }
]

function resolveNativeFileNoWeb(absStem) {
  for (const ext of ['.tsx', '.ts', '.jsx', '.js']) {
    const candidate = `${absStem}${ext}`
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return null
}

function resolveAnyUpstreamFile(absStem) {
  for (const ext of ['.tsx', '.ts', '.web.tsx', '.web.ts', '.jsx', '.js']) {
    const candidate = `${absStem}${ext}`
    if (existsSync(candidate)) {
      return candidate
    }
  }
  return null
}

/** Fail fast if an upstream upgrade renamed/removed any module we force or override. */
function assertUpstreamMappingIntegrity() {
  const missing = []
  for (const stem of FORCE_NATIVE_OVER_WEB) {
    if (!resolveNativeFileNoWeb(resolve(mobileDir, stem))) {
      missing.push(`FORCE_NATIVE_OVER_WEB missing native file: orca-upstream/mobile/${stem}.ts(x)`)
    }
  }
  for (const [routeKey, shimPath] of HARMONY_ROUTE_OVERRIDES.entries()) {
    const upstreamTarget = resolve(mobileAppDir, routeKey.replace(/^\.\//, ''))
    if (!existsSync(upstreamTarget)) {
      missing.push(`HARMONY_ROUTE_OVERRIDES missing upstream route: orca-upstream/mobile/app/${routeKey}`)
    }
    if (!existsSync(shimPath)) {
      missing.push(`HARMONY_ROUTE_OVERRIDES missing local shim: ${shimPath}`)
    }
  }
  for (const [stem, shimPath] of HARMONY_SOURCE_OVERRIDES.entries()) {
    if (!resolveAnyUpstreamFile(resolve(mobileDir, stem))) {
      missing.push(`HARMONY_SOURCE_OVERRIDES missing upstream target: orca-upstream/mobile/${stem}`)
    }
    if (!existsSync(shimPath)) {
      missing.push(`HARMONY_SOURCE_OVERRIDES missing local shim: ${shimPath}`)
    }
  }
  for (const [stem, shimPath] of HARMONY_UPSTREAM_SHARED_OVERRIDES.entries()) {
    if (!resolveAnyUpstreamFile(resolve(upstreamRoot, stem))) {
      missing.push(`HARMONY_UPSTREAM_SHARED_OVERRIDES missing upstream target: orca-upstream/${stem}`)
    }
    if (!existsSync(shimPath)) {
      missing.push(`HARMONY_UPSTREAM_SHARED_OVERRIDES missing local shim: ${shimPath}`)
    }
  }
  if (!existsSync(HARMONY_TRANSPORT_RN_SHIM)) {
    missing.push(`Missing local shim: ${HARMONY_TRANSPORT_RN_SHIM}`)
  }
  if (!existsSync(HARMONY_TRANSPORT_PLATFORM_SHIM)) {
    missing.push(`Missing local shim: ${HARMONY_TRANSPORT_PLATFORM_SHIM}`)
  }
  for (const stem of HARMONY_TRANSPORT_PLATFORM_MODULES) {
    const nativeFile = resolveNativeFileNoWeb(resolve(mobileDir, stem))
    if (!nativeFile) {
      missing.push(
        `HARMONY_TRANSPORT_PLATFORM_MODULES missing native file: orca-upstream/mobile/${stem}.ts(x)`
      )
      continue
    }
    const source = readFileSync(nativeFile, 'utf8')
    if (!/from\s+['"]react-native['"]/.test(source) || !source.includes('Platform.OS')) {
      missing.push(
        `HARMONY_TRANSPORT_PLATFORM_MODULES drift: orca-upstream/mobile/${stem} no longer imports Platform.OS from 'react-native'`
      )
    }
  }
  if (missing.length > 0) {
    throw new Error(`[build-harmony-web] Upstream drift detected:\n  - ${missing.join('\n  - ')}`)
  }
}

const upstreamRealRoot = existsSync(upstreamRoot) ? realpathSync(upstreamRoot) : upstreamRoot
const mobileRealDir = existsSync(mobileDir) ? realpathSync(mobileDir) : mobileDir

function relativeToRoot(root, realRoot, absPath) {
  const rel = relative(root, absPath).replace(/\\/g, '/')
  if (!rel.startsWith('..')) {
    return rel
  }
  if (realRoot !== root) {
    const realRel = relative(realRoot, absPath).replace(/\\/g, '/')
    if (!realRel.startsWith('..')) {
      return realRel
    }
  }
  return null
}

function normalizeUpstreamRelativeStem(absPath) {
  const rel = relativeToRoot(upstreamRoot, upstreamRealRoot, absPath)
  if (!rel) {
    return null
  }
  return rel.replace(/(\.web)?\.(tsx?|jsx?)$/, '')
}

function normalizeMobileRelativeStem(absPath) {
  const rel = relativeToRoot(mobileDir, mobileRealDir, absPath)
  if (!rel) {
    return null
  }
  return rel.replace(/\.(tsx?|jsx?)$/, '').replace(/\.web$/, '')
}

async function viaDependency(build, via, dependency) {
  const marker = 'orca-harmony-single-copy'
  const { path, errors } = await build.resolve(via, {
    kind: 'import-statement',
    resolveDir: mobileDir,
    pluginData: { [marker]: true }
  })
  if (errors.length > 0) {
    throw new Error(`[build-harmony-web] ${via} failed to resolve`)
  }
  const packageMarker = `${sep}node_modules${sep}${via.split('/').join(sep)}${sep}`
  const at = path.lastIndexOf(packageMarker)
  if (at === -1) {
    throw new Error(`[build-harmony-web] ${via} resolved outside node_modules (${path})`)
  }
  const ownLink = join(path.slice(0, at), 'node_modules', dependency)
  const own = realpathSync(ownLink)
  return { resolveDir: dirname(path), own }
}

async function entryImportAnchors() {
  const scan = await esbuild.build({
    entryPoints: [entryPoint],
    write: false,
    metafile: true,
    outdir: 'scan',
    logLevel: 'silent'
  })
  const [{ imports }] = Object.values(scan.metafile.outputs)
  return imports
    .filter(
      ({ kind, path }) =>
        kind === 'import-statement' && !/route-manifest(\.ts)?$/.test(path)
    )
    .map(({ path }) => `import ${JSON.stringify(path)}\n`)
    .join('')
}

function harmonyResolvePlugin(routes, sharedModules = [], anchoredLazyModules = new Map()) {
  const manifestSource = renderRouteManifest(routes)
  const routeManifestFilter = /web-adapter[\\/]src[\\/]entry[\\/]route-manifest(\.ts)?$/
  const lazyRoutes = routes.filter((route) => !route.isStatic)
  const singleCopyFilter = new RegExp(
    `^(?:${SINGLE_COPY_REDIRECTS.map(({ from }) => escapeRegExp(from)).join('|')})$`
  )
  let anchorsPromise = null
  const anchoredImports = async () => {
    anchorsPromise ??= entryImportAnchors()
    const shared = sharedModules.map((mod) => `import ${JSON.stringify(mod)}\n`).join('')
    return `${await anchorsPromise}${shared}`
  }

  return {
    name: 'orca-harmony-resolve',
    setup(build) {
      // 1. Inject dynamic/hybrid route manifest
      build.onLoad({ filter: routeManifestFilter }, () => ({
        contents: manifestSource,
        loader: 'ts',
        resolveDir: adapterDir
      }))

      // 2. Anchor lazy route entries to boot/shared modules so esbuild avoids micro-chunk fragmentation
      if (lazyRoutes.length > 0) {
        const routeImportRe = new RegExp(
          `^(?:${lazyRoutes.map(({ module }) => escapeRegExp(module)).join('|')})$`
        )
        build.onResolve({ filter: routeImportRe }, (args) =>
          args.kind === 'dynamic-import'
            ? { path: args.path, namespace: ROUTE_ENTRY_NAMESPACE }
            : undefined
        )
        build.onLoad({ filter: /.*/, namespace: ROUTE_ENTRY_NAMESPACE }, async (args) => ({
          contents: `${await anchoredImports()}export { default } from ${JSON.stringify(args.path)}\n`,
          loader: 'js',
          resolveDir: dirname(entryPoint)
        }))
      }

      if (anchoredLazyModules.size > 0) {
        build.onResolve({ filter: /.*/ }, async (args) => {
          if (args.kind !== 'dynamic-import' || args.pluginData === LAZY_ENTRY_NAMESPACE) {
            return undefined
          }
          const { path, errors } = await build.resolve(args.path, {
            kind: args.kind,
            importer: args.importer,
            resolveDir: args.resolveDir,
            pluginData: LAZY_ENTRY_NAMESPACE
          })
          return errors.length === 0 && anchoredLazyModules.has(path)
            ? { path, namespace: LAZY_ENTRY_NAMESPACE }
            : undefined
        })
        build.onLoad({ filter: /.*/, namespace: LAZY_ENTRY_NAMESPACE }, async (args) => ({
          contents: `${await anchoredImports()}export { ${anchoredLazyModules.get(args.path).join(', ')} } from ${JSON.stringify(args.path)}\n`,
          loader: 'js',
          resolveDir: dirname(entryPoint)
        }))
      }

      // 3. Intercept relative & `#shared/*` imports inside orca-upstream to route around Route-A
      //    nested-shell `.web.*` files and apply HarmonyOS shared/mobile source overrides.
      build.onResolve({ filter: /^#shared\// }, (args) => {
        if (!args.importer) {
          return undefined
        }
        const normImporter = args.importer.replace(/\\/g, '/')
        if (!normImporter.includes('/orca-upstream/')) {
          return undefined
        }
        const sharedStem = `src/shared/${args.path.slice('#shared/'.length)}`.replace(
          /(\.web)?\.(tsx?|jsx?)$/,
          ''
        )
        const sharedOverride = HARMONY_UPSTREAM_SHARED_OVERRIDES.get(sharedStem)
        if (sharedOverride) {
          return { path: sharedOverride }
        }
        return undefined
      })
      build.onResolve({ filter: /^\./ }, (args) => {
        if (!args.importer || !args.resolveDir) {
          return undefined
        }
        const normImporter = args.importer.replace(/\\/g, '/')
        if (!normImporter.includes('/orca-upstream/')) {
          return undefined
        }
        const candidateAbs = resolve(args.resolveDir, args.path)
        const upstreamStem = normalizeUpstreamRelativeStem(candidateAbs)
        if (upstreamStem) {
          const sharedOverride = HARMONY_UPSTREAM_SHARED_OVERRIDES.get(upstreamStem)
          if (sharedOverride) {
            return { path: sharedOverride }
          }
        }
        if (!normImporter.includes('/orca-upstream/mobile/')) {
          return undefined
        }
        const rawRel = relativeToRoot(mobileDir, mobileRealDir, candidateAbs)
        if (
          rawRel === 'src/transport/connection/client-context.web' ||
          rawRel === 'src/transport/connection/client-context.web.tsx'
        ) {
          return { path: resolve(adapterDir, 'src/shims/harmony-page-bridge-noop.ts') }
        }
        const stem = normalizeMobileRelativeStem(candidateAbs)
        if (!stem) {
          return undefined
        }

        const overridePath = HARMONY_SOURCE_OVERRIDES.get(stem)
        if (overridePath) {
          return { path: overridePath }
        }

        if (FORCE_NATIVE_OVER_WEB.has(stem)) {
          const nativeFile = resolveNativeFileNoWeb(resolve(mobileDir, stem))
          if (nativeFile) {
            return { path: nativeFile }
          }
        }
        return undefined
      })

      // 3b. Scope HarmonyOS-aware `Platform.OS` ONLY to whitelisted non-UI transport/pairing/credential modules.
      build.onResolve({ filter: /^react-native(?:-web)?$/ }, (args) => {
        if (!args.importer) {
          return undefined
        }
        const importerStem = normalizeMobileRelativeStem(args.importer)
        if (importerStem && HARMONY_TRANSPORT_PLATFORM_MODULES.has(importerStem)) {
          return { path: HARMONY_TRANSPORT_RN_SHIM }
        }
        return undefined
      })

      // 4. Single-copy package build redirects (matches upstream one-package-build-plugin)
      build.onResolve({ filter: singleCopyFilter }, async (args) => {
        const marker = 'orca-harmony-single-copy'
        if (args.pluginData?.[marker]) {
          return undefined
        }
        const redirect = SINGLE_COPY_REDIRECTS.find(
          ({ from, importer }) => from === args.path && (!importer || importer.test(args.importer))
        )
        if (!redirect) {
          return undefined
        }
        const via = redirect.via ? await viaDependency(build, redirect.via, redirect.to) : null
        const { path, namespace, sideEffects, errors } = await build.resolve(redirect.to, {
          kind: args.kind,
          importer: args.importer,
          resolveDir: via ? via.resolveDir : args.resolveDir,
          pluginData: { [marker]: true }
        })
        if (errors.length > 0) {
          throw new Error(`[build-harmony-web] Single-copy target failed to resolve: ${redirect.to}`)
        }
        if (via && !realpathSync(path).startsWith(`${via.own}${sep}`)) {
          throw new Error(
            `[build-harmony-web] ${redirect.to} resolved to ${path}, expected ${via.own}`
          )
        }
        return { path, namespace, sideEffects }
      })

      // 5. Fix lucide-react-native@1.14.0 missing LucideProvider export
      build.onLoad({ filter: /lucide-react-native[\\/].*[\\/]context\.mjs$/ }, async (args) => ({
        contents: `${await readFile(args.path, 'utf8')}\nexport const LucideProvider = ({ children }) => children;\n`,
        loader: 'js'
      }))

      // 6. Suppress expo-router dev sitemap & pass through HarmonySafeAreaWrapper insets
      build.onResolve({ filter: /^\.\/views\/Sitemap$/ }, (args) => {
        if (/[\\/]expo-router[\\/]build[\\/]/.test(args.importer)) {
          return { path: resolve(mobileDir, 'web-entry/expo-router-sitemap.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/SafeAreaProvider$/ }, (args) => {
        if (/[\\/]expo-router[\\/]build[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-expo-safe-area-provider.tsx') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\.?\/views\/NativeStackView$/ }, (args) => {
        if (
          /[\\/]expo-router[\\/]build[\\/]react-navigation[\\/]native-stack[\\/]/.test(
            args.importer
          )
        ) {
          return { path: resolve(adapterDir, 'src/shims/harmony-native-stack-view.tsx') }
        }
        return undefined
      })

      // 7. Reanimated / Gesture Handler web clean entries + HarmonyOS AppState bridge
      build.onResolve({ filter: /^react-native-reanimated$/ }, () => ({
        path: resolve(adapterDir, 'src/shims/reanimated-harmony.mjs')
      }))
      build.onResolve({ filter: /^react-native-gesture-handler$/ }, () => ({
        path: resolve(adapterDir, 'src/shims/gesture-handler-harmony.mjs')
      }))
      build.onResolve({ filter: /^\.\/exports\/AppState$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-app-state.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/BackHandler$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-back-handler.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/Linking$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-linking.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/Alert$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-alert.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/Modal$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-modal.tsx') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/ModalFocusTrap$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]exports[\\/]Modal[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-modal-focus-trap.tsx') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/KeyboardAvoidingView$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-keyboard-avoiding-view.tsx') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/AccessibilityInfo$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-accessibility-info.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/Keyboard$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-keyboard.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /^\.\/exports\/Share$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-share.ts') }
        }
        return undefined
      })
      build.onResolve({ filter: /(?:^\.|\.\.)\/exports\/RefreshControl$/ }, (args) => {
        if (/[\\/]react-native-web[\\/]dist[\\/]/.test(args.importer)) {
          return { path: resolve(adapterDir, 'src/shims/harmony-refresh-control.tsx') }
        }
        return undefined
      })

      // 8. Device-pixel hairlineWidth matching native crisp 1px borders (fail-fast if RNW changes)
      const RNW_HAIRLINE = 'StyleSheet.hairlineWidth = 1;'
      const DEVICE_HAIRLINE =
        'StyleSheet.hairlineWidth = (function (ratio) {' +
        ' return Math.ceil((64 * (Math.round(0.4 * ratio) || 1)) / ratio) / 64; })' +
        "(typeof window !== 'undefined' && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1);"
      build.onLoad(
        { filter: /react-native-web[\\/]dist[\\/](cjs[\\/])?exports[\\/]StyleSheet[\\/]index\.js$/ },
        async (args) => {
          const source = await readFile(args.path, 'utf8')
          if (!source.includes(RNW_HAIRLINE)) {
            throw new Error(
              `[build-harmony-web] hairline patch mismatch: ${args.path} no longer assigns hairlineWidth`
            )
          }
          return {
            contents: source.replace(RNW_HAIRLINE, DEVICE_HAIRLINE),
            loader: 'js'
          }
        }
      )

      // 9. ESM subpaths for @noble/hashes, lightweight react-native-svg, drop unused lowlight barrel
      build.onResolve({ filter: /^@noble\/hashes\/sha256$/ }, () => ({
        path: resolve(mobileNodeModules, '@noble/hashes/esm/sha256.js')
      }))
      build.onResolve({ filter: /^@noble\/hashes\/utils$/ }, () => ({
        path: resolve(mobileNodeModules, '@noble/hashes/esm/utils.js')
      }))
      build.onResolve({ filter: /^react-native-svg$/ }, () => ({
        path: resolve(mobileNodeModules, 'react-native-svg/lib/module/elements.web.js')
      }))
      build.onResolve({ filter: /^\.\/lib\/all\.js$/ }, (args) => {
        if (/[\\/]lowlight[\\/]/.test(args.importer)) {
          return {
            path: resolve(mobileDir, 'src/files/session-documents/lowlight-unused-all-stub.js')
          }
        }
        return undefined
      })
      // 10. Trim unused Zod v4 locale barrel (keeps only `en`, dropping 61 unused locale tables)
      build.onLoad({ filter: /[\\/]zod[\\/]v4[\\/]locales[\\/]index\.js$/ }, () => ({
        contents: 'export { default as en } from "./en.js";\n',
        loader: 'js'
      }))
    }
  }
}

async function tryLoadOptionalReactCompilerPlugin() {
  if (process.env.ORCA_REACT_COMPILER === '0') {
    return null
  }
  const hasRootPkg = existsSync(join(upstreamRoot, 'node_modules/oxc-transform-react'))
  const hasMobilePkg = existsSync(join(mobileNodeModules, 'oxc-transform-react'))
  const hasAdapterPkg = existsSync(join(adapterDir, 'node_modules/oxc-transform-react'))
  if (!hasRootPkg && !hasMobilePkg && !hasAdapterPkg) {
    console.warn(
      '[build-harmony-web] WARN: React Compiler disabled (oxc-transform-react not installed in orca-upstream, mobile, or web-adapter). ' +
        'Upstream mobile/app.json sets experiments.reactCompiler=true; installing oxc-transform-react restores automatic memoization.'
    )
    return null
  }
  if (hasAdapterPkg && !hasRootPkg && !hasMobilePkg) {
    const adapterRequire = createRequire(join(adapterDir, 'package.json'))
    const { transform } = adapterRequire('oxc-transform-react')
    const REACT_COMPILER_OPTIONS = { target: '19' }
    const norm = (file) => (process.platform === 'win32' ? file.toLowerCase() : file)
    const rootSet = new Set(
      [mobileDir, mobileRealDir].flatMap((base) =>
        ['app', 'src', 'web-entry'].map((dir) => norm(join(base, dir)) + sep)
      )
    )
    const roots = [...rootSet]
    let compiledFiles = 0
    let memoizedFiles = 0
    let totalTransformMs = 0
    return {
      name: 'mobile-react-compiler-adapter',
      setup(build) {
        const sourcemap = Boolean(build.initialOptions.sourcemap)
        build.onStart(() => {
          compiledFiles = 0
          memoizedFiles = 0
          totalTransformMs = 0
        })
        build.onLoad({ filter: /\.tsx?$/ }, async (args) => {
          const normalized = norm(args.path)
          if (
            !roots.some((root) => normalized.startsWith(root)) ||
            normalized.includes(`${sep}node_modules${sep}`) ||
            normalized.includes('.generated.')
          ) {
            return undefined
          }
          const t0 = performance.now()
          const source = await readFile(args.path, 'utf8')
          const lang = args.path.endsWith('.tsx') ? 'tsx' : 'ts'
          const result = await transform(args.path, source, {
            lang,
            sourceType: 'module',
            jsx: 'preserve',
            sourcemap,
            reactCompiler: REACT_COMPILER_OPTIONS
          })
          totalTransformMs += performance.now() - t0
          compiledFiles += 1
          if (result.code.includes('react/compiler-runtime')) {
            memoizedFiles += 1
          }
          if (result.fatal || result.errors.some((error) => error.severity === 'Error')) {
            return { errors: result.errors.map((error) => ({ text: error.message })) }
          }
          const map = result.map
            ? `\n//# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(result.map)).toString('base64')}`
            : ''
          return { contents: `${result.code}${map}`, loader: lang === 'tsx' ? 'jsx' : 'js' }
        })
        build.onEnd(() => {
          if (compiledFiles > 0) {
            console.log(
              `[build-harmony-web] React Compiler transformed ${compiledFiles} files (${memoizedFiles} memoized via react/compiler-runtime) in ${(totalTransformMs / 1000).toFixed(2)}s`
            )
          }
        })
      }
    }
  }
  const mod = await import(
    '../../orca-upstream/config/scripts/build/mobile-web-app/mobile-web-react-compiler-plugin.mjs'
  )
  return mod.mobileReactCompilerPlugin
}

function createBuildOptions(
  routes,
  { sharedModules = [], anchoredLazyModules = new Map(), catalogKeep = null, reactCompilerPlugin = null } = {}
) {
  return {
    absWorkingDir: mobileDir,
    entryPoints: [entryPoint],
    bundle: true,
    minify: true,
    format: 'esm',
    splitting: true,
    outdir: 'dist',
    write: false,
    entryNames: 'entry',
    chunkNames: 'chunk-[hash]',
    assetNames: 'asset-[hash]',
    publicPath: '/assets',
    target: ['es2022'],
    mainFields: ['browser', 'module', 'main'],
    charset: 'utf8',
    legalComments: 'none',
    logOverride: { 'ignored-bare-import': 'silent' },
    metafile: true,
    jsx: 'automatic',
    nodePaths: [mobileNodeModules],
    resolveExtensions: [
      '.web.tsx',
      '.web.ts',
      '.web.jsx',
      '.web.js',
      '.tsx',
      '.ts',
      '.jsx',
      '.js',
      '.json'
    ],
    alias: {
      'react-native': 'react-native-web',
      'react-native-reanimated/src/createAnimatedComponent/AnimatedComponent':
        requireFromMobile.resolve(
          'react-native-reanimated/lib/module/createAnimatedComponent/AnimatedComponent.js'
        ),
      '@react-native-async-storage/async-storage': resolve(adapterDir, 'src/shims/async-storage.ts'),
      'expo-camera': resolve(adapterDir, 'src/shims/expo-camera.tsx'),
      'expo-clipboard': resolve(adapterDir, 'src/shims/expo-clipboard.ts'),
      'expo-constants': resolve(adapterDir, 'src/shims/expo-constants.ts'),
      'expo-crypto': resolve(adapterDir, 'src/shims/expo-crypto.ts'),
      'expo-document-picker': resolve(adapterDir, 'src/shims/expo-document-picker.ts'),
      'expo-file-system': resolve(adapterDir, 'src/shims/expo-file-system.ts'),
      'expo-haptics': resolve(adapterDir, 'src/shims/expo-haptics.ts'),
      'expo-image-picker': resolve(adapterDir, 'src/shims/expo-image-picker.ts'),
      'expo-keep-awake': resolve(adapterDir, 'src/shims/expo-keep-awake.ts'),
      'expo-linking': resolve(adapterDir, 'src/shims/expo-linking.ts'),
      'expo-localization': resolve(adapterDir, 'src/shims/expo-localization.ts'),
      'expo-network': resolve(adapterDir, 'src/shims/expo-network.ts'),
      'expo-notifications': resolve(adapterDir, 'src/shims/expo-notifications.ts'),
      'expo-secure-store': resolve(adapterDir, 'src/shims/expo-secure-store.ts'),
      'expo-splash-screen': resolve(adapterDir, 'src/shims/expo-splash-screen.ts'),
      'expo-status-bar': resolve(adapterDir, 'src/shims/expo-status-bar.tsx'),
      'expo-task-manager': resolve(adapterDir, 'src/shims/expo-task-manager.ts'),
      'expo-web-browser': resolve(adapterDir, 'src/shims/expo-web-browser.ts'),
      '@orca/expo-two-way-audio': resolve(adapterDir, 'src/shims/expo-two-way-audio.ts'),
      'react-native-webview': resolve(adapterDir, 'src/shims/react-native-webview.tsx'),
      '@orca-upstream-bottom-search-bar': resolve(
        mobileDir,
        'src/components/nav-bar/BottomSearchBar.tsx'
      ),
      '@orca-upstream-nav-bar': resolve(
        mobileDir,
        'src/components/nav-bar/NavBar.tsx'
      ),
      '@orca-upstream-mobile-home-tab-header': resolve(
        mobileDir,
        'src/home/tabs/MobileHomeTabHeader.tsx'
      ),
      '@orca-upstream-mobile-home-tab-bar': resolve(
        mobileDir,
        'src/home/tabs/MobileHomeTabBar.tsx'
      ),
      '@orca-upstream-settings-screen-frame': resolve(
        mobileDir,
        'src/settings/settings-screen-frame.tsx'
      ),
      '@orca-upstream-mobile-settings-menu': resolve(
        mobileDir,
        'src/settings/mobile-settings-menu.tsx'
      ),
      '@orca-upstream-mobile-onboarding-page': resolve(
        mobileDir,
        'src/onboarding/MobileOnboardingPage.tsx'
      ),
      '@orca-upstream-mobile-onboarding-plan': resolve(
        mobileDir,
        'src/onboarding/mobile-onboarding-plan.ts'
      ),
      '@orca-upstream-host-stack-navigation': resolve(
        mobileDir,
        'src/navigation/host-stack-navigation.ts'
      ),
      '@orca-upstream-session-pane-intent': resolve(
        mobileDir,
        'src/session/session-pane-intent.ts'
      ),
      '@orca-upstream-page-device-store': resolve(
        mobileDir,
        'src/mobile-web-shell/bridge/page-storage/page-device-store.ts'
      ),
      '@orca-upstream-device-store': resolve(
        mobileDir,
        'src/device-store/device-store.ts'
      ),
      '@orca-upstream-host-client-hooks': resolve(
        mobileDir,
        'src/transport/connection/host-client-hooks.ts'
      ),
      '@orca-upstream-workspace-execution-host': resolve(
        mobileDir,
        'src/navigation/workspace-execution-host.ts'
      ),
      '@orca-upstream-workspace-peer-route': resolve(
        mobileDir,
        'src/navigation/workspace-peer-route.ts'
      ),
      '@orca-upstream-route-param-reader': resolve(
        mobileDir,
        'src/navigation/route-param-reader.ts'
      ),
      '@orca-upstream-execution-host-scoped-rpc': resolve(
        mobileDir,
        'src/worktree/execution-hosts/execution-host-scoped-rpc-client.ts'
      ),
      '@orca-upstream-mobile-file-media-download': resolve(
        mobileDir,
        'src/files/media/mobile-file-media-download.ts'
      ),
      '@orca-upstream-mobile-chat-attachment-read': resolve(
        mobileDir,
        'src/files/attachments/mobile-chat-attachment-read.ts'
      ),
      '@orca-upstream-attachment-paged-read': resolve(
        upstreamRoot,
        'src/shared/agent-session/agent-session-attachment-paged-read.ts'
      ),
      '@orca-upstream-connector-share-contract': resolve(
        upstreamRoot,
        'src/shared/connector-share-contract.ts'
      ),
      '@orca-upstream-host-update-notice': resolve(
        mobileDir,
        'src/host-update-notice/HostUpdateNotice.tsx'
      ),
      '@orca-upstream-host-route-exit': resolve(
        mobileDir,
        'src/host-route-exit.ts'
      ),
      '@orca-upstream-route-handoff': resolve(
        mobileDir,
        'src/navigation/route-handoff.ts'
      ),
      '@orca-upstream-push-registration': resolve(
        mobileDir,
        'src/notifications/push-registration.ts'
      ),
      '@orca-upstream-notification-permissions': resolve(
        mobileDir,
        'src/notifications/delivery-policy/notification-permissions.ts'
      ),
      '@orca-upstream-session-view-preferences': resolve(
        mobileDir,
        'src/storage/session-view-preferences.ts'
      ),
      '@rnw-modal-original': resolve(
        mobileNodeModules,
        'react-native-web/dist/exports/Modal/index.js'
      ),
      zod: resolve(mobileNodeModules, 'zod'),
      '@tiptap/core': resolve(mobileNodeModules, '@tiptap/core'),
      '@tiptap/pm': resolve(mobileNodeModules, '@tiptap/pm'),
      react: resolve(mobileNodeModules, 'react'),
      'react-dom': resolve(mobileNodeModules, 'react-dom')
    },
    plugins: [
      ...(catalogKeep ? [localeCatalogScopePlugin(localeCatalogDir, catalogKeep)] : []),
      harmonyResolvePlugin(routes, sharedModules, anchoredLazyModules),
      reactNativeSvgWebPlugin,
      ...(reactCompilerPlugin ? [reactCompilerPlugin] : [])
    ],
    loader: {
      '.js': 'jsx',
      '.png': 'file',
      '.jpg': 'file',
      '.jpeg': 'file',
      '.gif': 'file',
      '.webp': 'file',
      '.svg': 'file',
      '.woff2': 'file',
      '.ttf': 'file',
      '.otf': 'file'
    },
    banner: { js: HARMONY_BANNER },
    define: {
      global: 'globalThis',
      __DEV__: 'false',
      'process.env.NODE_ENV': '"production"',
      'process.env.EXPO_OS': '"web"',
      'process.env.EXPO_ROUTER_IMPORT_MODE': '"sync"',
      'process.env.ORCA_IOS_MINIMUM': '"16.4"',
      'process.env.EXPO_PUBLIC_ORCA_HOME_PAGE': '"0"'
    }
  }
}

function assertNoZodLocaleTables(metafile) {
  const leaked = Object.values(metafile.outputs).flatMap(({ inputs }) =>
    Object.entries(inputs)
      .filter(
        ([input, { bytesInOutput }]) => bytesInOutput > 0 && ZOD_LOCALE_TABLE_INPUT.test(input)
      )
      .map(([input]) => input)
  )
  if (leaked.length > 0) {
    throw new Error(
      `[build-harmony-web] ${leaked.length} zod locale tables leaked into bundle (${leaked[0]}, ...)`
    )
  }
}

function assertTransportPlatformInjection(metafile) {
  const normInputs = new Map(
    Object.entries(metafile.inputs).map(([input, info]) => [input.replace(/\\/g, '/'), info])
  )
  const expectedShimSuffix = 'web-adapter/src/shims/harmony-transport-react-native.ts'
  const expectedResolveSuffix = 'web-adapter/src/shims/harmony-relay-director-resolve.ts'
  const expectedWsPlatformSuffix = 'web-adapter/src/shims/harmony-mobile-relay-client-platform.ts'

  const allInputKeys = [...normInputs.keys()]
  if (!allInputKeys.some((k) => k.endsWith(expectedResolveSuffix))) {
    throw new Error('[build-harmony-web] Missing harmony-relay-director-resolve.ts in bundle')
  }
  if (!allInputKeys.some((k) => k.endsWith(expectedWsPlatformSuffix))) {
    throw new Error('[build-harmony-web] Missing harmony-mobile-relay-client-platform.ts in bundle')
  }

  for (const stem of HARMONY_TRANSPORT_PLATFORM_MODULES) {
    const matchedKey = allInputKeys.find(
      (k) => k === `${stem}.ts` || k === `${stem}.tsx` || k.endsWith(`/${stem}.ts`) || k.endsWith(`/${stem}.tsx`)
    )
    if (!matchedKey) {
      throw new Error(
        `[build-harmony-web] Whitelisted transport module not present in bundle: ${stem}`
      )
    }
    const imports = (normInputs.get(matchedKey)?.imports ?? []).map((i) =>
      i.path.replace(/\\/g, '/')
    )
    if (!imports.some((p) => p.endsWith(expectedShimSuffix))) {
      throw new Error(
        `[build-harmony-web] Transport module ${stem} did not receive HarmonyOS Platform shim (imports: ${imports.join(', ')})`
      )
    }
  }

  // Ensure non-whitelisted source modules never import the transport Platform shim.
  for (const [key, info] of normInputs.entries()) {
    if (VIRTUAL_INPUT_RE.test(key)) {
      continue
    }
    const importsShim = (info.imports ?? []).some((i) =>
      i.path.replace(/\\/g, '/').endsWith(expectedShimSuffix)
    )
    if (!importsShim) {
      continue
    }
    const stem = key
      .replace(/^.*\/orca-upstream\/mobile\//, '')
      .replace(/\.(tsx?|jsx?)$/, '')
    if (!HARMONY_TRANSPORT_PLATFORM_MODULES.has(stem)) {
      throw new Error(
        `[build-harmony-web] Unexpected non-whitelisted module imported harmony-transport-react-native: ${key}`
      )
    }
  }
}

function assertCoreShimInjection(metafile) {
  const allInputKeys = Object.keys(metafile.inputs).map((k) => k.replace(/\\/g, '/'))
  const requiredShims = [
    'web-adapter/src/shims/harmony-open-host-stack-route.ts',
    'web-adapter/src/shims/harmony-route-shown.ts',
    'web-adapter/src/shims/harmony-linking.ts',
    'web-adapter/src/shims/harmony-alert.ts',
    'web-adapter/src/shims/harmony-host-os.ts',
    'web-adapter/src/shims/harmony-live-input-composing-range.ts',
    'web-adapter/src/shims/harmony-inline-text-selection.ts',
    'web-adapter/src/shims/harmony-visual-frame-grant.ts',
    'web-adapter/src/shims/harmony-document-opener.ts',
    'web-adapter/src/shims/harmony-file-sharer.ts',
    'web-adapter/src/shims/harmony-keyboard-avoiding-view.tsx',
    'web-adapter/src/shims/harmony-accessibility-info.ts',
    'web-adapter/src/shims/harmony-keyboard.ts',
    'web-adapter/src/shims/harmony-share.ts',
    'web-adapter/src/shims/harmony-refresh-control.tsx',
    'web-adapter/src/shims/gesture-handler-harmony.mjs',
    'web-adapter/src/shims/harmony-keyboard-close-blur.ts',
    'web-adapter/src/shims/harmony-mobile-feedback-post.ts',
    'web-adapter/src/shims/harmony-phone-shared-agent-cloud.ts',
    'web-adapter/src/shims/harmony-about-screen.tsx',
    'web-adapter/src/shims/harmony-settings-menu-items.ts',
    'web-adapter/src/shims/harmony-notification-onboarding-preview.tsx',
    'web-adapter/src/shims/harmony-mobile-onboarding-route.tsx',
    'web-adapter/src/shims/harmony-protocol-block-screen.tsx',
    'web-adapter/src/shims/harmony-side-safe-area.tsx',
    'web-adapter/src/shims/harmony-nav-bar.tsx',
    'web-adapter/src/shims/harmony-mobile-home-tab-header.tsx',
    'web-adapter/src/shims/harmony-expo-safe-area-provider.tsx',
    'web-adapter/src/shims/harmony-native-stack-view.tsx',
    'web-adapter/src/shims/harmony-stack-transition-state.ts',
    'web-adapter/src/shims/harmony-modal-focus-trap.tsx',
    'web-adapter/src/shims/harmony-websocket-payload-bytes.ts',
    'web-adapter/src/shims/harmony-generation-store-file-system.ts'
  ]
  for (const suffix of requiredShims) {
    if (!allInputKeys.some((k) => k.endsWith(suffix))) {
      throw new Error(`[build-harmony-web] Missing required HarmonyOS shim in bundle: ${suffix}`)
    }
  }

  const forbiddenLeaks = [
    'src/navigation/use-open-host-stack-route.ts',
    'src/navigation/use-workspace-peer-route-support.web.ts',
    'src/platform/host-os.web.ts',
    'src/platform/text-input/live-input-composing-range.ts',
    'src/platform/text-selection/inline-text-selection.ts',
    'src/platform/keyboard/keyboard-close-blur.ts',
    'src/session/native-chat/visual/use-mobile-native-chat-visual-frame-grant.ts',
    'src/settings/about-screen.tsx',
    'src/settings/mobile-settings-menu-items.ts',
    'src/onboarding/NotificationOnboardingPreview.tsx',
    'src/components/host-connection/ProtocolBlockScreen.tsx',
    'app/mobile-onboarding.tsx',
    'react-native-web/dist/exports/Linking/index.js',
    'react-native-web/dist/exports/Alert/index.js',
    'react-native-web/dist/exports/KeyboardAvoidingView/index.js',
    'react-native-web/dist/exports/AccessibilityInfo/index.js',
    'react-native-web/dist/exports/Keyboard/index.js',
    'react-native-web/dist/exports/Share/index.js',
    'react-native-web/dist/exports/RefreshControl/index.js',
    'expo-router/build/react-navigation/native-stack/views/NativeStackView.js'
  ]
  for (const suffix of forbiddenLeaks) {
    const leaked = allInputKeys.filter((k) => k.endsWith(suffix))
    if (leaked.length > 0) {
      throw new Error(`[build-harmony-web] Unshimmed module leaked into bundle: ${leaked.join(', ')}`)
    }
  }

  // Verify Round 2 bundle-level shims (RNGH v3 wrapper + Celia keyboard close-blur override) are wired
  const expectedBundleShimSuffixes = [
    'web-adapter/src/shims/gesture-handler-harmony.mjs',
    'web-adapter/src/shims/harmony-keyboard-close-blur.ts'
  ]
  for (const shimSuffix of expectedBundleShimSuffixes) {
    if (!allInputKeys.some((k) => k.endsWith(shimSuffix))) {
      throw new Error(`[build-harmony-web] Bundle did not wire required shim ${shimSuffix}`)
    }
  }

  // Verify RN shims wire cleanly through react-native-web/dist/index.js
  const rnwIndexKey = allInputKeys.find((k) => k.endsWith('react-native-web/dist/index.js'))
  if (!rnwIndexKey) {
    throw new Error('[build-harmony-web] Missing react-native-web/dist/index.js in bundle')
  }
  const rnwImports = (metafile.inputs[rnwIndexKey]?.imports ?? []).map((i) =>
    i.path.replace(/\\/g, '/')
  )
  const expectedRnwShimSuffixes = [
    'web-adapter/src/shims/harmony-linking.ts',
    'web-adapter/src/shims/harmony-alert.ts',
    'web-adapter/src/shims/harmony-keyboard-avoiding-view.tsx',
    'web-adapter/src/shims/harmony-accessibility-info.ts',
    'web-adapter/src/shims/harmony-keyboard.ts',
    'web-adapter/src/shims/harmony-share.ts',
    'web-adapter/src/shims/harmony-refresh-control.tsx'
  ]
  for (const shimSuffix of expectedRnwShimSuffixes) {
    if (!rnwImports.some((p) => p.endsWith(shimSuffix))) {
      throw new Error(`[build-harmony-web] react-native-web/dist/index.js did not wire ${shimSuffix}`)
    }
  }
}

function stripRepeatedBanner(metafile, outputFiles) {
  const prefix = Buffer.from(`${HARMONY_BANNER}\n`, 'utf8')
  const importing = new Set(
    Object.entries(metafile.outputs)
      .filter(([, { imports }]) => imports.some(({ kind }) => kind === 'import-statement'))
      .map(([output]) => basename(output))
  )
  return outputFiles.map((file) => {
    const fileName = basename(file.path)
    if (!isScriptOutput(fileName) || !importing.has(fileName)) {
      return file
    }
    const buf = Buffer.from(file.contents)
    if (buf.subarray(0, prefix.length).equals(prefix)) {
      return { path: file.path, contents: buf.subarray(prefix.length) }
    }
    return file
  })
}

export const HARMONY_BOOT_THEME_STYLE =
  '<style id="orca-boot-theme">' +
  ':root,html,body,#root{color-scheme:light dark;background-color:#ffffff;color:#0a0a0a}' +
  '@media (prefers-color-scheme: dark){:root,html,body,#root{background-color:#0a0a0a;color:#fafafa}}' +
  'html[data-theme="dark"],html[data-theme="dark"] body,html[data-theme="dark"] #root{color-scheme:dark;background-color:#0a0a0a;color:#fafafa}' +
  'html[data-theme="light"],html[data-theme="light"] body,html[data-theme="light"] #root{color-scheme:light;background-color:#ffffff;color:#0a0a0a}' +
  '</style>'

// Zero-side-effect inline head script: reads saved `orca:appearance` via `kvGetSync` (never calls
// `getInitialStateJson()`, which consumes initial deep links) and falls back to `prefers-color-scheme`.
export const HARMONY_BOOT_THEME_SCRIPT =
  '<script id="orca-boot-theme-init">(function(){window.__orcaReduceTransparency=true;try{' +
  'var b=window.OrcaHarmonyBridge,p=null,s=null;' +
  "if(b&&typeof b.kvGetSync==='function'){p=b.kvGetSync('orca:appearance')}" +
  "else if(window.localStorage){p=localStorage.getItem('orca_kv::orca:appearance')}" +
  "if(p==='dark'||p==='light'){s=p}" +
  "else if(window.matchMedia){s=window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}" +
  "var dark=s==='dark',bg=dark?'#0a0a0a':'#ffffff',fg=dark?'#fafafa':'#0a0a0a',d=document.documentElement;" +
  "d.dataset.theme=dark?'dark':'light';d.style.colorScheme=dark?'dark':'light';d.style.backgroundColor=bg;d.style.color=fg" +
  '}catch(e){}})();</script>'

export function renderHarmonyIndexHtml({ entryFileName, scrollbarStyle }) {
  return (
    '<!doctype html>\n' +
    '<html lang="zh-CN" data-orca-scrollbars="sleek">\n' +
    '<head>\n' +
    '<meta charset="utf-8" />\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n' +
    '<meta name="color-scheme" content="light dark" />\n' +
    '<link rel="icon" href="data:," />\n' +
    '<title>Orcea</title>\n' +
    `${HARMONY_BOOT_THEME_STYLE}\n` +
    `${HARMONY_BOOT_THEME_SCRIPT}\n` +
    `${MOBILE_WEB_APP_ROOT_RESET}\n` +
    `${MOBILE_WEB_APP_NATIVE_PARITY_STYLE}\n` +
    '<style id="orca-harmony-touch">html,body,#root{overscroll-behavior:none}html,body,#root,button,[role="button"],[role="tab"],a{touch-action:manipulation;-webkit-tap-highlight-color:transparent}[data-testid="bottom-drawer-sheet"]{will-change:transform,opacity;contain:layout style}[data-testid="native-chat-view"]{overscroll-behavior-y:contain;overflow-anchor:auto}</style>\n' +
    '<style id="orca-harmony-pointer">' +
    'html[data-orca-input="mouse"] body{-webkit-user-select:text;user-select:text}' +
    'html[data-orca-input="mouse"] [data-testid="native-chat-view"] [dir="auto"],html[data-orca-input="mouse"] pre,html[data-orca-input="mouse"] code{-webkit-user-select:text !important;user-select:text !important}' +
    'html[data-orca-input="mouse"] :where(button,[role="button"],[role="tab"],[role="switch"],[data-orca-no-select],nav),html[data-orca-input="mouse"] :where(button,[role="button"],[role="tab"],[role="switch"],[data-orca-no-select],nav) *{-webkit-user-select:none !important;user-select:none !important}' +
    'html[data-orca-input="touch"] body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    'html[data-orca-input="touch"] :where(input,textarea,[contenteditable]){-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}' +
    'html[data-orca-has-mouse="true"] [data-orca-scrollbars="sleek"] *,html[data-orca-has-mouse="true"] div{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted-foreground,#737373) 34%,transparent) transparent}' +
    'html[data-orca-has-mouse="true"] ::-webkit-scrollbar{width:10px;height:10px}' +
    'html[data-orca-has-mouse="true"] ::-webkit-scrollbar-track{background:transparent}' +
    'html[data-orca-has-mouse="true"] ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--muted-foreground,#737373) 28%,transparent);border:2px solid transparent;background-clip:padding-box;border-radius:999px;min-height:28px}' +
    'html[data-orca-has-mouse="true"] ::-webkit-scrollbar-thumb:hover{background-color:color-mix(in srgb,var(--muted-foreground,#737373) 50%,transparent)}' +
    '@media (any-hover: hover) and (any-pointer: fine){html:not([data-orca-has-mouse="false"]) div[style*="overflow"]{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--muted-foreground,#737373) 34%,transparent) transparent}}' +
    'html[data-orca-input="mouse"] :where(button,[role="button"],[role="tab"],a):not([disabled]):not([aria-disabled="true"]):hover{filter:brightness(1.06)}' +
    'html[data-theme="light"][data-orca-input="mouse"] :where(button,[role="button"],[role="tab"],a):not([disabled]):not([aria-disabled="true"]):hover{filter:brightness(0.95)}' +
    '</style>\n' +
    `<style id="orca-scrollbars">${scrollbarStyle}</style>\n` +
    '</head>\n' +
    '<body>\n' +
    '<div id="root"></div>\n' +
    `<script type="module" src="/assets/${entryFileName}"></script>\n` +
    '</body>\n' +
    '</html>\n'
  )
}

async function main() {
  assertUpstreamMappingIntegrity()
  const routes = await collectAllRoutes()
  const staticCount = routes.filter((r) => r.isStatic).length
  const lazyCount = routes.length - staticCount
  console.log(
    `[build-harmony-web] Collected ${routes.length} routes (${staticCount} static, ${lazyCount} code-split)`
  )

  const reactCompilerPlugin = await tryLoadOptionalReactCompilerPlugin()
  if (reactCompilerPlugin) {
    console.log('[build-harmony-web] React Compiler enabled (oxc-transform-react)')
  }

  // Pass 1: discover small shared chunks and referenced locale keys
  const pass1 = await esbuild.build(createBuildOptions(routes, { reactCompilerPlugin }))
  const pass1EntryPath = Object.keys(pass1.metafile.outputs).find(
    (output) => basename(output) === 'entry.js'
  )
  if (!pass1EntryPath) {
    throw new Error('[build-harmony-web] Pass 1 produced no entry.js')
  }
  const sharedModules = sharedModulesToMerge(pass1.metafile, pass1EntryPath)
  const anchoredLazyModules = lazyModulesToAnchor(pass1.metafile, pass1EntryPath)
  const catalogKeep = buildCatalogKeyFilter(await collectCatalogKeyEvidence(pass1.metafile, mobileDir))

  // Pass 2: emit merged chunks and scoped locale catalogs
  const result = await esbuild.build(
    createBuildOptions(routes, {
      sharedModules,
      anchoredLazyModules,
      catalogKeep,
      reactCompilerPlugin
    })
  )

  // Verify no accidental Route-A nested-shell client-context.web leak or Zod locale table leak
  const leakedInputs = Object.keys(result.metafile.inputs).filter((input) =>
    input.replace(/\\/g, '/').endsWith('src/transport/connection/client-context.web.tsx')
  )
  if (leakedInputs.length > 0) {
    throw new Error(
      `[build-harmony-web] Unexpected Route-A shell bridge leak: ${leakedInputs.join(', ')}`
    )
  }
  assertNoZodLocaleTables(result.metafile)
  assertTransportPlatformInjection(result.metafile)
  assertCoreShimInjection(result.metafile)

  const finalEntryPath = Object.keys(result.metafile.outputs).find(
    (output) => basename(output) === 'entry.js'
  )
  const entryClosure = finalEntryPath ? entryStaticClosure(result.metafile, finalEntryPath) : new Set()
  const bootModuleBytes = new Map()
  for (const outPath of entryClosure) {
    const metaOut = result.metafile.outputs[outPath]
    for (const [inputPath, info] of Object.entries(metaOut?.inputs ?? {})) {
      if (info.bytesInOutput > 0) {
        bootModuleBytes.set(inputPath, (bootModuleBytes.get(inputPath) ?? 0) + info.bytesInOutput)
      }
    }
  }
  const bootClosureInputTotal = [...bootModuleBytes.values()].reduce((acc, v) => acc + v, 0)
  const topBootModules = [...bootModuleBytes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
  console.log(
    `[build-harmony-web] Boot static closure Top-${topBootModules.length} modules (sum ${(bootClosureInputTotal / 1024).toFixed(1)} KB):`
  )
  for (const [inputPath, bytes] of topBootModules) {
    const pct = bootClosureInputTotal > 0 ? ((bytes / bootClosureInputTotal) * 100).toFixed(1) : '0.0'
    console.log(`  - ${(bytes / 1024).toFixed(1).padStart(7)} KB (${pct.padStart(4)}%)  ${inputPath}`)
  }
  const outputFiles = stripRepeatedBanner(result.metafile, result.outputFiles)

  // Write clean output tree to harmony-app/entry/src/main/resources/rawfile/web/
  await rm(outDir, { recursive: true, force: true })
  const assetsDir = join(outDir, 'assets')
  await mkdir(assetsDir, { recursive: true })

  let entryFileName = 'entry.js'
  const manifestAssets = []
  let totalBytes = 0
  let entryStaticBytes = 0
  const closureBasenames = new Set([...entryClosure].map((p) => basename(p)))

  for (const file of outputFiles) {
    const fileName = basename(file.path)
    const targetPath = join(assetsDir, fileName)
    await writeFile(targetPath, file.contents)
    totalBytes += file.contents.byteLength
    if (closureBasenames.has(fileName)) {
      entryStaticBytes += file.contents.byteLength
    }
    if (fileName === 'entry.js') {
      entryFileName = fileName
    }
    manifestAssets.push({
      path: `assets/${fileName}`,
      bytes: file.contents.byteLength,
      sha256: createHash('sha256').update(file.contents).digest('hex')
    })
  }

  const scrollbarStyle = await readMobileWebScrollbarStyle(upstreamRoot)
  const html = renderHarmonyIndexHtml({ entryFileName, scrollbarStyle })

  await writeFile(join(outDir, 'index.html'), html, 'utf8')

  // Upstream opaque-origin subframe host document for `::orca-visual` inline interactive HTML visuals.
  // Served by ArkWeb at `/chat-visual-frame` with the strict upstream sandbox CSP.
  const chatVisualFrameHtml =
    '<!doctype html>\n' +
    '<html>\n' +
    '<head>\n' +
    '<meta charset="utf-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<style>html,body{margin:0;height:100%;overflow:hidden;background:transparent}iframe{display:block;border:0;width:100%;height:100%;background:transparent}</style>\n' +
    '</head>\n' +
    '<body>\n' +
    '<script>\n' +
    '(function () {\n' +
    "'use strict'\n" +
    'var host = window.parent\n' +
    'var frame = null\n' +
    "window.addEventListener('message', function (event) {\n" +
    '  if (event.source !== host) return\n' +
    '  if (frame) {\n' +
    "    if (frame.contentWindow) frame.contentWindow.postMessage(event.data, '*')\n" +
    '    return\n' +
    '  }\n' +
    '  var data = event.data\n' +
    "  if (!data || data.type !== 'orca-visual-document' || typeof data.html !== 'string') return\n" +
    "  frame = document.createElement('iframe')\n" +
    "  frame.setAttribute('sandbox', 'allow-scripts')\n" +
    "  frame.setAttribute('referrerpolicy', 'no-referrer')\n" +
    '  frame.setAttribute(\'allow\', "camera \'none\'; microphone \'none\'; geolocation \'none\'; clipboard-read \'none\'; clipboard-write \'none\'; display-capture \'none\'")\n' +
    "  if (typeof data.title === 'string') frame.setAttribute('title', data.title)\n" +
    '  frame.srcdoc = data.html\n' +
    '  document.body.appendChild(frame)\n' +
    '})\n' +
    '})()\n' +
    '</script>\n' +
    '</body>\n' +
    '</html>\n'

  await writeFile(join(outDir, 'chat-visual-frame.html'), chatVisualFrameHtml, 'utf8')

  const bootStaticScripts = manifestAssets
    .filter((a) => isScriptOutput(a.path) && closureBasenames.has(basename(a.path)))
    .sort((a, b) => {
      if (a.path === `assets/${entryFileName}`) return -1
      if (b.path === `assets/${entryFileName}`) return 1
      return b.bytes - a.bytes
    })
    .slice(0, 4)
    .map((a) => a.path)

  const LOCALE_CATALOG_INPUT_RE = /(?:^|[\\/])src[\\/]i18n[\\/]locales[\\/][^\\/]+\.json$/
  const OPTIONAL_HEAVY_ENGINE_INPUT_RE =
    /(?:^|[\\/])(?:@xterm[\\/]|mermaid-page-renderer|pele[\\/]|katex[\\/]dist[\\/]katex)/
  const SESSION_WARM_ENTRY_RE =
    /(?:^|[\\/])(?:h[\\/]_layout\.tsx|h[\\/]\[hostId\][\\/](?:session[\\/]\[worktreeId\]|group[\\/]\[groupId\]|shared[\\/]\[environmentId\][\\/]\[sessionId\])\.(?:web\.)?tsx)$/
  const IDLE_PRECOMPILE_MAX_CHUNKS = 4
  const IDLE_PRECOMPILE_MAX_BYTES = 4.5 * 1024 * 1024
  const outputByBasename = new Map(
    Object.entries(result.metafile.outputs).map(([outPath, info]) => [basename(outPath), info])
  )
  const sessionClosureBasenames = new Set()
  for (const [outPath, info] of Object.entries(result.metafile.outputs)) {
    if (info.entryPoint && SESSION_WARM_ENTRY_RE.test(info.entryPoint)) {
      for (const reachable of entryStaticClosure(result.metafile, outPath)) {
        const reachableBase = basename(reachable)
        if (!closureBasenames.has(reachableBase)) {
          sessionClosureBasenames.add(reachableBase)
        }
      }
    }
  }
  const isIdleCoreCandidate = (assetPath) => {
    if (!isScriptOutput(assetPath)) return false
    const base = basename(assetPath)
    if (closureBasenames.has(base)) return false
    const metaOut = outputByBasename.get(base)
    const inputs = Object.keys(metaOut?.inputs ?? {})
    if (inputs.some((i) => LOCALE_CATALOG_INPUT_RE.test(i))) {
      return false
    }
    if (inputs.some((i) => OPTIONAL_HEAVY_ENGINE_INPUT_RE.test(i))) {
      return false
    }
    return true
  }

  const idlePrecompilePaths = []
  let idlePrecompileBytes = 0
  for (const asset of [...manifestAssets]
    .filter((a) => isIdleCoreCandidate(a.path))
    .sort((a, b) => {
      const aSession = sessionClosureBasenames.has(basename(a.path)) ? 1 : 0
      const bSession = sessionClosureBasenames.has(basename(b.path)) ? 1 : 0
      if (aSession !== bSession) return bSession - aSession
      return b.bytes - a.bytes
    })) {
    if (idlePrecompilePaths.length >= IDLE_PRECOMPILE_MAX_CHUNKS) break
    if (
      idlePrecompilePaths.length > 0 &&
      idlePrecompileBytes + asset.bytes > IDLE_PRECOMPILE_MAX_BYTES
    ) {
      continue
    }
    idlePrecompilePaths.push(asset.path)
    idlePrecompileBytes += asset.bytes
  }
  const REQUIRED_WARMUP_ROUTES = [
    './h/_layout.tsx',
    './h/[hostId]/session/[worktreeId].tsx',
    './h/[hostId]/group/[groupId].tsx',
    './h/[hostId]/shared/[environmentId]/[sessionId].tsx'
  ]
  const collectedRouteKeys = new Set(routes.map((r) => r.key))
  const missingWarmupRoutes = REQUIRED_WARMUP_ROUTES.filter((key) => !collectedRouteKeys.has(key))
  if (missingWarmupRoutes.length > 0) {
    throw new Error(
      `[build-harmony-web] Core session warmup route(s) missing from route table: ${missingWarmupRoutes.join(', ')}`
    )
  }
  if (idlePrecompilePaths.length === 0) {
    throw new Error('[build-harmony-web] idlePrecompilePaths must be non-empty')
  }
  const XTERM_INPUT_RE = /(?:^|[\\/])@xterm[\\/]/
  const xtermInPrecompile = idlePrecompilePaths.filter((assetPath) => {
    const metaOut = outputByBasename.get(basename(assetPath))
    return Object.keys(metaOut?.inputs ?? {}).some((i) => XTERM_INPUT_RE.test(i))
  })
  if (xtermInPrecompile.length > 0) {
    throw new Error(
      `[build-harmony-web] idlePrecompilePaths must not contain @xterm chunks: ${xtermInPrecompile.join(', ')}`
    )
  }
  console.log(
    `[build-harmony-web] idlePrecompilePaths (${idlePrecompilePaths.length} chunks, ${(idlePrecompileBytes / 1024).toFixed(1)} KB, sessionClosure=${sessionClosureBasenames.size}): ${idlePrecompilePaths.join(', ')}`
  )
  console.log(
    `[build-harmony-web] Anti-drift gates OK (${REQUIRED_WARMUP_ROUTES.length} warmup routes matched, ${idlePrecompilePaths.length} precompile chunks with 0 xterm, 0 NativeStackView.js leak)`
  )

  const manifest = {
    schemaVersion: 2,
    builtAt: new Date().toISOString(),
    routeCount: routes.length,
    staticRouteCount: staticCount,
    lazyRouteCount: lazyCount,
    reactCompilerEnabled: Boolean(reactCompilerPlugin),
    routes: routes.map((r) => r.key),
    entry: `./assets/${entryFileName}`,
    entryStaticPaths: bootStaticScripts,
    idlePrecompilePaths,
    entryStaticBytes,
    assetCount: manifestAssets.length,
    totalBytes,
    assets: manifestAssets
  }
  await writeFile(join(outDir, 'harmony-web-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')

  const scriptCount = manifestAssets.filter((a) => isScriptOutput(a.path)).length
  console.log(
    `[build-harmony-web] SUCCESS — ${routes.length} routes (${lazyCount} lazy), ` +
      `${manifestAssets.length} assets (${scriptCount} js), ` +
      `boot static ${(entryStaticBytes / 1024 / 1024).toFixed(2)} MB, ` +
      `total ${(totalBytes / 1024 / 1024).toFixed(2)} MB -> ${outDir}`
  )
}

const isDirectRun =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  main().catch((error) => {
    console.error('[build-harmony-web] FAILED:', error)
    process.exit(1)
  })
}
