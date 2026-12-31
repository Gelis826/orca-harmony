#!/usr/bin/env node
/**
 * sync-orcea.mjs · Orcea 通道（第二上游）divergence 报告件 · 只报告不 merge
 *
 * 定位：docs/FORK-BOUNDARIES.md §3.2「Orcea 通道 SOP」的第 1 步执行件。
 *   上游一 = stablyai/orca（vendor 域 · sync-upstream.mjs 钉扎拉取）
 *   上游二 = Gelis826/orca-harmony（Orcea · 谱系起点仓 / 公开面 · 本件经 gh 远程跟踪）
 * 纪律：本件**不自动 merge**——产出 divergence 摘要 + 冲突风险面交集 + 裁决预览，
 *       合并决策与冲突裁决归人（§3.2 裁决规则表）。
 *
 * 用法：
 *   node scripts/sync-orcea.mjs           # 人读报告（默认）
 *   node scripts/sync-orcea.mjs --json    # 机器面 JSON
 *
 * 退出码：
 *   0 = 已对齐（behind=0）或 behind>0 且冲突风险面为空（可干净 merge，仍报报告）
 *   2 = behind>0 且冲突风险面非空（需人裁决 merge）
 *   1 = 运行错误（gh 远程缺席等）
 */
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GH = 'gh';
const BRANCH = 'main';
const jsonMode = process.argv.includes('--json');

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}
function gitSafe(args) {
  try {
    return git(args);
  } catch {
    return '';
  }
}

// gh 远程在位检查（缺席 = 配置漂移，fail-closed 报错不猜）
const remotes = git(['remote']).split('\n');
if (!remotes.includes(GH)) {
  console.error(`[sync-orcea] FAIL: gh 远程缺席（应 = https://github.com/Gelis826/orca-harmony.git）`);
  process.exit(1);
}
gitSafe(['fetch', GH, BRANCH]);

const head = git(['rev-parse', 'HEAD']);
const ghTip = git(['rev-parse', `${GH}/${BRANCH}`]);
const base = git(['merge-base', 'HEAD', `${GH}/${BRANCH}`]);
const ahead = Number(git(['rev-list', '--count', 'HEAD', `^${GH}/${BRANCH}`]));
const behind = Number(git(['rev-list', '--count', `${GH}/${BRANCH}`, '^HEAD']));

// 双方自 merge-base 起的改动文件集
const theirsFiles = gitSafe(['diff', '--name-only', base, `${GH}/${BRANCH}`])
  ? gitSafe(['diff', '--name-only', base, `${GH}/${BRANCH}`]).split('\n').filter(Boolean)
  : [];
const oursFiles = gitSafe(['diff', '--name-only', base, 'HEAD'])
  ? gitSafe(['diff', '--name-only', base, 'HEAD']).split('\n').filter(Boolean)
  : [];
const overlap = theirsFiles.filter((f) => oursFiles.includes(f));

// 裁决预览：钢印/治理族 = 我方赢；其余冲突面 = Orcea 赢后补我方钢印（§3.2 规则表）
const STAMP_FAMILY = [
  'harmony-app/AppScope/app.json5',
  'harmony-app/entry/src/main/module.json5',
  'harmony-app/entry/src/main/resources/rawfile/shortcuts_config.json',
  'harmony-version.json',
  'docs/FORK-BOUNDARIES.md',
  'scripts/check-fork-couplings.mjs',
  'scripts/sync-orcea.mjs',
  'scripts/sync-upstream.mjs',
  'scripts/sync-version.mjs',
  'scripts/deploy-harmony.mjs',
  'AGENTS.md',
];
const classify = (f) => (STAMP_FAMILY.includes(f) ? 'ours-wins' : 'orcea-wins+re-stamp');
const overlapClassified = overlap.map((f) => ({ file: f, rule: classify(f) }));

const theirCommits = behind > 0
  ? gitSafe(['log', '--oneline', `${base}..${GH}/${BRANCH}`]).split('\n').filter(Boolean).slice(0, 30)
  : [];

const report = {
  ok: true,
  remote: `${GH}/${BRANCH}`,
  head,
  ghTip,
  mergeBase: base,
  ahead,
  behind,
  theirCommits,
  theirsFileCount: theirsFiles.length,
  oursFileCount: oursFiles.length,
  overlap,
  overlapClassified,
  hint: behind === 0
    ? 'aligned: Orcea 通道无新提交'
    : overlap.length === 0
      ? 'behind>0 且无重叠: 可干净 merge（git merge gh/main）后走 §3.2 步骤 5 闸门'
      : 'behind>0 且冲突风险面非空: 按 §3.2 裁决规则表人工 merge',
};

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('[sync-orcea] Orcea 通道 divergence 报告（只报告不 merge · 裁决归人 · §3.2）');
  console.log(`  head=${head.slice(0, 8)} ghTip=${ghTip.slice(0, 8)} mergeBase=${base.slice(0, 8)}`);
  console.log(`  ahead=${ahead}（我方 fork 面提交） behind=${behind}（Orcea 新提交）`);
  if (theirCommits.length) {
    console.log(`  Orcea 新提交（≤30）:`);
    for (const c of theirCommits) console.log(`    ${c}`);
  }
  console.log(`  改动文件面: theirs=${theirsFiles.length} ours=${oursFiles.length} 交集=${overlap.length}`);
  if (overlapClassified.length) {
    console.log(`  冲突风险面（交集）+ 裁决预览:`);
    for (const o of overlapClassified) console.log(`    ${o.rule.padEnd(22)} ${o.file}`);
  }
  console.log(`  结论: ${report.hint}`);
  console.log(`  哨兵: Orcea 发版跟踪位 = https://github.com/Gelis826/orca-harmony/releases + AppGallery 邀请测试链接（§5.6）`);
}
process.exit(behind === 0 || overlap.length === 0 ? 0 : 2);