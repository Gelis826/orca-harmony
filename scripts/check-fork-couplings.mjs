#!/usr/bin/env node
/**
 * Fork coupling probe — 自有代码 ↔ 上游面耦合点探针（FORK-BOUNDARIES.md §二台账的自动化闸门）
 *
 * 背景：本仓 = stablyai/orca 的零侵入跟踪 fork。自有代码（web-adapter/ + harmony-app/）
 * 对上游面（orca-upstream/mobile/）的耦合点共四类，上游重命名/移动/删除模块时这些点会断：
 *   ① HARMONY_SOURCE_OVERRIDES（web-adapter/scripts/build-harmony-web.mjs）——上游 src/<模块> → 我方 harmony-* shim
 *   ② HARMONY_ROUTE_OVERRIDES（同上）——上游 app/<路由> → 我方路由 shim
 *   ③ @orca-upstream-* 别名映射（build-harmony-web.mjs alias 表）——别名 → 上游具体模块路径
 *   ④ web-adapter/src 相对直 import（'../../orca-upstream/mobile/...'）——直连上游模块
 * 本探针在不动构建的前提下核对四类耦合点对当前 orca-upstream/ 状态全部可解析。
 *
 * 用法：
 *   node scripts/check-fork-couplings.mjs          # orca-upstream/ 缺席时优雅 SKIP（exit 0）
 * 判据：任一耦合点解析失败 = exit 1（列出明细：上游件疑似重命名/移动/删除，或我方 shim 缺失）。
 * 接入：deploy-harmony.mjs [1/4] 首子步自动跑（构建前拦截 · 诊断先于构建红）。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve, dirname, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const scriptDir = fileURLToPath(new URL('.', import.meta.url))
const projectRoot = resolve(scriptDir, '..')
const upstreamMobileDir = join(projectRoot, 'orca-upstream', 'mobile')
const adapterDir = join(projectRoot, 'web-adapter')
const adapterSrcDir = join(adapterDir, 'src')
const buildScriptPath = join(adapterDir, 'scripts', 'build-harmony-web.mjs')

const MODULE_EXTS = ['', '.ts', '.tsx', '.web.ts', '.web.tsx', '.js', '.jsx', '.d.ts']
const INDEX_FILES = ['index.ts', 'index.tsx', 'index.js', 'index.jsx']

function resolveModule(baseNoExt) {
  for (const ext of MODULE_EXTS) {
    const candidate = baseNoExt + ext
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  for (const idx of INDEX_FILES) {
    const candidate = join(baseNoExt, idx)
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

function walkTsFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === '__tests__') continue
      walkTsFiles(full, out)
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

const fails = []

// ---------- 前置：vendor checkout 在位 ----------
if (!existsSync(upstreamMobileDir)) {
  console.log(
    '[check-fork-couplings] SKIP: orca-upstream/ 未在位（未同步）——先跑 node scripts/sync-upstream.mjs'
  )
  process.exit(0)
}

// ---------- ①② override 双 map（动态 import · build 脚本 main 有 argv 守卫） ----------
let srcOverrides = new Map()
let routeOverrides = new Map()
try {
  const mod = await import(pathToFileURL(buildScriptPath).href)
  srcOverrides = mod.HARMONY_SOURCE_OVERRIDES ?? new Map()
  routeOverrides = mod.HARMONY_ROUTE_OVERRIDES ?? new Map()
} catch (error) {
  fails.push(`build-harmony-web.mjs 动态 import 失败（override map 不可读）: ${error?.message ?? error}`)
}

for (const [key, shimPath] of srcOverrides) {
  const target = resolveModule(join(upstreamMobileDir, key))
  if (!target) {
    fails.push(`SOURCE override '${key}' → 上游模块缺失（orca-upstream/mobile/${key}.* 不存在 · 疑似上游重命名/移动/删除）`)
  }
  if (!existsSync(shimPath)) {
    fails.push(`SOURCE override '${key}' → 我方 shim 缺失: ${relative(projectRoot, shimPath)}`)
  }
}

for (const [key, shimPath] of routeOverrides) {
  const rel = key.replace(/^\.\//, '').replace(/\.(ts|tsx|js|jsx)$/, '')
  const target = resolveModule(join(upstreamMobileDir, 'app', rel))
  if (!target) {
    fails.push(`ROUTE override '${key}' → 上游路由缺失（orca-upstream/mobile/app/${rel}.* 不存在）`)
  }
  if (!existsSync(shimPath)) {
    fails.push(`ROUTE override '${key}' → 我方 shim 缺失: ${relative(projectRoot, shimPath)}`)
  }
}

// ---------- ③ @orca-upstream-* 别名映射（build 脚本文本提取静态 alias 表） ----------
const buildScriptText = existsSync(buildScriptPath) ? readFileSync(buildScriptPath, 'utf8') : ''
const aliasPattern = /'(@orca-upstream-[a-z0-9-]+)':\s*resolve\(\s*mobileDir,\s*'([^']+)'/g
let aliasCount = 0
for (const match of buildScriptText.matchAll(aliasPattern)) {
  aliasCount += 1
  const [, alias, relTarget] = match
  if (!resolveModule(join(upstreamMobileDir, relTarget))) {
    fails.push(`ALIAS '${alias}' → 上游目标缺失（orca-upstream/mobile/${relTarget}.* 不存在）`)
  }
}

// ---------- ④ web-adapter/src 相对直 import 面（排除 __tests__ · 测试件断言面随构建走） ----------
const importPattern = /from\s+'((?:\.\.\/)+orca-upstream\/[^']+)'/g
let directImports = 0
const directImportFiles = new Set()
for (const file of walkTsFiles(adapterSrcDir)) {
  const text = readFileSync(file, 'utf8')
  for (const match of text.matchAll(importPattern)) {
    directImports += 1
    directImportFiles.add(relative(projectRoot, file))
    const spec = match[1]
    const baseNoExt = resolve(dirname(file), spec).replace(/\.(ts|tsx|js|jsx)$/, '')
    if (!resolveModule(baseNoExt)) {
      fails.push(`DIRECT import '${spec}' ← ${relative(projectRoot, file)} → 上游模块缺失`)
    }
  }
}

// ---------- 汇总 ----------
console.log(
  `[check-fork-couplings] 耦合点台账: sourceOverrides=${srcOverrides.size} routeOverrides=${routeOverrides.size} aliases=${aliasCount} directImports=${directImports}（${directImportFiles.size} 文件）`
)
if (fails.length > 0) {
  console.error(`[check-fork-couplings] FAILED: ${fails.length} 处耦合点断链（上游变更未跟进?）:`)
  for (const fail of fails) console.error(`  ✗ ${fail}`)
  process.exit(1)
}
console.log('[check-fork-couplings] OK: 全部耦合点对当前上游状态可解析（治理台账 = docs/FORK-BOUNDARIES.md）')