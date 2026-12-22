/**
 * Generates bilingual (Chinese + English) GitHub Release notes for Orca HarmonyOS NEXT.
 *
 * Resolution order for the "What's Changed" section:
 *   1. Matching version section in `CHANGELOG.md` (e.g. `## v0.0.81-hm.2`).
 *      For the rolling `latest` release, looks up `v<upstreamVersion>-hm.<harmonyRevision>`
 *      from `harmony-version.json`.
 *   2. Automatic fallback to `git log <prevTag>..HEAD` when no matching section is found.
 *
 * Usage:
 *   node scripts/generate-release-notes.mjs \
 *     --tag v0.0.81-hm.2 \
 *     --version-name 0.0.81.2 \
 *     --version-code 8102 \
 *     --hap-name orca-harmony-v0.0.81-hm.2-b8102-unsigned.hap \
 *     --sha256 <hex> \
 *     --short-sha 05d6606 \
 *     [--prev-tag v0.0.81-hm.1] \
 *     [--repo Gelis826/orca-harmony] \
 *     [--rolling] \
 *     [--out /tmp/release-notes.md]
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) {
      out[key] = true
    } else {
      out[key] = next
      i++
    }
  }
  return out
}

function readHarmonyVersion() {
  const p = join(projectRoot, 'harmony-version.json')
  if (!existsSync(p)) {
    return { upstreamVersion: '0.0.81', harmonyRevision: 1 }
  }
  return JSON.parse(readFileSync(p, 'utf8'))
}

function extractChangelogSection(changelogText, headingTag) {
  const normalized = changelogText.replace(/\r\n/g, '\n')
  const escaped = headingTag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const startRe = new RegExp(`^##\\s+${escaped}(?:\\s|$).*$`, 'm')
  const match = startRe.exec(normalized)
  if (!match) return null

  const afterHeader = normalized.slice(match.index + match[0].length)
  const nextSectionRe = /^##\s+/m
  const nextMatch = nextSectionRe.exec(afterHeader)
  let body = nextMatch ? afterHeader.slice(0, nextMatch.index) : afterHeader
  body = body.replace(/\n---\s*$/m, '').trim()
  return body.length > 0 ? body : null
}

function detectPreviousTag(currentTag) {
  try {
    const raw = execFileSync('git', ['tag', '--list', 'v*', '--sort=-creatordate'], {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const tags = raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    return tags.find((t) => t !== currentTag) || null
  } catch {
    return null
  }
}

function getFallbackCommits(prevTag) {
  try {
    const range = prevTag ? `${prevTag}..HEAD` : '-n 10'
    const args = prevTag
      ? ['log', range, '--pretty=format:- %s (`%h`)']
      : ['log', '-n', '10', '--pretty=format:- %s (`%h`)']
    const raw = execFileSync('git', args, {
      cwd: projectRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim()
    return raw || null
  } catch {
    return null
  }
}

export function buildReleaseNotes(opts) {
  const hmVer = readHarmonyVersion()
  const canonicalTag = `v${hmVer.upstreamVersion}-hm.${hmVer.harmonyRevision}`
  const targetTag = opts.tag || canonicalTag
  const isRolling = Boolean(opts.rolling || targetTag === 'latest')
  const lookupTag = isRolling ? canonicalTag : targetTag
  const tagMatch = /^v(\d+\.\d+\.\d+)-hm\.(\d+)$/.exec(lookupTag)
  const upstreamVersion = opts.upstreamVersion || (tagMatch ? tagMatch[1] : hmVer.upstreamVersion)
  const harmonyRevision = opts.harmonyRevision || (tagMatch ? Number(tagMatch[2]) : hmVer.harmonyRevision)
  const versionName = opts.versionName || `${upstreamVersion}.${harmonyRevision}`
  const versionCode = opts.versionCode || ''
  const hapName = opts.hapName || `orca-harmony-${lookupTag}-unsigned.hap`
  const sha256 = opts.sha256 || ''
  const shortSha = opts.shortSha || ''
  const repo = opts.repo || 'Gelis826/orca-harmony'
  const prevTag = opts.prevTag === 'none' ? null : opts.prevTag || detectPreviousTag(lookupTag)

  const changelogPath = join(projectRoot, 'CHANGELOG.md')
  const changelogSection = existsSync(changelogPath)
    ? extractChangelogSection(readFileSync(changelogPath, 'utf8'), lookupTag)
    : null

  const headerLine = isRolling
    ? `## Orca HarmonyOS NEXT v${versionName} (Build ${versionCode}${shortSha ? ` · \`${shortSha}\`` : ''} · Latest)`
    : `## Orca HarmonyOS NEXT ${targetTag} (Build ${versionCode}${shortSha ? ` · \`${shortSha}\`` : ''})`

  const lines = [
    headerLine,
    '',
    `> 鸿蒙 NEXT（HarmonyOS 6.0.2 / API 22+）社区构建版，零侵入同步跟踪官方 [\`stablyai/orca\`](https://github.com/stablyai/orca) Mobile \`v${upstreamVersion}\`（鸿蒙修订版 \`hm.${harmonyRevision}\`，完整打包全部 42+ 路由，零受限 ACL 权限）。  `,
    `> Unofficial HarmonyOS NEXT (6.0.2 / API 22+) build tracking official [\`stablyai/orca\`](https://github.com/stablyai/orca) Mobile \`v${upstreamVersion}\` (HarmonyOS revision \`hm.${harmonyRevision}\`, all 42+ routes bundled, zero upstream edits, zero restricted ACL permissions).`,
    ''
  ]

  if (changelogSection) {
    lines.push(changelogSection, '')
  } else {
    const commits = getFallbackCommits(prevTag)
    lines.push('### 更新内容 / What\'s Changed', '')
    if (commits) {
      lines.push(commits, '')
    } else {
      lines.push(
        '- 同步鸿蒙适配层与原生壳更新 / HarmonyOS adapter and native shell maintenance release.',
        ''
      )
    }
  }

  lines.push('### 构建产物 / Artifacts', '')
  lines.push(`- **安装包 / Package**: \`${hapName}\`${opts.sizeMb ? ` (${opts.sizeMb} MB)` : ''}`)
  lines.push(`- **版本 / Version**: \`${versionName}\` (\`versionCode: ${versionCode}\`)`)
  if (sha256) {
    lines.push(`- **SHA-256**: \`${sha256}\``)
  }
  lines.push('')

  lines.push('### 安装说明 / Install on HarmonyOS NEXT', '')
  lines.push(
    '- **中文**：下载下方未签名 `.hap` 文件后，使用个人华为开发者账号通过 DevEco Studio 或社区重签工具（如 `HapSign` / `auto-installer`）重签并安装至开启开发者模式的鸿蒙设备。'
  )
  lines.push(
    '- **English**: Download the unsigned `.hap` asset below and re-sign/install it with your personal Huawei developer account using DevEco Studio or community re-signing tools (e.g. `HapSign` / `auto-installer`).'
  )

  if (prevTag && prevTag !== lookupTag) {
    const compareRight = isRolling ? 'latest' : targetTag
    lines.push(
      '',
      `**Full Changelog / 完整变更对比**: https://github.com/${repo}/compare/${prevTag}...${compareRight}`
    )
  }

  return `${lines.join('\n')}\n`
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const args = parseArgs(process.argv.slice(2))
  const md = buildReleaseNotes({
    tag: args.tag,
    rolling: Boolean(args.rolling),
    versionName: args['version-name'],
    versionCode: args['version-code'],
    hapName: args['hap-name'],
    sha256: args.sha256,
    shortSha: args['short-sha'],
    sizeMb: args['size-mb'],
    prevTag: args['prev-tag'],
    repo: args.repo
  })
  if (args.out) {
    writeFileSync(args.out, md, 'utf8')
  } else {
    process.stdout.write(md)
  }
}
