#!/usr/bin/env node
/**
 * Device-channel deploy for Mate80 — the phone is USB-attached to the y7000
 * laptop and is reached through an ssh relay (D-4 iron rule: scp alone does
 * NOT reach the phone; the HAP must land on y7000 first, then hdc installs).
 *
 * Fork adaptation · 2026-12-30 build-chain solidification (work
 * package #2). Complements scripts/deploy-harmony.mjs (build+sign+local hdc):
 * this script owns the *device channel* only — it expects an already signed
 * HAP (or builds nothing) and drives the relay end-to-end.
 *
 * Usage:
 *   node scripts/deploy-mate80.mjs                    # install dist/orca-hm-release-signed.hap
 *   node scripts/deploy-mate80.mjs --mode debug       # install dist/orca-hm-debug-signed.hap
 *   node scripts/deploy-mate80.mjs --hap <path>       # install an explicit HAP
 *   node scripts/deploy-mate80.mjs --restore-b1       # restore historical-line B1 client HAP
 *   node scripts/deploy-mate80.mjs --no-launch        # install only, skip aa start/verify
 *   node scripts/deploy-mate80.mjs --no-screenshot    # skip snapshot_display capture
 *
 * Pipeline (each step exits non-zero on failure):
 *   [1/5] device presence check   (ssh y7000 -> hdc list targets)
 *   [2/5] transfer + md5 parity   (scp -> remote md5sum == local crypto md5)
 *   [3/5] install                 (remote hdc install -r)
 *   [4/5] launch + FOREGROUND     (aa force-stop/start -> aa dump state check, retried)
 *   [5/5] screenshot evidence     (snapshot_display -> file recv -> /tmp, optional)
 *
 * Overrides (env): ORCA_HM_MATE80_SSH_HOST (default "y7000") ·
 *   ORCA_HM_MATE80_HDC (default /opt/harmony/command-line-tools/sdk/default/
 *   openharmony/toolchains/hdc) · ORCA_HM_MATE80_TARGET (default
 *   5MT0226210003652) · ORCA_HM_BUNDLE (default ai.assistant.orca).
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')

const SSH_HOST = process.env.ORCA_HM_MATE80_SSH_HOST || 'y7000'
const HDC =
  process.env.ORCA_HM_MATE80_HDC ||
  '/opt/harmony/command-line-tools/sdk/default/openharmony/toolchains/hdc'
const TARGET = process.env.ORCA_HM_MATE80_TARGET || '5MT0226210003652'
const BUNDLE = process.env.ORCA_HM_BUNDLE || 'ai.assistant.orca'
const ABILITY = 'EntryAbility'
const B1_CLIENT_HAP =
  'orca-harmony-client/entry/build/default/outputs/default/entry-default-signed.hap'

function parseArgs(argv) {
  let mode = 'release'
  const modeIdx = argv.indexOf('--mode')
  if (modeIdx >= 0 && argv[modeIdx + 1]) {
    mode = argv[modeIdx + 1]
  }
  let hap = ''
  const hapIdx = argv.indexOf('--hap')
  if (hapIdx >= 0 && argv[hapIdx + 1]) {
    hap = argv[hapIdx + 1]
  }
  return {
    mode,
    hap,
    restoreB1: argv.includes('--restore-b1'),
    noLaunch: argv.includes('--no-launch'),
    noScreenshot: argv.includes('--no-screenshot')
  }
}

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, { encoding: 'utf8', timeout: 300_000, ...options })
  if (res.error) {
    throw new Error(`${cmd} ${args.join(' ')}: ${res.error.message}`)
  }
  return res
}

function ssh(remoteCmd, options = {}) {
  const res = run('ssh', ['-o', 'ConnectTimeout=10', SSH_HOST, remoteCmd], options)
  const out = `${res.stdout || ''}${res.stderr || ''}`
  if (res.status !== 0) {
    throw new Error(`ssh ${SSH_HOST} failed (exit ${res.status}): ${out.trim().slice(0, 400)}`)
  }
  return out
}

function remoteHdc(hdcArgs) {
  return ssh(`${HDC} -t ${TARGET} ${hdcArgs}`)
}

function md5Local(filePath) {
  return createHash('md5').update(readFileSync(filePath)).digest('hex')
}

function fail(step, message) {
  console.error(`\n[deploy-mate80] FAILED at ${step}: ${message}`)
  process.exit(1)
}

function main() {
  const opts = parseArgs(process.argv.slice(2))

  // Resolve HAP source.
  let hapPath
  if (opts.restoreB1) {
    hapPath = B1_CLIENT_HAP
  } else if (opts.hap) {
    hapPath = resolve(opts.hap)
  } else {
    hapPath = join(projectRoot, 'dist', `orca-hm-${opts.mode}-signed.hap`)
  }
  if (!existsSync(hapPath)) {
    fail('resolve', `HAP not found: ${hapPath} (run scripts/deploy-harmony.mjs first, or pass --hap)`)
  }
  const hapName = basename(hapPath)
  const localMd5 = md5Local(hapPath)
  const localSize = statSync(hapPath).size
  console.log(`[deploy-mate80] HAP = ${hapPath} (${(localSize / 1024 / 1024).toFixed(2)} MB · md5 ${localMd5.slice(0, 8)}…)`)
  if (opts.restoreB1) {
    console.log('[deploy-mate80] --restore-b1: installing historical-line B1 client (same bundleName — replaces current app)')
  }

  // [1/5] Device presence (relay side).
  console.log(`\n[1/5] Checking device via ssh ${SSH_HOST} -> hdc list targets ...`)
  let targetsOut
  try {
    targetsOut = ssh(`${HDC} list targets`)
  } catch (err) {
    fail('1/5 device-presence', `${err.message}`)
  }
  const targets = (targetsOut || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && line !== '[Empty]')
  if (!targets.includes(TARGET)) {
    fail(
      '1/5 device-presence',
      `target ${TARGET} not visible on relay (saw: ${targets.join(', ') || '[Empty]'}). ` +
        'Re-attach Mate80 to y7000 USB and confirm USB debugging, or override ORCA_HM_MATE80_TARGET.'
    )
  }
  console.log(`[1/5] Device OK: ${targets.join(', ')}`)

  // [2/5] Transfer + md5 parity (D-4: both ends must match).
  const remotePath = `/tmp/${hapName}`
  console.log(`[2/5] scp -> ${SSH_HOST}:${remotePath} ...`)
  const scp = run('scp', ['-o', 'ConnectTimeout=10', hapPath, `${SSH_HOST}:${remotePath}`])
  if (scp.status !== 0) {
    fail('2/5 transfer', `scp failed (exit ${scp.status}): ${(scp.stderr || '').trim().slice(0, 300)}`)
  }
  let remoteMd5 = ''
  try {
    const mdOut = ssh(`md5sum ${remotePath}`)
    remoteMd5 = (mdOut.match(/^([a-f0-9]{32})/) || [])[1] || ''
  } catch (err) {
    fail('2/5 transfer', `remote md5sum failed: ${err.message}`)
  }
  if (remoteMd5 !== localMd5) {
    fail('2/5 transfer', `md5 parity broken: local ${localMd5} != remote ${remoteMd5 || '<unreadable>'}`)
  }
  console.log(`[2/5] Transfer OK · md5 parity MATCH (${localMd5.slice(0, 8)}…)`)

  // [3/5] Install.
  console.log(`[3/5] hdc install -r ...`)
  let installOut
  try {
    installOut = remoteHdc(`install -r ${remotePath}`)
  } catch (err) {
    fail('3/5 install', err.message)
  }
  const installText = `${installOut}`
  if (/fail|error/i.test(installText)) {
    fail('3/5 install', `install reported failure: ${installText.trim().slice(0, 400)}`)
  }
  console.log(`[3/5] Install OK: ${installText.trim().slice(0, 200) || '(no output)'}`)

  if (opts.noLaunch) {
    console.log('[4/5] Skipped (--no-launch). [5/5] Skipped.')
    console.log('\n[deploy-mate80] Pipeline finished successfully (install-only).')
    return
  }

  // [4/5] Launch + FOREGROUND verification (retried: cold start can lag).
  console.log(`[4/5] Restarting ${BUNDLE} ...`)
  try {
    remoteHdc(`shell aa force-stop ${BUNDLE}`)
    const startOut = remoteHdc(`shell aa start -a ${ABILITY} -b ${BUNDLE}`)
    if (!/success/i.test(startOut)) {
      console.log(`[4/5] WARNING: aa start output unexpected: ${startOut.trim().slice(0, 200)}`)
    }
  } catch (err) {
    fail('4/5 launch', err.message)
  }
  let foreground = false
  for (let attempt = 1; attempt <= 5 && !foreground; attempt += 1) {
    try {
      const dumpOut = remoteHdc('shell aa dump -a')
      foreground = new RegExp(`${BUNDLE.replace(/\./g, '\\.')}[^\\n]*#FOREGROUND`, 'i').test(dumpOut)
    } catch {
      // transient ssh/hdc hiccup; retry below
    }
    if (!foreground) {
      spawnSync('sleep', ['2'])
    }
  }
  if (!foreground) {
    fail('4/5 launch', `${BUNDLE} never reached #FOREGROUND within 5 attempts (check: hdc shell aa dump -a)` )
  }
  console.log('[4/5] Launch OK: state #FOREGROUND verified')

  // [5/5] Screenshot evidence (optional). The file lives on the PHONE, so the
  // pull is two hops: relay hdc file recv (phone -> y7000 /tmp) then scp back.
  if (opts.noScreenshot) {
    console.log('[5/5] Skipped (--no-screenshot).')
  } else {
    const shotName = `orca-hm-${Date.now()}.jpeg`
    const shotPhone = `/data/local/tmp/${shotName}`
    const shotRelay = `/tmp/${shotName}`
    const shotLocal = join('/tmp', shotName)
    try {
      remoteHdc(`shell snapshot_display -f ${shotPhone}`)
      ssh(`${HDC} -t ${TARGET} file recv ${shotPhone} ${shotRelay}`)
      const pull = run('scp', ['-o', 'ConnectTimeout=10', `${SSH_HOST}:${shotRelay}`, shotLocal])
      ssh(`rm -f ${shotRelay} ${shotPhone}`)
      if (pull.status === 0 && existsSync(shotLocal)) {
        console.log(`[5/5] Screenshot saved: ${shotLocal} (${(statSync(shotLocal).size / 1024).toFixed(0)} KB)`)
      } else {
        console.log(`[5/5] WARNING: screenshot pull failed (non-blocking): ${shotPhone}`)
      }
    } catch (err) {
      console.log(`[5/5] WARNING: screenshot capture failed (non-blocking): ${err.message.slice(0, 200)}`)
    }
  }

  console.log('\n[deploy-mate80] Pipeline finished successfully.')
}

try {
  main()
} catch (err) {
  console.error('\n[deploy-mate80] FAILED:', err instanceof Error ? err.message : String(err))
  process.exit(1)
}