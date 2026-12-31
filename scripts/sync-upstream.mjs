/**
 * Syncs upstream `stablyai/orca` source into `./orca-upstream/` without committing
 * upstream files into this repository.
 *
 * Usage:
 *   node scripts/sync-upstream.mjs                         # pulls upstreamCommit pinned in harmony-version.json (fallback: main)
 *   node scripts/sync-upstream.mjs --require-pinned        # fails if harmony-version.json lacks a valid upstreamCommit (used in CI)
 *   node scripts/sync-upstream.mjs --ref main              # explicitly pulls latest main branch
 *   node scripts/sync-upstream.mjs --ref v1.4.214
 *   node scripts/sync-upstream.mjs --check-drift <old> [new] # read-only report of overridden upstream files changed in <old>..<new>
 */
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const UPSTREAM_REPO = 'https://github.com/stablyai/orca'
const UPSTREAM_API_BASE = 'https://api.github.com/repos/stablyai/orca'
const DEFAULT_REF = 'main'
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/i

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const targetDir = join(projectRoot, 'orca-upstream')
const versionFilePath = join(projectRoot, 'harmony-version.json')
const buildHarmonyWebPath = join(projectRoot, 'web-adapter/scripts/build-harmony-web.mjs')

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

  let checkDrift = null
  const driftIdx = argv.indexOf('--check-drift')
  if (driftIdx >= 0) {
    const oldRef = argv[driftIdx + 1] && !argv[driftIdx + 1].startsWith('--') ? argv[driftIdx + 1].trim() : ''
    const newRef = argv[driftIdx + 2] && !argv[driftIdx + 2].startsWith('--') ? argv[driftIdx + 2].trim() : 'HEAD'
    if (!oldRef) {
      throw new Error('--check-drift requires <oldRef> [newRef]')
    }
    checkDrift = { oldRef, newRef }
  }
  return { explicitRef, requirePinned, checkDrift }
}

/**
 * Extracts override mappings directly from `web-adapter/scripts/build-harmony-web.mjs`
 * without executing its top-level esbuild import (works even before pnpm install).
 */
function extractOverridesFromBuildScript() {
  if (!existsSync(buildHarmonyWebPath)) {
    return []
  }
  const src = readFileSync(buildHarmonyWebPath, 'utf8')
  const extractMapBlock = (name) => {
    const re = new RegExp(`export const ${name} = new Map\\(\\[([\\s\\S]*?)\\]\\)`)
    const m = src.match(re)
    if (!m) return []
    const entries = []
    const pairRe = /\[\s*'([^']+)'\s*,\s*resolve\([^,]+,\s*'([^']+)'\)\s*\]/g
    for (const pm of m[1].matchAll(pairRe)) {
      entries.push({ key: pm[1], shim: pm[2] })
    }
    return entries
  }
  const out = []
  for (const { key, shim } of extractMapBlock('HARMONY_SOURCE_OVERRIDES')) {
    out.push({ kind: 'source', key, upstreamPrefix: `mobile/${key}`, shim, shimName: basename(shim) })
  }
  for (const { key, shim } of extractMapBlock('HARMONY_ROUTE_OVERRIDES')) {
    const routeRel = key.replace(/^\.\//, '')
    out.push({ kind: 'route', key, upstreamPrefix: `mobile/app/${routeRel}`, shim, shimName: basename(shim) })
  }
  for (const { key, shim } of extractMapBlock('HARMONY_UPSTREAM_SHARED_OVERRIDES')) {
    out.push({ kind: 'shared', key, upstreamPrefix: key, shim, shimName: basename(shim) })
  }
  return out
}

function matchOverrideForUpstreamPath(filePath, overrides) {
  const norm = filePath.replace(/\\/g, '/')
  for (const entry of overrides) {
    if (entry.kind === 'route') {
      if (norm === entry.upstreamPrefix) return entry
      continue
    }
    const stripped = norm.replace(/(\.web)?\.(tsx?|jsx?)$/, '')
    if (stripped === entry.upstreamPrefix) {
      return entry
    }
  }
  return null
}

function hasLocalCommit(cwd, ref) {
  const res = spawnSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd, stdio: 'ignore' })
  return res.status === 0
}

function resolveRefForApi(ref) {
  if (ref === 'HEAD') {
    const head = existsSync(join(targetDir, '.git')) ? getGitHead(targetDir) : readPinnedUpstreamCommit()
    return head || ref
  }
  return ref
}

