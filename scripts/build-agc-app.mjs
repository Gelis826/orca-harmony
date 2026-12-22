/**
 * Builds and signs a Huawei AppGallery Connect (AGC) / AppTest Release `.app` package.
 *
 * Usage:
 *   node scripts/build-agc-app.mjs --init-release-csr   # generate release keystore + CSR for AGC upload
 *   node scripts/build-agc-app.mjs                      # full verify + assembleApp + sign release .app
 *   node scripts/build-agc-app.mjs --skip-web           # skip web-adapter rebuild
 *
 * Expected local release signing config (gitignored):
 *   harmony-app/signing/signing.release.json
 *   {
 *     "keystoreFile": "orca-harmony-release.p12",
 *     "keystorePwd": "<password>",
 *     "keyAlias": "orca_release_key",
 *     "keyPwd": "<password>",
 *     "appCertFile": "orca-harmony-release.cer",
 *     "profileFile": "orca-hm-release.p7b"
 *   }
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const adapterDir = join(projectRoot, 'web-adapter')
const harmonyDir = join(projectRoot, 'harmony-app')
const signingDir = join(harmonyDir, 'signing')
const distDir = join(projectRoot, 'dist')
const toolsRoot = join(projectRoot, 'tools/command-line-tools')
const sdkDir = join(toolsRoot, 'sdk')
const binDir = join(toolsRoot, 'bin')
const toolchainsDir = join(sdkDir, 'default/openharmony/toolchains')
const hvigorCmd = join(binDir, process.platform === 'win32' ? 'hvigorw.bat' : 'hvigorw')
const signToolJar = join(toolchainsDir, 'lib/hap-sign-tool.jar')
const packingToolJar = join(toolchainsDir, 'lib/app_packing_tool.jar')
const bundledJava = join(toolsRoot, 'tool/jre/bin', process.platform === 'win32' ? 'java.exe' : 'java')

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

function initReleaseKeyAndCsr() {
  mkdirSync(signingDir, { recursive: true })
  const javaCmd = existsSync(bundledJava) ? bundledJava : 'java'
  const p12Path = join(signingDir, 'orca-harmony-release.p12')
  const csrPath = join(signingDir, 'orca-harmony-release.csr')
  const configPath = join(signingDir, 'signing.release.json')

  // Reuse local debug keystore password if present, otherwise default local dev password
  let defaultPwd = 'OrcaHarmony2026!'
  const debugCfgPath = join(signingDir, 'signing.local.json')
  if (existsSync(debugCfgPath)) {
    try {
      const parsed = JSON.parse(readFileSync(debugCfgPath, 'utf8'))
      if (parsed.keystorePwd) defaultPwd = parsed.keystorePwd
    } catch {
      // keep default
    }
  }

  if (!existsSync(p12Path)) {
    console.log('[AGC] Generating ECC NIST-P-256 release keypair -> harmony-app/signing/orca-harmony-release.p12')
    runChecked(javaCmd, [
      '-jar',
      signToolJar,
      'generate-keypair',
      '-keyAlias',
      'orca_release_key',
      '-keyPwd',
      defaultPwd,
      '-keyAlg',
      'ECC',
      '-keySize',
      'NIST-P-256',
      '-keystoreFile',
      p12Path,
      '-keystorePwd',
      defaultPwd
    ])
  } else {
    console.log('[AGC] Existing release keystore found:', p12Path)
  }

  if (!existsSync(csrPath)) {
    console.log('[AGC] Generating release CSR -> harmony-app/signing/orca-harmony-release.csr')
    runChecked(javaCmd, [
      '-jar',
      signToolJar,
      'generate-csr',
      '-keyAlias',
      'orca_release_key',
      '-keyPwd',
      defaultPwd,
      '-subject',
      'C=CN,O=OrcaHarmonyCommunity,OU=Mobile,CN=Orca Harmony Release',
      '-signAlg',
      'SHA256withECDSA',
      '-keystoreFile',
      p12Path,
      '-keystorePwd',
      defaultPwd,
      '-outFile',
      csrPath
    ])
  } else {
    console.log('[AGC] Existing release CSR found:', csrPath)
  }

  if (!existsSync(configPath)) {
    writeFileSync(
      configPath,
      JSON.stringify(
        {
          keystoreFile: 'orca-harmony-release.p12',
          keystorePwd: defaultPwd,
          keyAlias: 'orca_release_key',
          keyPwd: defaultPwd,
          appCertFile: 'orca-harmony-release.cer',
          profileFile: 'orca-hm-release.p7b'
        },
        null,
        2
      ) + '\n',
      'utf8'
    )
    console.log('[AGC] Wrote local release signing template (gitignored):', configPath)
  }

  console.log('\n[AGC] Next steps in Huawei AppGallery Connect:')
  console.log('  1. Upload harmony-app/signing/orca-harmony-release.csr to create a Release Certificate -> save as harmony-app/signing/orca-harmony-release.cer')
  console.log('  2. Create a Release Profile bound to that cert -> save as harmony-app/signing/orca-hm-release.p7b')
  console.log('  3. Run: node scripts/build-agc-app.mjs')
}

function buildAppPack(skipWeb) {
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

  console.log('\n[2/3] Assembling unsigned release .app & .hap via hvigorw...')
  const env = {
    ...process.env,
    DEVECO_SDK_HOME: sdkDir,
    PATH: `${binDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`
  }
  runChecked(
    hvigorCmd,
    ['assembleApp', '--mode', 'project', '-p', 'product=default', '-p', 'buildMode=release', '--no-daemon'],
    { cwd: harmonyDir, env }
  )

  const appOutDir = join(harmonyDir, 'build/outputs/default')
  const hapOutDir = join(harmonyDir, 'entry/build/default/outputs/default')
  const unsignedHapName = readdirSync(hapOutDir).find((n) => n.endsWith('unsigned.hap'))
  const packInfoPath = join(appOutDir, 'pack.info')
  const unsignedAppName = readdirSync(appOutDir).find((n) => n.endsWith('.app'))
  if (!unsignedHapName || !existsSync(packInfoPath) || !unsignedAppName) {
    throw new Error(`Missing hvigorw outputs in ${appOutDir} or ${hapOutDir}`)
  }

  const appJson = JSON.parse(readFileSync(join(harmonyDir, 'AppScope/app.json5'), 'utf8'))
  const versionName = appJson.app?.versionName || '0.0.81'
  const versionCode = appJson.app?.versionCode || 45
  mkdirSync(distDir, { recursive: true })
  const unsignedAppDist = join(distDir, `orca-hm-v${versionName}-b${versionCode}-unsigned.app`)
  copyFileSync(join(appOutDir, unsignedAppName), unsignedAppDist)

  const releaseCfgPath = join(signingDir, 'signing.release.json')
  if (!existsSync(releaseCfgPath)) {
    console.log(`\n[3/3] Unsigned .app ready: ${unsignedAppDist}`)
    console.log('      Run `node scripts/build-agc-app.mjs --init-release-csr` and download release cert/profile from AGC to sign.')
    return
  }
  const cfg = JSON.parse(readFileSync(releaseCfgPath, 'utf8'))
  const keystoreFile = resolve(signingDir, cfg.keystoreFile)
  const appCertFile = resolve(signingDir, cfg.appCertFile)
  const profileFile = resolve(signingDir, cfg.profileFile)
  if (!existsSync(keystoreFile) || !existsSync(appCertFile) || !existsSync(profileFile)) {
    console.log(`\n[3/3] Unsigned .app ready: ${unsignedAppDist}`)
    console.log('      Waiting for release keystore / .cer / .p7b in harmony-app/signing/.')
    return
  }

  const javaCmd = existsSync(bundledJava) ? bundledJava : 'java'
  const tmpPackDir = join(distDir, '.tmp-agc-pack')
  mkdirSync(tmpPackDir, { recursive: true })
  const tmpSignedHap = join(tmpPackDir, 'entry-default.hap')
  const tmpPackedApp = join(tmpPackDir, 'orca-hm-release-unsigned.app')
  const pacJsonPath = join(appOutDir, 'pac.json')
  const signedAppDist = join(distDir, `orca-hm-v${versionName}-b${versionCode}-release-signed.app`)

  try {
    console.log('\n[3/3] Step A: Signing inner entry-default.hap with Release cert & profile...')
    runChecked(javaCmd, [
      '-jar',
      signToolJar,
      'sign-app',
      '-mode',
      'localSign',
      '-keyAlias',
      cfg.keyAlias,
      '-keyPwd',
      cfg.keyPwd,
      '-keystoreFile',
      keystoreFile,
      '-keystorePwd',
      cfg.keystorePwd,
      '-appCertFile',
      appCertFile,
      '-profileFile',
      profileFile,
      '-signAlg',
      'SHA256withECDSA',
      '-signCode',
      '1',
      '-inFile',
      join(hapOutDir, unsignedHapName),
      '-outFile',
      tmpSignedHap
    ])

    console.log('\n[3/3] Step B: Repacking signed entry-default.hap + pack.info + pac.json into .app...')
    const packArgs = [
      '-jar',
      packingToolJar,
      '--mode',
      'app',
      '--hap-path',
      tmpSignedHap,
      '--pack-info-path',
      packInfoPath,
      '--out-path',
      tmpPackedApp,
      '--force',
      'true'
    ]
    if (existsSync(pacJsonPath)) {
      packArgs.push('--pac-json-path', pacJsonPath)
    }
    runChecked(javaCmd, packArgs)

    console.log(`\n[3/3] Step C: Signing outer .app pack -> ${signedAppDist}`)
    runChecked(javaCmd, [
      '-jar',
      signToolJar,
      'sign-app',
      '-mode',
      'localSign',
      '-keyAlias',
      cfg.keyAlias,
      '-keyPwd',
      cfg.keyPwd,
      '-keystoreFile',
      keystoreFile,
      '-keystorePwd',
      cfg.keystorePwd,
      '-appCertFile',
      appCertFile,
      '-profileFile',
      profileFile,
      '-signAlg',
      'SHA256withECDSA',
      '-inFile',
      tmpPackedApp,
      '-outFile',
      signedAppDist
    ])
  } finally {
    rmSync(tmpPackDir, { recursive: true, force: true })
  }

  console.log(`\n[AGC] Official dual-signed Release .app (signed inner HAP + signed outer APP) ready:\n      ${signedAppDist}`)
}

function main() {
  if (process.argv.includes('--init-release-csr')) {
    initReleaseKeyAndCsr()
    return
  }
  buildAppPack(process.argv.includes('--skip-web'))
}

try {
  main()
} catch (err) {
  console.error('\n[build-agc-app] FAILED:', err instanceof Error ? err.message : String(err))
  process.exit(1)
}
