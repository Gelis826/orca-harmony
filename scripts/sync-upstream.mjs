/**
 * Syncs upstream `stablyai/orca` source into `./orca-upstream/` without committing
 * upstream files into this repository.
 *
 * Usage:
 *   node scripts/sync-upstream.mjs                   # pulls upstreamCommit pinned in harmony-version.json (fallback: main)
 *   node scripts/sync-upstream.mjs --require-pinned  # fails if harmony-version.json lacks a valid upstreamCommit (used in CI)
 *   node scripts/sync-upstream.mjs --ref main        # explicitly pulls latest main branch
 *   node scripts/sync-upstream.mjs --ref v1.4.214
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const UPSTREAM_REPO = 'https://github.com/stablyai/orca'
const DEFAULT_REF = 'main'
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const targetDir = join(projectRoot, 'orca-upstream')
const versionFilePath = join(projectRoot, 'harmony-version.json')

function isCommitSha(ref) {
  return COMMIT_SHA_RE.test(String(ref || '').trim())
}

function readPinnedUpstreamCommit() {
  if (!existsSync(versionFilePath)) {
    return null
  }
  const parsed = JSON.parse(readFileSync(versionFilePath, 'utf8'))
  const commit = typeof parsed?.upstreamCommit === 'string' ? parsed.upstreamCommit.trim() : ''
  return commit || null
}

function parseArgs(argv) {
  let explicitRef = null
  const idx = argv.indexOf('--ref')
  if (idx >= 0 && argv[idx + 1]) {
    explicitRef = argv[idx + 1].trim()
  } else {
    const inline = argv.find((arg) => arg.startsWith('--ref='))
    if (inline) {
      explicitRef = inline.slice('--ref='.length).trim()
    }
  }
  const requirePinned = argv.includes('--require-pinned')
  return { explicitRef, requirePinned }
}

function resolveTargetRef({ explicitRef, requirePinned }) {
  if (explicitRef) {
    return { ref: explicitRef, source: '--ref' }
  }
  const pinned = readPinnedUpstreamCommit()
  if (pinned) {
    if (!isCommitSha(pinned)) {
      throw new Error(
        `Invalid upstreamCommit "${pinned}" in harmony-version.json; expected a 40-character git commit SHA`
      )
    }
    return { ref: pinned, source: 'harmony-version.json' }
  }
  if (requirePinned) {
    throw new Error(
      'Missing upstreamCommit in harmony-version.json; --require-pinned forbids floating to main'
    )
  }
  return { ref: DEFAULT_REF, source: 'default' }
}

function hasCommand(cmd) {
  const res = spawnSync(cmd, ['--version'], { stdio: 'ignore' })
  return res.status === 0
}

function getGitHead(cwd) {
  const res = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' })
  if (res.status !== 0) return null
  const sha = String(res.stdout || '').trim()
  return isCommitSha(sha) ? sha : null
}

function runChecked(cmd, args, cwd = projectRoot) {
  const res = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`)
  }
}

async function downloadTarballFallback(ref) {
  const isTagOrBranch = !isCommitSha(ref)
  const urls = isTagOrBranch
    ? [
        `${UPSTREAM_REPO}/archive/refs/tags/${encodeURIComponent(ref)}.tar.gz`,
        `${UPSTREAM_REPO}/archive/refs/heads/${encodeURIComponent(ref)}.tar.gz`
      ]
    : [`${UPSTREAM_REPO}/archive/${encodeURIComponent(ref)}.tar.gz`]

  let response = null
  let usedUrl = ''
  for (const url of urls) {
    const res = await fetch(url, { redirect: 'follow' })
    if (res.ok) {
      response = res
      usedUrl = url
      break
    }
  }
  if (!response) {
    throw new Error(`Failed to download upstream archive for ref "${ref}" from ${UPSTREAM_REPO}`)
  }

  console.log(`[sync-upstream] Downloading ${usedUrl} ...`)
  const tmpDir = join(projectRoot, '.tmp-upstream-sync')
  await rm(tmpDir, { recursive: true, force: true })
  await mkdir(tmpDir, { recursive: true })

  try {
    const archivePath = join(tmpDir, 'orca.tar.gz')
    const bytes = new Uint8Array(await response.arrayBuffer())
    await writeFile(archivePath, bytes)

    const tarCmd = process.platform === 'win32' ? 'tar.exe' : 'tar'
    runChecked(tarCmd, ['-xzf', archivePath, '-C', tmpDir])

    const entries = await readdir(tmpDir, { withFileTypes: true })
    const extracted = entries.find((e) => e.isDirectory())
    if (!extracted) {
      throw new Error('Archive extracted no root directory')
    }

    await rm(targetDir, { recursive: true, force: true })
    await rename(join(tmpDir, extracted.name), targetDir)
  } finally {
    await rm(tmpDir, { recursive: true, force: true })
  }
}

async function main() {
  const { ref, source } = resolveTargetRef(parseArgs(process.argv.slice(2)))
  console.log(`[sync-upstream] Target: ${targetDir} (ref: ${ref}, source: ${source})`)

  if (hasCommand('git')) {
    if (existsSync(join(targetDir, '.git'))) {
      const currentHead = getGitHead(targetDir)
      if (isCommitSha(ref) && currentHead && currentHead.toLowerCase() === ref.toLowerCase()) {
        console.log(`[sync-upstream] Already at pinned commit ${currentHead}; skipping fetch.`)
      } else {
        console.log('[sync-upstream] Updating existing git clone...')
        runChecked('git', ['fetch', '--depth', '1', 'origin', ref], targetDir)
        runChecked('git', ['checkout', '--force', 'FETCH_HEAD'], targetDir)
      }
    } else {
      await rm(targetDir, { recursive: true, force: true })
      if (isCommitSha(ref)) {
        console.log(`[sync-upstream] Shallow fetching pinned commit ${ref} via git...`)
        await mkdir(targetDir, { recursive: true })
        runChecked('git', ['init'], targetDir)
        runChecked('git', ['remote', 'add', 'origin', `${UPSTREAM_REPO}.git`], targetDir)
        runChecked('git', ['fetch', '--depth', '1', 'origin', ref], targetDir)
        runChecked('git', ['checkout', '--force', 'FETCH_HEAD'], targetDir)
      } else {
        console.log('[sync-upstream] Shallow cloning upstream via git...')
        runChecked('git', ['clone', '--depth', '1', '--branch', ref, `${UPSTREAM_REPO}.git`, targetDir])
      }
    }
    if (isCommitSha(ref)) {
      const actualHead = getGitHead(targetDir)
      if (!actualHead || actualHead.toLowerCase() !== ref.toLowerCase()) {
        throw new Error(`Expected upstream HEAD ${ref}, got ${actualHead || 'unknown'}`)
      }
    }
  } else {
    console.log('[sync-upstream] git not found in PATH; using tarball download fallback...')
    await downloadTarballFallback(ref)
  }

  console.log('\n[sync-upstream] Done! Next steps:')
  console.log('  1. pnpm -C orca-upstream/mobile install --frozen-lockfile')
  console.log('  2. pnpm -C web-adapter run verify')
}

main().catch((err) => {
  console.error('[sync-upstream] FAILED:', err.message)
  process.exit(1)
})
