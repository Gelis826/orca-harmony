# Fork 边界与同步治理 / Fork Boundaries & Upstream Sync Governance

> **定位**：本仓是 [stablyai/orca](https://github.com/stablyai/orca) 的**零侵入跟踪 fork**（架构铁律 = 仓根 `AGENTS.md`「Non-Invasive Full-Feature Upstream Tracking」）。本文回答一个问题：**我们自己的代码怎么组织管理，才能今后与开源项目顺畅同步**。
> **闸门**：耦合点探针 `node scripts/check-fork-couplings.mjs`（已接入 `deploy-harmony.mjs [1/4]` 首子步）——本文 §二台账的自动化执行件。
> **状态锚**：2026-12-31 · 台账 34 source overrides + 1 route override + 18 aliases + 60 direct imports（21 文件）· 探针绿（0.0.88 同步批 53d52e6 · aliases +1 = @orca-upstream-session-pane-intent）。

## §一 四域模型（Four-Domain Model）

| 域 | 路径 | git 状态 | 归属与纪律 |
|:-|:-|:-|:-|
| **vendor 域** | `orca-upstream/` | gitignored | 上游 `stablyai/orca` 清洁 checkout（`sync-upstream.mjs` 按 `harmony-version.json` 的 `upstreamCommit` 钉扎拉取）。**只读——永不手改**（铁律 1）。同步 = 重拉，不是 merge。 |
| **自有域** | `web-adapter/` `harmony-app/` `scripts/` `tools/localunit/` `docs/` `.agents/` 根文件（`harmony-version.json` `CHANGELOG.md` `.gitignore` 等） | git 追踪 | 我方全部适配/壳/工具/文档。**所有 fork 改动只能落这里**（铁律 3：薄适配/原生壳边界）。 |
| **生成域** | `harmony-app/entry/src/main/resources/rawfile/web/` `dist/` `*/build/` `.hvigor/` | gitignored | 构建产物（web bundle / HAP / 编译中间件）。**永不手改**——改了也会被下次构建覆盖。 |
| **本地域** | `harmony-app/signing/`（含 `signing.local.json`）`node_modules/` `oh_modules/` | gitignored | 机器本地（签名物料/依赖）。**不入库**（纪律：never commit secrets/certificates）。物料 git SoT 双轨注记见仓库治理文档。 |

**远端拓扑**：`origin` = bare SoT（`/mnt/backup/git-repos/orca-harmony.git` · 一切写操作目标）· `gh` = GitHub `Gelis826/orca-harmony`（谱系起点仓 / 公开面 / **Orcea 跟踪通道 = 第二上游** · divergence 报告件 `scripts/sync-orcea.mjs` · SOP 见 §3.2 · 方向 = 只跟踪不回献（2026-12-30 默认裁决 · 可逆））· `stablyai/orca` = vendor（仅经 `sync-upstream.mjs` 进入 vendor 域）。

## §二 耦合点台账（Coupling Registry）

自有代码对上游面的**全部**耦合点共四类。上游重命名/移动/删除模块时，这些点会断——探针逐一对当前 `orca-upstream/` 状态核对可解析性：

| # | 耦合类 | 定义位置 | 形态 | 断链表现 | 台账量（2026-12-31） |
|:-|:-|:-|:-|:-|:-|
| ① | `HARMONY_SOURCE_OVERRIDES` | `web-adapter/scripts/build-harmony-web.mjs` | 上游 `src/<模块>` → 我方 `src/shims/harmony-*.ts(x)` | 构建红（alias 解析失败）或探针红 | 36 |
| ② | `HARMONY_ROUTE_OVERRIDES` | 同上 | 上游 `app/<路由>` → 我方路由 shim | 同上 | 1 |
| ③ | `@orca-upstream-*` 别名 | 同上（alias 表） | 别名 → 上游具体模块路径 | tsc/构建红 | 20 |
| ④ | 相对直 import | `web-adapter/src/**`（21 文件 · 排除 `__tests__`） | `'../../orca-upstream/mobile/...'` 直连 | tsc 红 | 60 处 |

**登记纪律（硬）**：新增任何①~④类耦合点（新 override/新别名/新直 import）= 同 commit 更新本台账计数；探针输出计数变化而台账未动 = 治理违规。方向性偏好：**能走③别名映射就不走④直 import**（别名收敛一处、直 import 散落二十一处——耦合面最小化）。

**未列自动化、随构建走的耦合面**（登记备查）：上游 `mobile/app.json` 版本/导出假设（`sync-version.mjs --check` 闸门 = `[0/4]`）· expo/expo-router 路由结构假设（构建期路由收集）· 上游 RN API 形状假设（tsc + vitest 164 件）。

## §三 同步操作规程（Canonical Sync SOP）

```bash
# 1. vendor 域对齐（钉扎 commit · CI 用 --require-pinned）
node scripts/sync-upstream.mjs --require-pinned        # 或 --ref main 显式拉最新
# 2. 版本面对齐（upstreamVersion 跟随 app.json · harmonyRevision 自动重置）
node scripts/sync-version.mjs                          # 校验用 --check（已内置 [0/4] 闸门）
# 3. 耦合点探针（先于构建拦截上游变更未跟进）
node scripts/check-fork-couplings.mjs
# 4. 全链验证（web 构建+tsc+vitest+audit+HAP+签名+装机）
node scripts/deploy-harmony.mjs
# 5. 协议栈单测（迁移载体）
cd tools/localunit && bash run.sh
# 6.（发版时）CHANGELOG 双语段 + tag v<upstream>-hm.<rev> + generate-release-notes.mjs
```

**同步后必查**：探针计数 vs §二台账（变了就更新台账）· vitest 品牌合规件（bundleName/vendor 钢印面）· 设备面抽验（模拟器或 Mate80 通道）。

### §3.2 Orcea 通道 SOP（第二上游 · 只跟踪不回献）

> 上游一 = stablyai/orca（vendor 域 · §三主线）；**上游二 = Orcea** = `gh` 远程 `Gelis826/orca-harmony`（谱系起点仓 / 公开面 · HarmonyOS 适配层改进面：壳/adapter/i18n/品牌/发版）。两通道独立：vendor 同步走 §三主线，Orcea 同步走本节。本地 main 与 gh/main 保持线性直系（当前 = gh/main + 5 ahead / 0 behind）= 合并面干净的前提。**方向默认 = 只跟踪不回献**（2026-12-30 裁决 · gh 远程保留 push 配置但非常规写目标；日后需回献改本条）。

```bash
# 1. divergence 报告（只报告不 merge · 裁决归人）
node scripts/sync-orcea.mjs           # 机器面 --json · exit 0=对齐/可干净merge · 2=交集非空需人裁决 · 1=运行错误
# 2. behind=0 → 本节收口（打印对齐报告即结束）
# 3. behind>0 → 读报告：Orcea 新提交清单 + 冲突风险面（双方改动文件交集）+ 裁决预览
# 4. merge（人工）：git merge gh/main · 冲突按下方裁决规则表解 · 禁自动 -X ours/theirs
# 5. merge 后闸门 = §三主线步 2-5（sync-version --check → 探针 → 全链 → localunit）+ 台账计数核对
```

**裁决规则表（冲突文件哪边赢）**：

| 族 | 文件面 | 裁决 |
|:-|:-|:-|
| 钢印/治理族 | `harmony-app/AppScope/app.json5` · `entry/src/main/module.json5` · `shortcuts_config.json` · `harmony-version.json` · `docs/FORK-BOUNDARIES.md` · `scripts/check-fork-couplings.mjs` · `scripts/sync-*.mjs` · `scripts/deploy-harmony.mjs` · `AGENTS.md` | **我方赢**：取我方，再手补 Orcea 语义改动 |
| 壳/适配层 | `web-adapter/**` · `harmony-app/entry/src/main/ets/**` · i18n/品牌面 | **Orcea 赢**：取其方，再补我方钢印（bundleName 族）与 §二台账登记面 |

总原则：先判族再解冲突；**探针 + 版本闸门 + 全链四闸门不因此减免**（合并质量由闸门兜底，不靠裁决运气）。

## §四 红灯分诊表（Red-Light Triage）

| 哪步红 | 归属域 | 含义与处置 |
|:-|:-|:-|
| `[0/4]` 版本闸门 | 自有域 | `harmony-version.json` 与 `app.json5`/`oh-package.json5` 漂移——跑 `sync-version.mjs` 对齐（禁手改版本面） |
| 耦合探针红 | 自有域↔vendor 边界 | 上游模块被重命名/移动/删除——按明细改①~④映射 + 对应 shim；**禁改 vendor 域迁就我方** |
| `build-harmony-web` 红 | 自有域 | 路由结构/上游导出变化——看错误指向的 override/alias/直 import 点修 |
| `tsc --noEmit` 红 | 自有域 | 上游 API 形状变化（类型面）——修我方调用点/shim 类型 |
| `vitest` 红 | 自有域 | 行为假设失效——先判「上游改得对」还是「我方假设过时」（设计口径问题升①设计大改/路线图 DR 登记） |
| `audit-harmony-project` 红 | 自有域 | 原生面纪律（包名一致性/桥同步/资产完整性）——按审计明细修 harmony-app |
| `hvigor` 红 | 自有域 | ArkTS 编译/资源配置——看 ets 件报错 |

**总原则**：vendor 域永不动；一切红灯先归因到「上游变更未跟进」还是「我方缺陷」，再按表处置。

## §五 自有代码组织规则（Forward Rules）

1. **落点纪律**：新 fork 适配 = `web-adapter/src/shims/harmony-*.ts(x)`（命名前缀 `harmony-` = fork shim 钢印）或 `harmony-app/`（原生壳/协议/工具）；业务 UI 一律不重写（铁律 2：46 路由编译继承）。
2. **耦合最小化**：新上游模块依赖优先登记为③别名（一处收敛）；④直 import 仅当别名表不适配时新增，且须进 §二台账。
3. **版本面单点**：版本号只经 `sync-version.mjs` 改（`harmony-version.json` = 唯一事实源）；tag/产物名/CHANGELOG 段随发版脚本走。
4. **文档随码**：改耦合面 = 同 commit 改本文台账；行为口径变化 = 落项目治理文档。
5. **vendor 域卫生**：`orca-upstream/` 内零改动（`git status` 对它不可见即合规）；同步只走 `sync-upstream.mjs`（禁手工 rsync/cp）。
6. **哨兵联动**：上游若落官方原生鸿蒙客户端（PR [#40945](https://github.com/stablyai/orca/pull/40945) 合入）→ 触发重估吸收面（我方 `harmony-app/` + web-adapter harmony shims 与官方客户端的重叠面）——跟踪位 = 技能件 `orca-harmony-fork-dev` §四⑤。**哨兵 2（Orcea 发版触发 · 2026-12-30 增）**：Orcea Releases（<https://github.com/Gelis826/orca-harmony/releases>）或 AppGallery 邀请测试链接发版 = 触发事件 → 跑 §3.2 步 1 报告（`scripts/sync-orcea.mjs`）。

## §六 台账现状（Registry Snapshot）

- **2026-12-30**：探针首立（`scripts/check-fork-couplings.mjs` · 支/合 main 见仓库记录件）· 台账 34+1+17+60 全绿 · `deploy-harmony.mjs [1/4]` 接入。
- 历史：资产迁移批（main `1a5fb0a`）后 harmony-app 含 protocol 栈 32 件（与上游零耦合——纯 @kit 依赖，不在台账内；其耦合面 = 仅系统 kit）。
