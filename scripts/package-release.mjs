/**
 * Packages a clean, community-distributable unsigned release HAP bundle for GitHub Releases:
 *   1. Runs full web-adapter build + tsc + vitest + audit
 *   2. Compiles unsigned release HAP via hvigorw
 *   3. Produces:
 *      - dist/orca-harmony-v<version>-unsigned.hap
 *      - dist/SHA256SUMS.txt
 *      - dist/RELEASE_NOTES.md
 *
 * Usage:
 *   node scripts/package-release.mjs
 *   node scripts/package-release.mjs --skip-web
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const adapterDir = join(projectRoot, 'web-adapter')
const harmonyDir = join(projectRoot, 'harmony-app')
const distDir = join(projectRoot, 'dist')
const toolsRoot = join(projectRoot, 'tools/command-line-tools')
const sdkDir = join(toolsRoot, 'sdk')
const binDir = join(toolsRoot, 'bin')
const hvigorCmd = join(binDir, process.platform === 'win32' ? 'hvigorw.bat' : 'hvigorw')

function runChecked(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: process.platform === 'win32' && cmd.endsWith('.bat'),
    ...options
  })
  if (res.status !== 0) {
    throw new Error(`Command failed (exit ${res.status}): ${cmd} ${args.join(' ')}`)
  }
}

function readVersions() {
  const appJson = JSON.parse(readFileSync(join(harmonyDir, 'AppScope/app.json5'), 'utf8'))
  const hmVerPath = join(projectRoot, 'harmony-version.json')
  const hmVer = existsSync(hmVerPath)
    ? JSON.parse(readFileSync(hmVerPath, 'utf8'))
    : { upstreamVersion: '0.0.81', harmonyRevision: 1 }
  const upstreamDesktopPkgPath = join(projectRoot, 'orca-upstream/package.json')
  const upstreamDesktopVersion = existsSync(upstreamDesktopPkgPath)
    ? JSON.parse(readFileSync(upstreamDesktopPkgPath, 'utf8')).version
    : 'unknown'
  const versionName = appJson.app?.versionName || `${hmVer.upstreamVersion}.${hmVer.harmonyRevision}`
  const versionCode = appJson.app?.versionCode || 8101
  const releaseTag = `v${hmVer.upstreamVersion}-hm.${hmVer.harmonyRevision}`
  return {
    versionName,
    versionCode,
    bundleName: appJson.app?.bundleName || 'dev.orca.hm',
    upstreamMobileVersion: hmVer.upstreamVersion,
    harmonyRevision: hmVer.harmonyRevision,
    releaseTag,
    upstreamDesktopVersion
  }
}

function main() {
  const skipWeb = process.argv.includes('--skip-web')

  if (!skipWeb) {
    console.log('[1/3] Building and verifying web-adapter...')
    runChecked(process.execPath, ['scripts/build-harmony-web.mjs'], { cwd: adapterDir })
    runChecked(
      process.execPath,
      ['../orca-upstream/mobile/node_modules/typescript/bin/tsc', '--noEmit'],
      { cwd: adapterDir }
    )
    runChecked(
      process.execPath,
      ['../orca-upstream/mobile/node_modules/vitest/vitest.mjs', 'run'],
      { cwd: adapterDir }
    )
    runChecked(process.execPath, ['scripts/audit-harmony-project.mjs'], { cwd: adapterDir })
  }

  console.log('\n[2/3] Compiling unsigned release HAP...')
  if (!existsSync(hvigorCmd)) {
    throw new Error(`hvigorw not found at ${hvigorCmd}`)
  }
  const env = {
    ...process.env,
    DEVECO_SDK_HOME: sdkDir,
    PATH: `${binDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`
  }
  runChecked(
    hvigorCmd,
    [
      'assembleHap',
      '--mode',
      'module',
      '-p',
      'module=entry@default',
      '-p',
      'product=default',
      '-p',
      'buildMode=release',
      '--no-daemon'
    ],
    { cwd: harmonyDir, env }
  )

  const outputDir = join(harmonyDir, 'entry/build/default/outputs/default')
  const hapName = readdirSync(outputDir).find((name) => name.endsWith('unsigned.hap'))
  if (!hapName) {
    throw new Error(`No *unsigned.hap found in ${outputDir}`)
  }

  const {
    versionName,
    versionCode,
    bundleName,
    upstreamMobileVersion,
    harmonyRevision,
    releaseTag,
    upstreamDesktopVersion
  } = readVersions()
  mkdirSync(distDir, { recursive: true })
  const releaseFileName = `orca-harmony-${releaseTag}-unsigned.hap`
  const releaseHapPath = join(distDir, releaseFileName)
  copyFileSync(join(outputDir, hapName), releaseHapPath)

  const bytes = readFileSync(releaseHapPath)
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const sizeMb = (statSync(releaseHapPath).size / 1024 / 1024).toFixed(2)

  writeFileSync(join(distDir, 'SHA256SUMS.txt'), `${sha256}  ${releaseFileName}\n`, 'utf8')

  const releaseNotes = [
    `# Orca HarmonyOS ${releaseTag} (${versionName}, build ${versionCode})`,
    '',
    `Unofficial community HarmonyOS 6 (API 22+ / \`6.0.2(22)\`) companion build synchronized with upstream [\`stablyai/orca\`](https://github.com/stablyai/orca) Mobile \`v${upstreamMobileVersion}\` (Desktop \`v${upstreamDesktopVersion}\`, HarmonyOS revision #${harmonyRevision}).`,
    '',
    '## Artifact',
    `- **File**: \`${releaseFileName}\` (${sizeMb} MB)`,
    `- **Bundle Name**: \`${bundleName}\``,
    `- **Version**: \`${versionName}\` (\`versionCode: ${versionCode}\`)`,
    `- **SHA-256**: \`${sha256}\``,
    '',
    '## Highlights',
    '- Non-invasive adapter bundling all 42 upstream Orca Mobile routes (41 code-split with idle warmup).',
    '- Native HarmonyOS `@kit.*` bridges: ScanKit QR pairing, AssetStoreKit/ArkData storage, AudioKit dictation, Media/Share/Preview/ImageKit, NotificationKit tap-to-open.',
    '- Zero restricted ACL permissions: clipboard reads use the official HarmonyOS `PasteButton` security component (compatible with personal signing & Huawei AppTest).',
    '- Native HarmonyOS Immersive Light Sense floating tab bar (`HdsTabs`).',
    '',
    '## How to Install (Unsigned HAP)',
    '1. Download the unsigned `.hap` asset below.',
    '2. Enable **Developer Options** and **USB / Wireless Debugging** on your HarmonyOS NEXT device.',
    '3. Re-sign and install with your personal Huawei developer account using community re-signing tools (e.g. `HapSign` / `auto-installer`) or DevEco Studio.',
    '',
    '> **Note**: Unsigned `.hap` packages contain zero private keys or developer profiles and require personal signing before installation on HarmonyOS NEXT devices.'
  ].join('\n')

  writeFileSync(join(distDir, 'RELEASE_NOTES.md'), `${releaseNotes}\n`, 'utf8')

  console.log('\n[3/3] Release artifacts ready:')
  console.log(`  HAP:      ${releaseHapPath} (${sizeMb} MB)`)
  console.log(`  SHA-256:  ${sha256}`)
  console.log(`  Notes:    ${join(distDir, 'RELEASE_NOTES.md')}`)
}

try {
  main()
} catch (err) {
  console.error('\n[package-release] FAILED:', err instanceof Error ? err.message : String(err))
  process.exit(1)
}
