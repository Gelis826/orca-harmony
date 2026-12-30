/**
 * Single-source-of-truth versioning tool for Orca HarmonyOS NEXT.
 *
 * Versioning policy:
 *   - Upstream version (`major.minor.patch`) tracks `orca-upstream/mobile/app.json` (`expo.version`).
 *   - `harmonyRevision` (1..99) tracks HarmonyOS shell/adapter iterations on top of that upstream version.
 *   - When upstream version advances (e.g. 0.0.81 -> 0.0.82), `harmonyRevision` automatically resets to 1.
 *   - Derived formats:
 *       app.json5 versionName : `<major>.<minor>.<patch>.<hmRev>`      (e.g. `0.0.81.1`, pure numeric for AGC)
 *       app.json5 versionCode : `major*10_000_000 + minor*100_000 + patch*100 + hmRev` (e.g. `8101`)
 *       oh-package.json5      : `<major>.<minor>.<patch>-hm.<hmRev>`   (e.g. `0.0.81-hm.1`, strict SemVer)
 *       GitHub Release tag    : `v<major>.<minor>.<patch>-hm.<hmRev>`  (e.g. `v0.0.81-hm.1`)
 *
 * Usage:
 *   node scripts/sync-version.mjs            # sync from upstream & propagate to all HarmonyOS files
 *   node scripts/sync-version.mjs --bump     # bump harmonyRevision (+1) and propagate
 *   node scripts/sync-version.mjs --check    # verify all files match harmony-version.json (CI/audit)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')

const VERSION_FILE = join(projectRoot, 'harmony-version.json')
const UPSTREAM_APP_JSON = join(projectRoot, 'orca-upstream/mobile/app.json')
const APP_JSON5 = join(projectRoot, 'harmony-app/AppScope/app.json5')
const ENTRY_OH_PKG = join(projectRoot, 'harmony-app/entry/oh-package.json5')
const BRIDGE_ETS = join(projectRoot, 'harmony-app/entry/src/main/ets/bridge/OrcaHarmonyBridge.ets')

export function parseUpstreamVersion(raw) {
  const m = String(raw || '').trim().match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) {
    throw new Error(`Invalid upstream version "${raw}"; expected major.minor.patch (e.g. 0.0.81)`)
  }
  const major = Number(m[1])
  const minor = Number(m[2])
  const patch = Number(m[3])
  if (major > 214 || minor > 99 || patch > 999) {
    throw new Error(`Upstream version "${raw}" exceeds versionCode encoding bounds`)
  }
  return { major, minor, patch, text: `${major}.${minor}.${patch}` }
}

export function computeDerivedVersions(upstreamVersion, harmonyRevision) {
  const parsed = parseUpstreamVersion(upstreamVersion)
  const rev = Number(harmonyRevision)
  if (!Number.isInteger(rev) || rev < 1 || rev > 99) {
    throw new Error(`Invalid harmonyRevision "${harmonyRevision}"; expected integer in 1..99`)
  }
  const versionName = `${parsed.text}.${rev}`
  const versionCode = parsed.major * 10_000_000 + parsed.minor * 100_000 + parsed.patch * 100 + rev
  const ohpmVersion = `${parsed.text}-hm.${rev}`
  const releaseTag = `v${parsed.text}-hm.${rev}`
  return {
    upstreamVersion: parsed.text,
    harmonyRevision: rev,
    versionName,
    versionCode,
    ohpmVersion,
    releaseTag
  }
}

function readVersionState() {
  if (!existsSync(VERSION_FILE)) {
    throw new Error(`Missing ${VERSION_FILE}`)
  }
  return JSON.parse(readFileSync(VERSION_FILE, 'utf8'))
}

function readUpstreamMobileVersion() {
  if (!existsSync(UPSTREAM_APP_JSON)) {
    return null
  }
  try {
    const parsed = JSON.parse(readFileSync(UPSTREAM_APP_JSON, 'utf8'))
    const v = parsed?.expo?.version
    return typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v.trim()) ? v.trim() : null
  } catch {
    return null
  }
}

function readUpstreamGitCommit() {
  const upstreamDir = join(projectRoot, 'orca-upstream')
  if (!existsSync(join(upstreamDir, '.git'))) {
    return null
  }
  const res = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: upstreamDir, encoding: 'utf8' })
  if (res.status !== 0) {
    return null
  }
  const sha = String(res.stdout || '').trim()
  return COMMIT_SHA_RE.test(sha) ? sha : null
}

function checkAll(derived, upstreamCommit) {
  const errors = []
  if (upstreamCommit !== undefined && upstreamCommit !== null && !COMMIT_SHA_RE.test(String(upstreamCommit))) {
    errors.push(`harmony-version.json upstreamCommit=${upstreamCommit} is not a 40-char git SHA`)
  }
  const appJson = JSON.parse(readFileSync(APP_JSON5, 'utf8'))
  if (appJson.app?.versionName !== derived.versionName) {
    errors.push(`AppScope/app.json5 versionName=${appJson.app?.versionName} != ${derived.versionName}`)
  }
  if (appJson.app?.versionCode !== derived.versionCode) {
    errors.push(`AppScope/app.json5 versionCode=${appJson.app?.versionCode} != ${derived.versionCode}`)
  }

  const ohPkg = JSON.parse(readFileSync(ENTRY_OH_PKG, 'utf8'))
  if (ohPkg.version !== derived.ohpmVersion) {
    errors.push(`entry/oh-package.json5 version=${ohPkg.version} != ${derived.ohpmVersion}`)
  }

  const bridgeSrc = readFileSync(BRIDGE_ETS, 'utf8')
  const verMatch = bridgeSrc.match(/FALLBACK_APP_VERSION\s*=\s*'([^']+)'/)
  const codeMatch = bridgeSrc.match(/FALLBACK_BUILD_NUMBER\s*=\s*'([^']+)'/)
  if (!verMatch || verMatch[1] !== derived.versionName) {
    errors.push(`OrcaHarmonyBridge.ets FALLBACK_APP_VERSION=${verMatch?.[1]} != ${derived.versionName}`)
  }
  if (!codeMatch || codeMatch[1] !== String(derived.versionCode)) {
    errors.push(`OrcaHarmonyBridge.ets FALLBACK_BUILD_NUMBER=${codeMatch?.[1]} != ${derived.versionCode}`)
  }

  if (errors.length > 0) {
    console.error('[sync-version] CHECK FAILED:')
    for (const err of errors) {
      console.error(`  - ${err}`)
    }
    process.exit(1)
  }
  const commitSuffix = upstreamCommit ? ` upstreamCommit=${String(upstreamCommit).slice(0, 10)}` : ''
  console.log(
    `[sync-version] OK: upstream=${derived.upstreamVersion}${commitSuffix} hmRev=${derived.harmonyRevision} ` +
      `versionName=${derived.versionName} versionCode=${derived.versionCode} tag=${derived.releaseTag}`
  )
}

function writeAll(derived, upstreamCommit) {
  const versionPayload = {
    upstreamVersion: derived.upstreamVersion,
    ...(upstreamCommit ? { upstreamCommit } : {}),
    harmonyRevision: derived.harmonyRevision
  }
  writeFileSync(VERSION_FILE, JSON.stringify(versionPayload, null, 2) + '\n', 'utf8')

  const appJson = JSON.parse(readFileSync(APP_JSON5, 'utf8'))
  appJson.app.versionCode = derived.versionCode
  appJson.app.versionName = derived.versionName
  writeFileSync(APP_JSON5, JSON.stringify(appJson, null, 2) + '\n', 'utf8')

  const ohPkg = JSON.parse(readFileSync(ENTRY_OH_PKG, 'utf8'))
  ohPkg.version = derived.ohpmVersion
  writeFileSync(ENTRY_OH_PKG, JSON.stringify(ohPkg, null, 2) + '\n', 'utf8')

  let bridgeSrc = readFileSync(BRIDGE_ETS, 'utf8')
  bridgeSrc = bridgeSrc
    .replace(
      /const FALLBACK_APP_VERSION\s*=\s*'[^']+';/,
      `const FALLBACK_APP_VERSION = '${derived.versionName}';`
    )
    .replace(
      /const FALLBACK_BUILD_NUMBER\s*=\s*'[^']+';/,
      `const FALLBACK_BUILD_NUMBER = '${derived.versionCode}';`
    )
  writeFileSync(BRIDGE_ETS, bridgeSrc, 'utf8')

  console.log('[sync-version] Synced version across all HarmonyOS manifests:')
  console.log(`  upstreamVersion : ${derived.upstreamVersion}`)
  if (upstreamCommit) {
    console.log(`  upstreamCommit  : ${upstreamCommit}`)
  }
  console.log(`  harmonyRevision : ${derived.harmonyRevision}`)
  console.log(`  app.json5       : versionName=${derived.versionName}, versionCode=${derived.versionCode}`)
  console.log(`  oh-package.json5: version=${derived.ohpmVersion}`)
  console.log(`  GitHub Release  : ${derived.releaseTag}`)
}

function main() {
  const args = new Set(process.argv.slice(2))
  const state = readVersionState()

  if (args.has('--check')) {
    const derived = computeDerivedVersions(state.upstreamVersion, state.harmonyRevision)
    checkAll(derived, state.upstreamCommit)
    return
  }

  let upstreamVersion = state.upstreamVersion
  let upstreamCommit =
    typeof state.upstreamCommit === 'string' && COMMIT_SHA_RE.test(state.upstreamCommit.trim())
      ? state.upstreamCommit.trim()
      : null
  let harmonyRevision = Number(state.harmonyRevision)

  const detectedUpstream = readUpstreamMobileVersion()
  const detectedCommit = readUpstreamGitCommit()
  if (detectedUpstream && detectedUpstream !== upstreamVersion) {
    console.log(
      `[sync-version] Detected upstream mobile version change: ${upstreamVersion} -> ${detectedUpstream} (resetting harmonyRevision to 1)`
    )
    upstreamVersion = detectedUpstream
    harmonyRevision = 1
    if (detectedCommit) {
      upstreamCommit = detectedCommit
    }
  } else if (args.has('--bump')) {
    harmonyRevision += 1
  } else if (detectedCommit && !upstreamCommit) {
    upstreamCommit = detectedCommit
  }

  const derived = computeDerivedVersions(upstreamVersion, harmonyRevision)
  writeAll(derived, upstreamCommit)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  try {
    main()
  } catch (err) {
    console.error('[sync-version] FAILED:', err instanceof Error ? err.message : String(err))
    process.exit(1)
  }
}