async function fetchChangedFilesBetweenRefs(oldRef, newRef) {
  // Prefer local git diff when both commits exist in orca-upstream/.git.
  if (hasCommand('git') && existsSync(join(targetDir, '.git')) && hasLocalCommit(targetDir, oldRef) && hasLocalCommit(targetDir, newRef)) {
    const numRes = spawnSync('git', ['diff', '--numstat', `${oldRef}..${newRef}`], {
      cwd: targetDir,
      encoding: 'utf8'
    })
    const statusRes = spawnSync('git', ['diff', '--name-status', `${oldRef}..${newRef}`], {
      cwd: targetDir,
      encoding: 'utf8'
    })
    if (numRes.status === 0 && statusRes.status === 0) {
      const statsMap = new Map()
      for (const line of String(numRes.stdout || '').split(/\r?\n/)) {
        if (!line) continue
        const parts = line.split('\t')
        if (parts.length >= 3) {
          statsMap.set(parts[parts.length - 1], { additions: parts[0], deletions: parts[1] })
        }
      }
      const files = []
      for (const line of String(statusRes.stdout || '').split(/\r?\n/)) {
        if (!line) continue
        const parts = line.split('\t')
        const status = parts[0] || 'M'
        const filePath = parts[parts.length - 1]
        const stat = statsMap.get(filePath) ?? { additions: '?', deletions: '?' }
        files.push({ status, path: filePath, additions: stat.additions, deletions: stat.deletions })
        if (parts.length >= 3) {
          // Also inspect previous path on renames so deleted/moved overridden files are flagged.
          files.push({ status: 'R-from', path: parts[1], additions: '0', deletions: '0' })
        }
      }
      return { source: 'git-diff', oldResolved: oldRef, newResolved: newRef, files }
    }
  }

  // Fallback for shallow clones: read-only GitHub Compare API (never mutates orca-upstream/).
  const apiOld = resolveRefForApi(oldRef)
  const apiNew = resolveRefForApi(newRef)
  const url = `${UPSTREAM_API_BASE}/compare/${encodeURIComponent(apiOld)}...${encodeURIComponent(apiNew)}`
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'orca-harmony-sync-upstream' }
  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  }
  const res = await fetch(url, { headers })
  if (!res.ok) {
    throw new Error(`Failed to compare ${apiOld}...${apiNew} via GitHub API (HTTP ${res.status})`)
  }
  const data = await res.json()
  const files = []
  for (const f of data.files ?? []) {
    const statusMap = { added: 'A', modified: 'M', removed: 'D', renamed: 'R' }
    files.push({
      status: statusMap[f.status] ?? f.status ?? 'M',
      path: f.filename,
      additions: String(f.additions ?? 0),
      deletions: String(f.deletions ?? 0)
    })
    if (f.previous_filename) {
      files.push({
        status: 'R-from',
        path: f.previous_filename,
        additions: '0',
        deletions: '0'
      })
    }
  }
  return { source: 'github-compare-api', oldResolved: apiOld, newResolved: apiNew, files }
}

async function reportOverriddenDrift(oldRef, newRef) {
  const overrides = extractOverridesFromBuildScript()
  const { source, oldResolved, newResolved, files } = await fetchChangedFilesBetweenRefs(oldRef, newRef)
  const hits = []
  for (const file of files) {
    const match = matchOverrideForUpstreamPath(file.path, overrides)
    if (match) {
      hits.push({ file, match })
    }
  }
  console.log(
    `\n[sync-upstream] Override drift check (${oldResolved.slice(0, 8)}..${newResolved.slice(0, 8)}, via ${source}, ${files.length} changed upstream files, ${overrides.length} active overrides):`
  )
  if (hits.length === 0) {
    console.log('  OK: 0 overridden upstream files were modified in this range.')
    return hits
  }
  console.warn(`  WARN: ${hits.length} change(s) hit overridden upstream file(s)!`)
  for (const { file, match } of hits) {
    console.warn(
      `    [${file.status}] (+${file.additions}/-${file.deletions}) ${file.path}  -->  web-adapter/${match.shim}`
    )
  }
  console.warn(
    '  Action: Review each hit above — prefer deleting obsolete shims to return to upstream native, or realign Props signatures (verified by tsc --noEmit).'
  )
  return hits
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
  const args = parseArgs(process.argv.slice(2))
  if (args.checkDrift) {
    await reportOverriddenDrift(args.checkDrift.oldRef, args.checkDrift.newRef)
    return
  }

  const { ref, source } = resolveTargetRef(args)
  console.log(`[sync-upstream] Target: ${targetDir} (ref: ${ref}, source: ${source})`)
  const previousHead =
    hasCommand('git') && existsSync(join(targetDir, '.git')) ? getGitHead(targetDir) : null

  if (hasCommand('git')) {
    if (existsSync(join(targetDir, '.git'))) {
      const currentHead = previousHead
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
    const actualHead = getGitHead(targetDir)
    if (isCommitSha(ref)) {
      if (!actualHead || actualHead.toLowerCase() !== ref.toLowerCase()) {
        throw new Error(`Expected upstream HEAD ${ref}, got ${actualHead || 'unknown'}`)
      }
    }
    if (previousHead && actualHead && previousHead.toLowerCase() !== actualHead.toLowerCase()) {
      try {
        await reportOverriddenDrift(previousHead, actualHead)
      } catch (driftErr) {
        console.warn('[sync-upstream] Drift check skipped:', driftErr.message)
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
