/**
 * One-command build, verify, sign, and install pipeline for Orca HarmonyOS NEXT.
 *
 * Usage:
 *   node scripts/deploy-harmony.mjs                # full verify + release HAP + sign + hdc install
 *   node scripts/deploy-harmony.mjs --mode debug   # build debug HAP instead of release
 *   node scripts/deploy-harmony.mjs --skip-web     # skip web-adapter rebuild/verify
 *   node scripts/deploy-harmony.mjs --install-only # only sign (if needed) and hdc install existing HAP
 *
 * Local signing config (gitignored): harmony-app/signing/signing.local.json
 * {
 *   "keystoreFile": "orca-harmony.p12",
 *   "keystorePwd": "<your-store-password>",
 *   "keyAlias": "<your-key-alias>",
 *   "keyPwd": "<your-key-password>",
 *   "appCertFile": "orca-harmony-debug.cer",
 *   "profileFile": "orca-hm-debug.p7b",
 *   "bundleName": "dev.orca.hm",
 *   "hdcTarget": "192.168.x.x:port"
 * }
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const adapterDir = join(projectRoot, 'web-adapter')
const harmonyDir = join(projectRoot, 'harmony-app')
const signingDir = join(harmonyDir, 'signing')
const distDir = join(projectRoot, 'dist')
// Fork adaptation: toolchain resolution order = in-repo tools/ ->
// $ORCA_HM_TOOLS_ROOT -> /opt/harmony/command-line-tools (system-wide install).
function resolveToolsRoot() {
  const candidates = [
    join(projectRoot, 'tools', 'command-line-tools'),
    process.env.ORCA_HM_TOOLS_ROOT,
    '/opt/harmony/command-line-tools'
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (existsSync(join(candidate, 'sdk')) && existsSync(join(candidate, 'bin'))) {
      return candidate
    }
  }
  return candidates[0]
}
const toolsRoot = resolveToolsRoot()
const sdkDir = join(toolsRoot, 'sdk')
const binDir = join(toolsRoot, 'bin')
const toolchainsDir = join(sdkDir, 'default/openharmony/toolchains')
const hvigorCmd = join(binDir, process.platform === 'win32' ? 'hvigorw.bat' : 'hvigorw')
const hdcCmd = join(toolchainsDir, process.platform === 'win32' ? 'hdc.exe' : 'hdc')
const signToolJar = join(toolchainsDir, 'lib/hap-sign-tool.jar')
// Fork adaptation: java resolution order = bundled JRE ->
// $ORCA_HM_JAVA -> /opt/harmony/jdk/<ver>/bin/java -> PATH.
function resolveJavaCmd() {
  const bundled = join(toolsRoot, 'tool/jre/bin', process.platform === 'win32' ? 'java.exe' : 'java')
  if (existsSync(bundled)) {
    return bundled
  }
  if (process.env.ORCA_HM_JAVA && existsSync(process.env.ORCA_HM_JAVA)) {
    return process.env.ORCA_HM_JAVA
  }
  const jdkRoot = '/opt/harmony/jdk'
  try {
    for (const name of readdirSync(jdkRoot).sort()) {
      const candidate = join(jdkRoot, name, 'bin', process.platform === 'win32' ? 'java.exe' : 'java')
      if (existsSync(candidate)) {
        return candidate
      }
    }
  } catch {
    // jdkRoot absent; fall through to PATH java
  }
  return 'java'
}

function parseArgs(argv) {
  let mode = 'release'
  const modeIdx = argv.indexOf('--mode')
  if (modeIdx >= 0 && argv[modeIdx + 1]) {
    mode = argv[modeIdx + 1]
  }
  if (mode !== 'release' && mode !== 'debug') {
    throw new Error(`Invalid --mode "${mode}". Use "release" or "debug".`)
  }
  let target = ''
  const targetIdx = argv.indexOf('--target')
  if (targetIdx >= 0 && argv[targetIdx + 1]) {
    target = argv[targetIdx + 1]
  }
  return {
    mode,
    target,
    skipWeb: argv.includes('--skip-web'),
    installOnly: argv.includes('--install-only'),
    noLaunch: argv.includes('--no-launch'),
    skipVersionCheck: argv.includes('--skip-version-check')
  }
}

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

function runCapture(cmd, args, options = {}) {
  return spawnSync(cmd, args, {
    encoding: 'utf8',
    shell: process.platform === 'win32' && cmd.endsWith('.bat'),
    ...options
  })
}

function readBundleName() {
  try {
    const appJson = JSON.parse(readFileSync(join(harmonyDir, 'AppScope/app.json5'), 'utf8'))
    return appJson.app?.bundleName || 'dev.orca.hm'
  } catch {
    return 'dev.orca.hm'
  }
}

function loadSigningConfig() {
  const localPath = join(signingDir, 'signing.local.json')
  if (existsSync(localPath)) {
    const raw = JSON.parse(readFileSync(localPath, 'utf8'))
    return {
      keystoreFile: resolve(signingDir, raw.keystoreFile || 'orca-harmony.p12'),
      keystorePwd: raw.keystorePwd || '',
      keyAlias: raw.keyAlias || '',
      keyPwd: raw.keyPwd || raw.keystorePwd || '',
      appCertFile: resolve(signingDir, raw.appCertFile || 'orca-harmony-debug.cer'),
      profileFile: resolve(signingDir, raw.profileFile || 'orca-hm-debug.p7b'),
      bundleName: raw.bundleName || readBundleName(),
      hdcTarget: raw.hdcTarget || process.env.ORCA_HM_HDC_TARGET || ''
    }
  }
  if (process.env.ORCA_HM_STORE_PWD && process.env.ORCA_HM_KEY_ALIAS) {
    return {
      keystoreFile: resolve(signingDir, process.env.ORCA_HM_KEYSTORE || 'orca-harmony.p12'),
      keystorePwd: process.env.ORCA_HM_STORE_PWD,
      keyAlias: process.env.ORCA_HM_KEY_ALIAS,
      keyPwd: process.env.ORCA_HM_KEY_PWD || process.env.ORCA_HM_STORE_PWD,
      appCertFile: resolve(signingDir, process.env.ORCA_HM_CERT || 'orca-harmony-debug.cer'),
      profileFile: resolve(signingDir, process.env.ORCA_HM_PROFILE || 'orca-hm-debug.p7b'),
      bundleName: readBundleName(),
      hdcTarget: process.env.ORCA_HM_HDC_TARGET || ''
    }
  }
  return null
}

// Fork adaptation: version consistency gate (hermetic: reads repo
// files only). Runs before any build step; --skip-version-check to bypass.
function verifyVersionState() {
  console.log('\n[0/4] Verifying version consistency (scripts/sync-version.mjs --check)...')
  const res = runCapture(process.execPath, ['scripts/sync-version.mjs', '--check'])
  if (res.status !== 0) {
    throw new Error(
      `sync-version --check failed:\n${res.stdout || ''}${res.stderr || ''}`
    )
  }
}

function buildAndVerifyWeb() {
  console.log('\n[1/4] Building and verifying web-adapter bundle...')
  runChecked(process.execPath, ['scripts/check-fork-couplings.mjs'], { cwd: projectRoot })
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

function assembleUnsignedHap(mode) {
  console.log(`\n[2/4] Compiling unsigned HarmonyOS HAP (mode=${mode})...`)
  if (!existsSync(hvigorCmd)) {
    throw new Error(`hvigorw not found at ${hvigorCmd}. Ensure HarmonyOS Command Line Tools are in tools/command-line-tools/.`)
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
      `buildMode=${mode}`,
      '--no-daemon'
    ],
    { cwd: harmonyDir, env }
  )

  const outputDir = join(harmonyDir, 'entry/build/default/outputs/default')
  const hapName = readdirSync(outputDir).find((name) => name.endsWith('unsigned.hap'))
  if (!hapName) {
    throw new Error(`No *unsigned.hap found in ${outputDir}`)
  }
  mkdirSync(distDir, { recursive: true })
  const unsignedDistPath = join(distDir, `orca-harmony-${mode}-unsigned.hap`)
  copyFileSync(join(outputDir, hapName), unsignedDistPath)
  console.log(`[2/4] Unsigned HAP written to: ${unsignedDistPath}`)
  return unsignedDistPath
}

function signHapIfConfigured(unsignedHapPath, mode) {
  const signing = loadSigningConfig()
  const signedDistPath = join(distDir, `orca-hm-${mode}-signed.hap`)
  if (!signing) {
    console.log('\n[3/4] Skipped signing: no harmony-app/signing/signing.local.json (or ORCA_HM_STORE_PWD/ORCA_HM_KEY_ALIAS env) found.')
    console.log('      Create harmony-app/signing/signing.local.json (gitignored) to enable automatic signing & device install.')
    return null
  }
  if (!existsSync(signToolJar)) {
    throw new Error(`hap-sign-tool.jar not found at ${signToolJar}`)
  }
  for (const requiredFile of [signing.keystoreFile, signing.appCertFile, signing.profileFile]) {
    if (!existsSync(requiredFile)) {
      throw new Error(`Signing file missing: ${requiredFile}`)
    }
  }
  const javaCmd = resolveJavaCmd()
  console.log(`\n[3/4] Signing HAP with hap-sign-tool -> ${signedDistPath}`)
  runChecked(javaCmd, [
    '-jar',
    signToolJar,
    'sign-app',
    '-keyAlias',
    signing.keyAlias,
    '-signAlg',
    'SHA256withECDSA',
    '-mode',
    'localSign',
    '-appCertFile',
    signing.appCertFile,
    '-profileFile',
    signing.profileFile,
    '-inFile',
    unsignedHapPath,
    '-keystoreFile',
    signing.keystoreFile,
    '-outFile',
    signedDistPath,
    '-keyPwd',
    signing.keyPwd,
    '-keystorePwd',
    signing.keystorePwd
  ])
  return { signedDistPath, bundleName: signing.bundleName, hdcTarget: signing.hdcTarget }
}

function listHdcTargets() {
  const listRes = runCapture(hdcCmd, ['list', 'targets'])
  return (listRes.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== '[Empty]')
}

function installOnConnectedDevice(signedInfo, opts) {
  if (!signedInfo) {
    console.log('\n[4/4] Skipped device install because no signed HAP was produced.')
    return
  }
  if (!existsSync(hdcCmd)) {
    console.log(`\n[4/4] Skipped device install: hdc not found at ${hdcCmd}`)
    return
  }

  let targets = listHdcTargets()
  const wirelessTarget = opts.target || signedInfo.hdcTarget
  if (targets.length === 0 && wirelessTarget) {
    console.log(`\n[4/4] Connecting wireless hdc target ${wirelessTarget}...`)
    runCapture(hdcCmd, ['tconn', wirelessTarget])
    targets = listHdcTargets()
  }

  if (targets.length === 0) {
    console.log('\n[4/4] No HarmonyOS device connected via hdc. Connect your phone (USB or wireless debugging) and re-run:')
    console.log(`      node scripts/deploy-harmony.mjs --install-only --target <ip:port>`)
    return
  }

  const chosenTarget =
    wirelessTarget && targets.includes(wirelessTarget) ? wirelessTarget : targets[0]
  console.log(`\n[4/4] Installing signed HAP to device (${chosenTarget})...`)
  runChecked(hdcCmd, ['-t', chosenTarget, 'install', '-r', signedInfo.signedDistPath])
  if (!opts.noLaunch) {
    console.log(`[4/4] Restarting ${signedInfo.bundleName}...`)
    runCapture(hdcCmd, ['-t', chosenTarget, 'shell', 'aa', 'force-stop', signedInfo.bundleName])
    runChecked(hdcCmd, [
      '-t',
      chosenTarget,
      'shell',
      'aa',
      'start',
      '-a',
      'EntryAbility',
      '-b',
      signedInfo.bundleName
    ])
  }
  console.log('[4/4] Install & launch complete!')
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts.skipVersionCheck) {
    verifyVersionState()
  }
  const unsignedHapPath = opts.installOnly
    ? join(distDir, `orca-harmony-${opts.mode}-unsigned.hap`)
    : (() => {
        if (!opts.skipWeb) {
          buildAndVerifyWeb()
        }
        return assembleUnsignedHap(opts.mode)
      })()

  if (!existsSync(unsignedHapPath)) {
    throw new Error(`Unsigned HAP not found: ${unsignedHapPath}`)
  }
  const signedInfo = signHapIfConfigured(unsignedHapPath, opts.mode)
  installOnConnectedDevice(signedInfo, opts)
  console.log('\n[deploy-harmony] Pipeline finished successfully.')
}

try {
  main()
} catch (err) {
  console.error('\n[deploy-harmony] FAILED:', err instanceof Error ? err.message : String(err))
  process.exit(1)
}
