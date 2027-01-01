# Changelog / 更新日志

All notable HarmonyOS NEXT releases of **Orca HarmonyOS NEXT** are documented here in Chinese and English.  
本文档以中英双语记录 **Orca HarmonyOS NEXT** 各正式版本的变更内容，并由 GitHub Release 工作流自动提取生成版本说明。

---

## v0.0.89-hm.4 (2027-01-01)

### 中文更新说明
- **PC / 平板沉浸式窗口三键避让修复（`7f74d81`）**：按各页眉实际几何尺寸计算右上角窗口控制区避让间距，修复双栏左侧栏挤压重叠、居中列表 `...` 按钮偏左及右侧双倍留白。
- **聊天本地图片预览修复**：新增 `harmony-remote-chat-image-url` 薄包装覆盖，仅对严格匹配 `https://orca.harmony.local/__sandbox-media/<32位hex>` 的本地沙盒图片放行直显，其余外部 URL 与 Markdown 图片维持上游安全门禁不变。

### English What's Changed
- **PC / Tablet Window Decor Clearance (`7f74d81`)**: Computed exact top-right clearance per header geometry to fix split-view sidebar squeezing, misaligned `...` buttons in centered lists, and doubled right-side padding.
- **Local Chat Image Preview Fix**: Added a thin `harmony-remote-chat-image-url` shared override exempting only exact `https://orca.harmony.local/__sandbox-media/<32-hex>` sandbox URLs in `classifyRemoteImageRefBlock()` so user-sent photos preview immediately, keeping all external URLs and Markdown images gated.

---

## v0.0.89-hm.3 (2027-01-01)

### 中文更新说明
- **上游同步（`main` / `7d632756ff`）**：
  - 零侵入同步官方 `stablyai/orca` 至 `main` 最新提交 `7d632756fff52f2646bc663f9eda3abcf172b887`，版本号升至 `0.0.89.3`（`versionCode: 8903` / `b8903`），`oh-package.json5` 同步至 `0.0.89-hm.3`；
  - 打包 48 路由（47 按需代码分割）、327 资源 / 201 JS（总计 22.48 MB），启用 React Compiler；
  - 适配上游新增导出与路径别名（`home-tab-request`、`open-beside`、`@orca-upstream-settings-screen-frame`、`@orca-upstream-mobile-settings-menu`、`@orca-upstream-mobile-onboarding-page` / `plan`、`trailingInBar`、`create`、`route`），移除已废弃的 `HOME_RAIL_MIN_HEIGHT`，补齐单测与 Props 契约类型检查。
- **转场动效、底栏回归与 UI 质感**：
  - 修复上游移除 `HomeTabBarUnderKeyboard` 后原生 `HdsTabs` 底栏退化问题（`82f01f5`），并新增回归锁测试与 `hilog` 门禁（`bd6ba7c`）；
  - 上线 S1 v2 单层不透明卡片推拉转场与会话页按需预热（`73e8a22`），消除栈切页闪烁；
  - 恢复零模糊边缘高光表面（`harmony-glass-surface.ts`），优化触觉反馈与隐私弹窗过渡细节（`38cc786`）。
- **WebSocket 链路性能**：
  - 将 `ws.send` 出站路径切换至双向 `WebMessagePort` 零序列化通道（`bd6ba7c`），降低中继消息跨桥开销。

### English What's Changed
- **Upstream Sync (`main` / `7d632756ff`)**:
  - Zero-invasively synced official `stablyai/orca` to `main` HEAD `7d632756fff52f2646bc663f9eda3abcf172b887`, bumping `versionName` to `0.0.89.3` (`versionCode: 8903` / `b8903`) and `oh-package.json5` to `0.0.89-hm.3`;
  - Bundles 48 routes (47 code-split), 327 assets / 201 JS (22.48 MB total) with React Compiler enabled;
  - Realigned `FORCE_NATIVE_OVER_WEB` and aliases (`home-tab-request`, `open-beside`, `@orca-upstream-settings-screen-frame`, `@orca-upstream-mobile-settings-menu`, `@orca-upstream-mobile-onboarding-page` / `plan`), updated props (`trailingInBar`, `create`, `route`), removed deprecated `HOME_RAIL_MIN_HEIGHT`, and updated tests and props contract typechecks.
- **Transitions, Native Tab Bar Regression & UI Polish**:
  - Restored native `HdsTabs` tab bar after upstream removed `HomeTabBarUnderKeyboard` (`82f01f5`), locked by regression tests and an `hilog` gate (`bd6ba7c`);
  - Landed S1 v2 single-layer opaque card stack transitions and session warmup (`73e8a22`) for flicker-free push/pop navigation;
  - Restored zero-blur edge highlight surfaces (`harmony-glass-surface.ts`) and refined haptics and privacy dialog transitions (`38cc786`).
- **WebSocket Pipeline Performance**:
  - Routed outbound `ws.send` over a bidirectional `WebMessagePort` channel (`bd6ba7c`) to reduce JSBridge overhead on relay traffic.

---

## v0.0.89-hm.2 (2026-12-31)

### 中文更新说明
- **上游同步（`main` / `b5194577ee`）**：
  - 零侵入同步官方 `stablyai/orca` 至 `main` 最新提交 `b5194577ee2ea8a955f0c700b09c14afc28a9acf`（最新 `android-v*` 标签仍为 `android-v0.0.89`），强锁定 `harmony-version.json` 的 `upstreamCommit`，版本升至 `0.0.89.2`（`versionCode: 8902` / `b8902`），`oh-package.json5` 同步至 `0.0.89-hm.2`；
  - 打包升级至 48 路由（47 按需代码分割，新增 `artifact` / `artifacts`）、327 资源 / 204 JS（boot static 3.48 MB，total 22.22 MB），React Compiler 编译 4,154 个文件（1,725 个记忆化文件）；
  - 最小化对齐 `#shared/*` 路径拦截、新导出/Props（`RouteBesideHostListContext`、`RouteLeftContext`、`screen-guard`、`navBarHeightAt`、`navBarDividerOpacity`、`keyboardMotion`/`keyboardMotionMs`/`keyboardMove`、`homeTabBarHeight`、`secondTaps`、`notificationsBlocked`/`onOpenSettings`、`RelayResolveTimeoutBudget`）及移除上游已废弃的 `plain` / `use-back-from-edge-only` / `HomeTabBarUnderKeyboard`。
- **架构稳健精修与防漂移防线**：
  - 稳定性与兼容性精修包（`f73b14a`）：优化 `bindSheet`、异步 I/O、LRU rawfile 缓存与 overscroll 表现；
  - 首页交互修复（`50ef78b`）：恢复 `NewWorkspaceOverlay` 并消除深色 `+` 按钮白边；
  - 新增同步防漂移体系（`3758f87`）：`sync-upstream.mjs --check-drift`、`shim-props-contract.typecheck.ts` 零运行时 Props 契约检查与 30s 核心冒烟清单。
- **Shim 减法收口（37 → 32）**：
  - 退役 5 项冗余 override（活跃 override 从 37 降至 32），下沉 URL scheme 白名单校验并瘦身 `MobileHomeTabBar`（`f5c1639`），持续保留 PC 沉浸式窗口与浅/深双态图标。

### English What's Changed
- **Upstream Sync (`main` / `b5194577ee`)**:
  - Zero-invasively synced official `stablyai/orca` to `main` HEAD `b5194577ee2ea8a955f0c700b09c14afc28a9acf` (latest `android-v*` tag remains `android-v0.0.89`), pinning `upstreamCommit` in `harmony-version.json` and bumping `versionName` to `0.0.89.2` (`versionCode: 8902` / `b8902`) and `oh-package.json5` to `0.0.89-hm.2`;
  - Bundles 48 routes (47 code-split, adding `artifact` and `artifacts`), 327 assets / 204 JS (3.48 MB boot static / 22.22 MB total), with React Compiler transforming 4,154 files (1,725 memoized);
  - Minimally realigned `#shared/*` override resolution, new exports/props (`RouteBesideHostListContext`, `RouteLeftContext`, `screen-guard`, `navBarHeightAt`, `navBarDividerOpacity`, `keyboardMotion`/`keyboardMotionMs`/`keyboardMove`, `homeTabBarHeight`, `secondTaps`, `notificationsBlocked`/`onOpenSettings`, `RelayResolveTimeoutBudget`), and dropped removed upstream symbols (`plain`, `use-back-from-edge-only`, `HomeTabBarUnderKeyboard`).
- **Stability Polish & Anti-Drift Guardrails**:
  - Stability & compatibility polish pack (`f73b14a`): refined `bindSheet`, async I/O, LRU rawfile cache, and overscroll behavior;
  - Home drawer & button fix (`50ef78b`): restored `NewWorkspaceOverlay` and removed the white rim on the dark `+` button;
  - Added upstream anti-drift guardrails (`3758f87`): `sync-upstream.mjs --check-drift`, compile-time `shim-props-contract.typecheck.ts`, and the 30s core smoke checklist.
- **Shim Reduction (37 → 32)**:
  - Retired 5 obsolete overrides (active overrides reduced from 37 to 32), sank the URL scheme allowlist, and thinned `MobileHomeTabBar` (`f5c1639`), while preserving PC immersive window decor and dual-theme icons.

---

## v0.0.89-hm.1 (2026-12-31)

### 中文更新说明
- **上游同步（`android-v0.0.89` / `c24393c693`）**：
  - 零侵入同步官方 `stablyai/orca` 至标签 `android-v0.0.89`（`c24393c693e7fb9ba2e7b59dc6895bd9684f3a76`），版本升至 `0.0.89.1`（`versionCode: 8901` / `b8901`），`oh-package.json5` 同步至 `0.0.89-hm.1`；
  - 锁定 `harmony-version.json` 的 `upstreamCommit`，保留 PC 2in1 沉浸式窗口、浅/深双态图标与 Orcea 品牌/法务配置；
  - 打包 46 路由（45 按需代码分割）、308 资源 / 186 JS，React Compiler 编译 3,808 个文件（1,548 个记忆化文件）。
- **适配 `v0.0.89`**：
  - 将 `FORCE_NATIVE_OVER_WEB` 中已删除的 `src/home/HomeBottomNotices` 替换为 `src/home/use-home-sent-workspaces`；
  - 新增 `@orca-upstream-session-pane-intent` 别名并迁移 `STANDALONE_SESSION_PARAM` 导入；在 `harmony-open-host-stack-route.ts` 补齐 `keepPlacement` 参数透传；
  - 在 `harmony-bottom-search-bar.tsx` 补齐 `BOTTOM_SEARCH_BAR_FADE` 与 `bottomSearchBarHeight` 导出；
  - 在 `harmony-mobile-home-tab-bar.tsx` 与 `ImmersiveTabBar.ets` 补齐 `workspaces` 标签、文件夹双态 SVG 图标及 `More` 角标去重逻辑；
  - 在 `ambient.d.ts` 补齐 `lucide-react-native` 的 `Folder` 图标声明并更新 2 处对齐 `v0.0.89` 新行为的单元测试。

### English What's Changed
- **Upstream Sync (`android-v0.0.89` / `c24393c693`)**:
  - Zero-invasively synced official `stablyai/orca` to tag `android-v0.0.89` (`c24393c693e7fb9ba2e7b59dc6895bd9684f3a76`), bumping `versionName` to `0.0.89.1` (`versionCode: 8901` / `b8901`) and `oh-package.json5` to `0.0.89-hm.1`;
  - Pinned `upstreamCommit` in `harmony-version.json`, preserving PC 2-in-1 immersive window decor, dual-theme icons, and Orcea branding/legal configuration;
  - Bundles 46 routes (45 code-split), 308 assets / 186 JS, with React Compiler transforming 3,808 files (1,548 memoized).
- **`v0.0.89` Adaptation**:
  - Replaced removed `src/home/HomeBottomNotices` with `src/home/use-home-sent-workspaces` in `FORCE_NATIVE_OVER_WEB`;
  - Added `@orca-upstream-session-pane-intent` alias for relocated `STANDALONE_SESSION_PARAM` and forwarded `keepPlacement` in `harmony-open-host-stack-route.ts`;
  - Re-exported `BOTTOM_SEARCH_BAR_FADE` and `bottomSearchBarHeight` from `harmony-bottom-search-bar.tsx`;
  - Added `workspaces` tab label, native folder SVG icons, and deduplicated `More` badge count in `harmony-mobile-home-tab-bar.tsx` and `ImmersiveTabBar.ets`;
  - Added `Folder` to `lucide-react-native` ambient types and updated 2 unit test files for `v0.0.89` navigation/tab-order behavior.

---

## v0.0.88-hm.1 (2026-12-30)

### 中文更新说明
- **上游同步（`android-v0.0.88` / `3e7b73dcb7`）**：
  - 零侵入同步官方 `stablyai/orca` 至稳定标签 `android-v0.0.88`（`3e7b73dcb729ae02d28e9fc56d9b72fa452dc21a`），版本号升至 `0.0.88.1`（`versionCode: 8801` / `b8801`），`oh-package.json5` 同步至 `0.0.88-hm.1`；
  - 锁定 `harmony-version.json` 的 `upstreamCommit`，保留 PC 2in1 沉浸式窗口适配（`47e7a98`）、双态图标与品牌/法务配置；
  - 全量继承 `v0.0.88` 更新（46 路由、45 按需代码分割，304 资源 / 182 JS，React Compiler 编译 3,788 个文件 / 1,535 个记忆化文件，更新 `@xterm/xterm` 补丁、终端链接/选区/字体预览、Home/Settings 页面能力与多处移动端优化）。
- **适配 `v0.0.88`**：
  - 在 `build-harmony-web.mjs` 中设置 `process.env.EXPO_PUBLIC_ORCA_HOME_PAGE: '"0"'`，让独立鸿蒙客户端直接挂载原生 `HomeRoute` 与 `Settings`，避免进入嵌套 Web Shell 等待态；
  - 将上游 `v0.0.88` 新增的 28 个 Web-Shell `.web.*` 桩（含 `src/components/list/RefreshControl`）加入 `FORCE_NATIVE_OVER_WEB`，保留独立客户端原生逻辑与 `harmony-refresh-control.tsx` 下拉刷新手势适配；
  - 在 `harmony-side-safe-area.tsx` 补齐 `inset` 参数与父级 `WindowSafeAreaInsetsContext` 继承，适配上游新增的 `NavigatorSideArea` / `ScreenSideArea` / `StackSideArea`；
  - 在 `harmony-mobile-home-tab-bar.tsx` 补齐 `HOME_RAIL_MIN_HEIGHT` 导出与 `rail?: boolean` 适配。

### English What's Changed
- **Upstream Sync (`android-v0.0.88` / `3e7b73dcb7`)**:
  - Zero-invasively synced official `stablyai/orca` to tagged release `android-v0.0.88` (`3e7b73dcb729ae02d28e9fc56d9b72fa452dc21a`), bumping `versionName` to `0.0.88.1` (`versionCode: 8801` / `b8801`) and `oh-package.json5` to `0.0.88-hm.1`;
  - Pinned `upstreamCommit` in `harmony-version.json`, preserving PC 2-in-1 immersive window decor (`47e7a98`), dual-theme icons, and branding/legal configuration;
  - Inherits all `v0.0.88` updates (46 routes, 45 code-split, 304 assets / 182 JS, React Compiler transforming 3,788 files with 1,535 memoized, updated `@xterm/xterm` patch, terminal OSC link/selection improvements, and Home/Settings updates).
- **`v0.0.88` Adaptation**:
  - Defined `process.env.EXPO_PUBLIC_ORCA_HOME_PAGE: '"0"'` in `build-harmony-web.mjs` so standalone HarmonyOS renders `HomeRoute` and Settings directly instead of waiting on a nested web-shell app page;
  - Added 28 newly introduced upstream `.web.*` web-shell stubs (including `src/components/list/RefreshControl`) to `FORCE_NATIVE_OVER_WEB` so standalone modules and `harmony-refresh-control.tsx` stay active;
  - Updated `harmony-side-safe-area.tsx` with the `inset` prop and inherited `WindowSafeAreaInsetsContext` for upstream's `NavigatorSideArea` / `ScreenSideArea` / `StackSideArea`;
  - Exported `HOME_RAIL_MIN_HEIGHT` and accepted optional `rail?: boolean` in `harmony-mobile-home-tab-bar.tsx`.

---

## v0.0.87-hm.1 (2026-12-30)

### 中文更新说明
- **上游同步（`android-v0.0.87` / `039988bb41`）与 CI 锁定机制**：
  - 零侵入同步官方 `stablyai/orca` 至稳定标签 `android-v0.0.87`（`039988bb412a985cbe3541fe822a9eba277626b8`），版本号升至 `0.0.87.1`（`versionCode: 8701` / `b8701`），`oh-package.json5` 同步至 `0.0.87-hm.1`；
  - 锁定 `harmony-version.json` 的 `upstreamCommit`，确保 CI 构建始终可复现；
  - 自动继承上游 `#92054`（未测量宽度时隐藏滑动相邻标题层，防首帧叠印）与 `#92251`（Markdown 远程图片尺寸缓存，避免回屏跳动）以及 `v0.0.87` 全量功能更新（46 路由、45 按需代码分割，React Compiler 编译 3,678 个文件 / 1,503 个记忆化文件）。
- **适配 `v0.0.87` 与清理临时补丁**：
  - 在 `build-harmony-web.mjs` 的 `FORCE_NATIVE_OVER_WEB` 中加入 `src/navigation/restore/launch-place-session`，避免独立鸿蒙包误选嵌套 Web Shell 专用的 `.web.ts` 桩；
  - 将 `web-adapter/tsconfig.json` 的 `lib` 升至 `ES2023`，适配上游 `MiddleClippedText.tsx` 使用的 `Array.prototype.findLastIndex`；
  - 移除已被上游 `#92054` 原生覆盖的临时 `harmony-mobile-session-tab-swipe.ts` 包装层及对应 alias / override / ambient 类型 / 单测。

### English What's Changed
- **Upstream Sync (`android-v0.0.87` / `039988bb41`) & Pinned CI**:
  - Synced official `stablyai/orca` to tagged release `android-v0.0.87` (`039988bb412a985cbe3541fe822a9eba277626b8`), bumping `versionName` to `0.0.87.1` (`versionCode: 8701` / `b8701`) and `oh-package.json5` to `0.0.87-hm.1`;
  - Pinned `upstreamCommit` in `harmony-version.json` for reproducible CI builds;
  - Inherits upstream `#92054` (hide swipe neighbor title layers before track width measurement) and `#92251` (cache remote Markdown image sizes across remounts) plus all `v0.0.87` updates (46 routes, 45 code-split, React Compiler transforming 3,678 files with 1,503 memoized).
- **`v0.0.87` Adaptation & Temporary Patch Cleanup**:
  - Added `src/navigation/restore/launch-place-session` to `FORCE_NATIVE_OVER_WEB` in `build-harmony-web.mjs` so standalone HarmonyOS uses the real `.ts` implementation instead of the nested web-shell `.web.ts` stub;
  - Bumped `web-adapter/tsconfig.json` `lib` to `ES2023` for upstream `MiddleClippedText.tsx` (`findLastIndex`);
  - Removed the superseded `harmony-mobile-session-tab-swipe.ts` wrapper along with its alias, override, ambient declaration, and unit test.

---

## v0.0.86-hm.1 (2026-12-29)

### 中文更新说明
- **修复 GitHub Actions CI `ERR_MODULE_NOT_FOUND: esbuild` 构建报错**：
  - 上游 `orca-upstream/config/scripts/build/mobile-web-app/mobile-web-app-chunk-grouping.mjs` 新增了对 `mobile-web-app-route-manifest.mjs`（顶层静态引入 `esbuild`）的依赖，导致仅安装 `orca-upstream/mobile` 依赖的 CI/独立构建环境因缺少上游根 `orca-upstream/node_modules` 而报错；
  - 将 `ROUTE_ENTRY_NAMESPACE`、`isScriptOutput`、`entryStaticClosure` 与 `sharedModulesToMerge` 4 个纯函数内联保留在 `web-adapter/scripts/build-harmony-web.mjs` 中，彻底解耦上游根 `node_modules` 依赖，并新增 `upstream-v086-compat.test.ts` 防回归单测；
  - 在 `web-adapter/vitest.config.ts` 中补充 `server.deps.inline` 配置（`expo-router`、`react-native-safe-area-context`、`lucide-react-native`、`react-native-svg`），适配上游升级至 Vitest 5.1.2 / Expo SDK 58 后的模块解析与 `vi.mock` 拦截（19/19 测试套件、160/160 用例全部通过）。
- **上游同步（`v0.0.86` / `4a3a438e9a`）与鸿蒙零侵入适配**：
  - 零侵入同步官方 `stablyai/orca` 至 `v0.0.86`（46 个移动端路由，45 个按需代码分割，启用 React Compiler 记忆化编译 3,619 个文件 / 1,470 个自动记忆化文件），版本号升至 `0.0.86.1`（`versionCode: 8601` / `b8601`），`oh-package.json5` 同步至 `0.0.86-hm.1`；
  - 在 `harmony-route-shown.ts` 补齐上游新增的 `ScreenCoveredContext` 导出，适配会话侧栏/覆盖层注意力阅读状态判断；
  - 在 `harmony-mobile-home-tab-bar.tsx` 对齐上游 `home.tabs.sessions` 回退文案为 `Threads`，验证 `warmUpWebShell` 空操作桩与全量核心 Shim 注入完整性；
  - 自动继承上游 v0.0.86 移动端全部功能与修复（宽屏 More 弹窗全宽底栏、发送到 Bot 面板、Bot 评论图片比例与选中附件操作、中文本地化修正、实时聊天缩放与键盘收起滚动位置保持、Relay 建连竞速与 Web Bundle 分包获取等）。
- **全新浅/深双态萌宠图标与启动性能优化**：
  - 包含全新浅/深双态干净分层背景 Orcea 应用图标（`58fbbd9`）；
  - 包含 PR #2（`334b51a`）异步清理过期媒体缓存优化，避免冷启动阻塞。

### English What's Changed
- **Fixed GitHub Actions CI `ERR_MODULE_NOT_FOUND: esbuild` Build Failure**:
  - Upstream `orca-upstream/config/scripts/build/mobile-web-app/mobile-web-app-chunk-grouping.mjs` began statically importing `mobile-web-app-route-manifest.mjs` (which imports bare `'esbuild'`), breaking standalone mobile/CI builds that only install `orca-upstream/mobile/node_modules` without root `orca-upstream/node_modules`;
  - Inlined the 4 pure chunk-grouping helpers (`ROUTE_ENTRY_NAMESPACE`, `isScriptOutput`, `entryStaticClosure`, `sharedModulesToMerge`) locally inside `web-adapter/scripts/build-harmony-web.mjs`, eliminating the transitive root `node_modules` dependency, with regression coverage in `upstream-v086-compat.test.ts`;
  - Added `server.deps.inline` (`expo-router`, `react-native-safe-area-context`, `lucide-react-native`, `react-native-svg`) to `web-adapter/vitest.config.ts` for upstream's Vitest 5.1.2 / Expo SDK 58 upgrade (19/19 test files, 160/160 tests passing).
- **Upstream Sync (`v0.0.86` / `4a3a438e9a`) & Zero-Invasive HarmonyOS Adaptation**:
  - Synced official `stablyai/orca` to `v0.0.86` (46 routes, 45 code-split, React Compiler transforming 3,619 files with 1,470 memoized), bumping `versionName` to `0.0.86.1` (`versionCode: 8601` / `b8601`) and `oh-package.json5` to `0.0.86-hm.1`;
  - Added upstream's new `ScreenCoveredContext` export in `harmony-route-shown.ts` for session sidebar/overlay attention-read tracking;
  - Aligned the `home.tabs.sessions` fallback label in `harmony-mobile-home-tab-bar.tsx` to `Threads` and verified the `warmUpWebShell` stub and all core shim injections;
  - Automatically inherited all upstream v0.0.86 mobile features and fixes (full-width More sheet tab bar on wide screens, Send-to-Bot sheet, Bot item comment image aspect ratio & selected attachment actions, Simplified Chinese i18n fixes, live chat resize/keyboard scroll preservation, relay opening hedge, and mobile web bundle pack fetch).
- **Dual-Theme Orcea App Icons & Startup Optimization**:
  - Includes the new dual-theme Orcea app icons with clean layered backgrounds (`58fbbd9`);
  - Includes PR #2 (`334b51a`) asynchronous cleanup of expired media cache to avoid cold-start blocking.

---

## v0.0.85-hm.1 (2026-12-28)

### 中文更新说明
- **上游同步（`v0.0.85` / `d264157f3b`）与视频保存到相册**：
  - 零侵入同步官方 `stablyai/orca` 至 `v0.0.85`，版本号升级至 `0.0.85.1`（`versionCode: 8501` / `b8501`），`oh-package.json5` 同步至 `0.0.85-hm.1`；
  - 完整适配上游新增的 `FileSharer.saveVideo` 与 `cancelVideoSave` 接口：在 `harmony-bridge-protocol` 扩展 `saveVideoToGallery` 流式提交动作，在 `harmony-host-file-handoff` 与 `MediaBridge` 补充 `.mp4`/`.m4v`/`.mov`/`.webm` 视频 MIME 与 UTD 推断，并通过 `photoAccessHelper.PhotoType.VIDEO` + `showAssetsCreationDialog` 零受限 ACL 权限将工作区视频流式保存至系统相册（含独立取消控制、全局并发写保护及相册标题合规清洗）；
  - 补充 `upstream-v085-compat.test.ts` 单测，覆盖视频 MIME 推断与 `FileSharer` 契约。
- **浅/深双态 Orcea 应用图标升级**：
  - 上线浅色拉丝银与深色拉丝钛金双态 Orcea 应用图标（覆盖 `AppScope` 与 `entry` 下的 `base`/`dark` 分层图标 `foreground`/`background`、`app_icon`、`icon`、`startIcon` 及 `docs/assets` 共 16 项图标资源）。
- **冷启动浅/深自适应防闪黑修复（4 层全链路对齐）**：
  - 将 `StartWindow`（`color.json`）、`EntryAbility` / `SystemBridge` 窗口底色、`Index.ets` 容器与 ArkWeb 背景及 `build-harmony-web.mjs` 首屏 HTML 全链路对齐为自适应浅色（`#FFFFFF`）与深色（`#0A0A0A`），消除浅色模式下冷启动闪黑及深色模式下闪白问题，并同步更新 `dark-boot-theme.test.ts` 验证用例。

### English What's Changed
- **Upstream Sync (`v0.0.85` / `d264157f3b`) & Save Video to Gallery**:
  - Zero-invasively synced official `stablyai/orca` to `v0.0.85`, bumping `versionName` to `0.0.85.1` (`versionCode: 8501` / `b8501`) and `oh-package.json5` to `0.0.85-hm.1`;
  - Implemented upstream's new `FileSharer.saveVideo` and `cancelVideoSave` contract end-to-end: added `saveVideoToGallery` stream commit action in `harmony-bridge-protocol`, added `.mp4`/`.m4v`/`.mov`/`.webm` MIME and UTD inference in `harmony-host-file-handoff` and `MediaBridge`, and saved workspace videos into HarmonyOS Gallery via `photoAccessHelper.PhotoType.VIDEO` + `showAssetsCreationDialog` with zero restricted ACL permissions (including independent cancellation, concurrency guard, and gallery title sanitization);
  - Added `upstream-v085-compat.test.ts` covering video MIME inference and `FileSharer` contract compliance.
- **Light & Dark Dual-Theme Orcea App Icons**:
  - Shipped light silver and dark brushed-titanium Orcea app icons (16 assets across `AppScope` and `entry` `base`/`dark` layered foreground/background, `app_icon`, `icon`, `startIcon`, and `docs/assets`).
- **Adaptive Cold-Start Anti-Flash Fix (4 Layers)**:
  - Aligned all 4 cold-start layers (`color.json`, `EntryAbility` / `SystemBridge`, `Index.ets` / ArkWeb, and `build-harmony-web.mjs` boot HTML) to adaptive light (`#FFFFFF`) and dark (`#0A0A0A`) backgrounds, eliminating black flash in light mode and white flash in dark mode, with updated tests in `dark-boot-theme.test.ts`.

---

## v0.0.83-hm.1 (2026-12-25)

### 中文更新说明
- **全新应用图标**：
  - 上线全天候「曜黑冰晶」100% 原创 HarmonyOS 7 液态玻璃双虎鲸应用图标（覆盖 `layered_image` 浅色/深色分层图标、`startIcon` 启动图标及 `docs/assets/icon-1024x1024.png`，共 13 项 PNG 资源）。
- **上游同步（`v0.0.83` / `532b29253e`）**：
  - 版本号升至 `0.0.83.1`（`versionCode: 8301` / `b8301`），`oh-package.json5` 同步至 `0.0.83-hm.1`；
  - 新增 `expo-web-browser` 鸿蒙适配 shim，在 `harmony-keyboard-occlusion` 中补充 `setInteractiveKeyboardDragActive` 空操作实现；
  - 更新 `FORCE_NATIVE_OVER_WEB` 中 `kept-server-bot-store` 路径至 `src/bots/hosts/kept-server-bot-store`；
  - 在上游迁移至 rolldown `chunksToAbsorb` 后，于 `build-harmony-web.mjs` 本地保留 esbuild `lazyModulesToAnchor` 辅助函数。
- **Orcea 品牌与上架合规改造（零修改 `orca-upstream/`）**：
  - 将 `app.json5` 的 `vendor` 更新为 `gelis`，新增集中品牌与合规配置 `AppBrandConfig.ets`（含 `APP_ICP_FILING_NO` 备案号预留位，留空自动隐藏）；
  - 重构「关于」页面并保留 `Lovecast Inc.` MIT 协议署名，新增双语原生法律文档弹窗 `LegalDocumentSheet` 并升级首启合规弹窗 `PrivacyConsentDialog`；
  - 完成 Settings、Onboarding、Notifications、ProtocolBlockScreen 的品牌文案、本地化与链接更新；
  - 切断移动端诊断反馈向 `orca.dev/v1/feedback` 的 POST 上报；
  - 新增 `docs/agc-release/` 静态合规网页（`privacy-policy.html`、`user-agreement.html`）。
- **界面与夜间体验修复**：
  - 完成 5 层深色冷启动防白闪改造（在 StartWindow / MainWindow / `Index.ets` / ArkWeb / `index.html` 全链路统一 `#0A0A0A` 深色默认底色与同步主题初始化）；
  - 修复 `LegalDocumentSheet` 与 `PrivacyConsentDialog` 法律文档弹窗底部滚动遮挡问题（固定弹窗高度、`layoutWeight(1)` 滚动容器及底部安全区外置留白）；
  - 修复 Settings 中文文案作用域裁剪遗漏问题（将 `web-adapter/src/shims` 纳入 locale catalog 扫描范围）；
  - 为「关于」页法律条款行补充右侧指示箭头（chevron）。

### English What's Changed
- **New App Icon**:
  - Shipped the all-weather "Obsidian Ice Crystal" (曜黑冰晶) 100% original HarmonyOS 7 liquid-glass double-orca icon (13 PNG assets covering base/dark `layered_image`, `startIcon`, and `docs/assets/icon-1024x1024.png`).
- **Upstream Sync (`v0.0.83` / `532b29253e`)**:
  - Bumped app version to `0.0.83.1` (`versionCode: 8301` / `b8301`) and `oh-package.json5` to `0.0.83-hm.1`;
  - Added `expo-web-browser` shim and `setInteractiveKeyboardDragActive` no-op in `harmony-keyboard-occlusion`;
  - Updated `kept-server-bot-store` path in `FORCE_NATIVE_OVER_WEB` to `src/bots/hosts/kept-server-bot-store`;
  - Retained the local esbuild `lazyModulesToAnchor` helper in `build-harmony-web.mjs` after upstream migrated to rolldown's `chunksToAbsorb`.
- **Orcea Branding & AGC Compliance (zero edits to `orca-upstream/`)**:
  - Set `app.json5` `vendor` to `gelis` and introduced centralized `AppBrandConfig.ets` with an `APP_ICP_FILING_NO` placeholder (hidden while empty);
  - Redesigned the About screen with `Lovecast Inc.` MIT attribution, added bilingual native `LegalDocumentSheet`, and upgraded `PrivacyConsentDialog`;
  - Updated localization and links across Settings, Onboarding, Notifications, and ProtocolBlockScreen;
  - Disconnected diagnostic feedback POST requests from `orca.dev/v1/feedback`;
  - Added static legal HTML pages under `docs/agc-release/` (`privacy-policy.html`, `user-agreement.html`).
- **UI & Night Experience Fixes**:
  - Eliminated dark-mode cold-start white flash across all 5 layers (`#0A0A0A` across StartWindow, MainWindow, `Index.ets`, ArkWeb, and `index.html` with synchronous theme init);
  - Fixed bottom scroll occlusion in `LegalDocumentSheet` and `PrivacyConsentDialog` (definite sheet height, `layoutWeight(1)` `Scroll`, and outer safe-bottom padding);
  - Fixed Settings Chinese locale scoping by scanning `web-adapter/src/shims` in the locale catalog scope pass;
  - Added trailing chevrons to legal document rows on the About screen.

---

## v0.0.82-hm.2

### 中文更新说明
- **网络加载与原生链路优化（7 项）**：
  - 新增原生 `@kit.NetworkKit` `WebSocketBridge`，为 Relay WebSocket 携带建连请求头（`authorization`、`x-orca-e2ee-hello`），内置 FIFO 发送队列、原生保活与浏览器 WebSocket 回退；
  - 局域网直连 WebSocket 通过 `harmony-websocket-payload-bytes` 强制启用 `binaryType = 'arraybuffer'`，消除逐帧异步 Blob 解码开销；
  - `SystemBridge` 的 `relayResolve` / `cloudFetch` 迁移至池化 `RemoteCommunicationKit` `rcp.Session`，支持基于 `requestId` 的 `network.cancelRequest` 请求取消；
  - `/v1/resolve` 目录入口新增 1 秒竞速回退（`cellUrl`），保留 director HTTP / `429` / `503` `Retry-After` 语义并自动取消落败请求；
  - `expo-file-system` 复用 `fileListJson` 元数据并配合 epoch 失效控制，`device-store` 跳过建档前冗余空写入，`expo-crypto` 缓存 `CryptoKey`；
  - 优先采用原生 `Uint8Array.fromBase64` / `toBase64`，减少 `ArrayBuffer` 拷贝并使用有界/流式 gzip 解压；
  - 优化 `Index.ets` 冷启动判定（`needsHuksStartupWait`），在无需等待 HUKS 回退 DEK 时解除 `storageReady` 对 Web 挂载的阻塞。
- **UI 与渲染流畅度深度优化（P0+P1）**：
  - `RefreshControl` 拖动指示器改为直接操作 DOM ref 样式（零逐帧 React 重渲染），仅在 `scrollTop <= 0` 时按需切换非被动 `touchmove` 并缓存滚动容器 `overscrollBehaviorY`；
  - `GestureDetector` 使用 `WeakMap` 缓存可滚动抽屉节点（消除每次 `touchstart` 的 `querySelectorAll` + `getComputedStyle`），并针对垂直抽屉收窄非被动 `touchmove` 监听；
  - `reanimated-harmony` / `reanimated-tracker` 增加样式快照对比（diffing），跳过无关重渲染时的同步 DOM 样式强刷；
  - `ImmersiveTabBar` 优先使用 `ADAPTIVE` HDS 材质并收紧 `gradientMask` 高度（`88 -> 68`）、移除 API 22 兜底底栏的 `BlurStyle`，ArkWeb 显式设置 `renderMode`（`ASYNC_RENDER`）/ `overScrollMode` / `cacheMode`，去重 `Index.ets` 的 `nativeTabBar` `@State` 更新并在卸载时重置底栏引用；
  - 路由预热（`boot-route-preload`）延后至 `2200ms`，并避让触摸/指针/滚轮/滚动交互窗口、支持页面不可见暂停及监听自动清理；
  - `expo-secure-store` 增加受就绪门控的空值缓存（`isSecureStoreReady`），`OrcaHarmonyBridge` 回调/事件改为直接 JS 字面量以消除双重 `JSON.stringify`/`JSON.parse`，并在 `precompileBootScript` 与 `onInterceptRequest` 之间复用首屏脚本读取缓存。
- **React Compiler 零侵入激活**：
  - 在 `web-adapter` `devDependencies` 安装 `oxc-transform-react@~0.152.0`（零修改 `orca-upstream/`），并在 `ci-verify.yml` 与 `harmony-release.yml` 同步启用 `pnpm -C web-adapter install --frozen-lockfile`；
  - 兼容 junction/realpath 路径解析并输出转换/记忆化文件统计，正式激活 `reactCompilerEnabled: true`（3,381 个转换文件 / 1,359 个自动记忆化组件与 Hook 文件）。
- **版本升级**：应用版本号升至 `0.0.82.2`（`versionCode: 8202`）。

### English What's Changed
- **Network Loading & Native Pipeline Optimizations (7 items)**:
  - Added native `@kit.NetworkKit` `WebSocketBridge` supporting Relay WebSocket upgrade headers (`authorization`, `x-orca-e2ee-hello`), FIFO send queue, native keepalive, and browser WebSocket fallback;
  - Forced `binaryType = 'arraybuffer'` on LAN/direct WebSockets via `harmony-websocket-payload-bytes` to avoid per-frame async Blob decoding overhead;
  - Migrated `SystemBridge` `relayResolve` / `cloudFetch` to a pooled `RemoteCommunicationKit` `rcp.Session` with `requestId`-level `network.cancelRequest` cancellation;
  - Added 1-second hedged `/v1/resolve` fallback to `cellUrl` while preserving director HTTP / `429` / `503` `Retry-After` semantics and cancelling the losing request;
  - Reused `fileListJson` metadata with epoch invalidation in `expo-file-system`, skipped redundant pre-create empty writes in `device-store`, and cached `CryptoKey` in `expo-crypto`;
  - Preferred native `Uint8Array.fromBase64` / `toBase64`, reduced `ArrayBuffer` copies, and switched to bounded/streaming gzip inflation;
  - Unblocked `Index.ets` cold-start Web mounting (`needsHuksStartupWait`) when waiting for the HUKS fallback DEK is unnecessary.
- **Deep UI & Rendering Smoothness Optimizations (P0+P1)**:
  - Driven `RefreshControl` pull indicator directly via DOM ref styles (zero per-frame React re-renders), toggling non-passive `touchmove` only at `scrollTop <= 0` while caching scroller `overscrollBehaviorY`;
  - Cached `GestureDetector` drawer scrollers in a `WeakMap` (eliminating per-`touchstart` `querySelectorAll` + `getComputedStyle`) and narrowed non-passive `touchmove` listeners for vertical drawers;
  - Added style snapshot diffing in `reanimated-harmony` / `reanimated-tracker` to skip redundant synchronous DOM style flushes on unrelated re-renders;
  - Preferred `ADAPTIVE` HDS material in `ImmersiveTabBar`, tightened `gradientMask` height (`88 -> 68`), dropped `BlurStyle` on the API 22 fallback bar, explicitly configured ArkWeb `renderMode` (`ASYNC_RENDER`) / `overScrollMode` / `cacheMode`, deduped `Index.ets` `nativeTabBar` `@State` updates, and reset the tab bar ref on unmount;
  - Deferred `boot-route-preload` warmup to `2200ms` with touch/pointer/wheel/scroll quiet windows, visibility pausing, and automatic listener cleanup;
  - Added readiness-gated null caching in `expo-secure-store` (`isSecureStoreReady`), eliminated double `JSON.stringify`/`JSON.parse` in `OrcaHarmonyBridge` callbacks/events, and shared a transient boot rawfile cache between `precompileBootScript` and `onInterceptRequest`.
- **Zero-Invasive React Compiler Activation**:
  - Installed `oxc-transform-react@~0.152.0` in `web-adapter` `devDependencies` (zero `orca-upstream/` edits) and added `pnpm -C web-adapter install --frozen-lockfile` to `ci-verify.yml` and `harmony-release.yml`;
  - Added junction/realpath root handling and transformed/memoized file count logging, activating `reactCompilerEnabled: true` (3,381 transformed / 1,359 memoized files).
- **Version Bump**: Updated app version to `0.0.82.2` (`versionCode: 8202`).

---

## v0.0.82-hm.1

### 中文更新说明
- **同步上游 `v0.0.82`（`c92f0a287b1220aa5616fde97fac5081ab32b6d9`）全量功能**：
  - 全新首页体验与统一 Bot 文件夹视图；
  - `Activity` 调整至主底栏第 4 位（`Usage` 默认移入 `More`）；
  - 新增 `Tasks`「For you」视图与跨主机 `@ Bot` 提及能力；
  - 集成移动端崩溃报告双文件缓存存储机制。
- **鸿蒙零侵入适配与版本升级（`0.0.82.1` / `versionCode: 8201`）**：
  - `build-harmony-web.mjs` 将 `src/navigation/use-workspace-peer-route-support` 纳入 `FORCE_NATIVE_OVER_WEB`，调整 `react-native-reanimated` `AnimatedComponent` 单副本重定向至 `alias`，并补充 `@orca-upstream-workspace-peer-route`、`@orca-upstream-route-param-reader` 别名与 `harmony-route-shown.ts` 核心注入校验；
  - `harmony-route-shown.ts` 补齐 `RouteBackActiveContext` 导出，并与 `RouteShownContext`、`IsFocusedContext` 联合判定前台路由可见性；
  - `harmony-open-host-stack-route.ts` 新增 `applyWorkspacePeerDestination`，在同 `hostId` 与匹配 `executionHost` 时透传 `expectedPeerFingerprint`；
  - 补充 `ambient.d.ts` 类型声明、`vitest.config.ts` 别名及 `upstream-v082-compat.test.ts` 回归测试，覆盖底栏排序、预览底栏隔离、路由可见性、跨主机指纹校验、崩溃报告存储与横向 Bot 条防误触下拉刷新；
  - 保持 **Orcea** 品牌文案与图标、`["phone", "tablet", "2in1"]` 设备类型、无受限 ACL 权限，暂不接入 Push Kit。

### English What's Changed
- **Synced Upstream `v0.0.82` (`c92f0a287b1220aa5616fde97fac5081ab32b6d9`)**:
  - New Home experience with unified Bot folders;
  - Promoted `Activity` to primary tab slot 4 (moving `Usage` into `More` by default);
  - Added Tasks "For you" view and cross-host `@ Bot` mentions;
  - Inherited dual-file cached mobile crash reporting.
- **Zero-Invasive HarmonyOS Adaptation & Version Bump (`0.0.82.1` / `versionCode: 8201`)**:
  - Updated `build-harmony-web.mjs` to add `src/navigation/use-workspace-peer-route-support` to `FORCE_NATIVE_OVER_WEB`, route the `react-native-reanimated` `AnimatedComponent` redirect through `alias`, add `@orca-upstream-workspace-peer-route` and `@orca-upstream-route-param-reader` aliases, and assert `harmony-route-shown.ts` injection;
  - Exported `RouteBackActiveContext` in `harmony-route-shown.ts` and combined it with `RouteShownContext` and `IsFocusedContext`;
  - Added `applyWorkspacePeerDestination` in `harmony-open-host-stack-route.ts` to propagate `expectedPeerFingerprint` only for matching `hostId` and `executionHost`;
  - Added matching `ambient.d.ts` declarations, `vitest.config.ts` aliases, and `upstream-v082-compat.test.ts` covering tab order, preview tab bar isolation, route visibility, peer fingerprint propagation, crash-report cache files, and horizontal bot-strip pull-to-refresh blocking;
  - Preserved **Orcea** branding/icons, `["phone", "tablet", "2in1"]` device types, no restricted ACL permissions, and deferred Push Kit integration.

---

## v0.0.81-hm.5

### 中文更新说明
- **平板与二合一设备（`tablet` / `2in1`）适配**：
  - 在 `module.json5` 中启用 `2in1` 设备类型并设置最小窗口尺寸（`minWindowWidth: 360`、`minWindowHeight: 480`），适配大屏与自由窗口场景；
  - 协同优化 `EntryAbility`、`Index`、`ImmersiveTabBar`（增加 `maxWidth: 520` 约束与毛玻璃悬浮底栏样式优化）、`PastePromptSheet`（增加 `maxWidth: 480` 约束）及 `SystemBridge` 的多端布局与系统事件处理。
- **原创图标、独立品牌与合规更新**：
  - 替换应用主图标、前/背景分层图标、深色背景图与启动图资源（`app_icon.png`、`foreground.png`、`background.png`、`startIcon.png`）；
  - 更新隐私政策（`docs/PRIVACY_POLICY.md`）合规声明（先更新为“鲸航（CetDeck）”，随后随 `77a9e78` 应用资源、`PrivacyConsentDialog`、隐私政策与构建页 `<title>` 统一更新为 **Orcea**），同时将版本号同步至 `0.0.81.5`（`versionCode: 8105`）。
- **原生桥接稳定性、分块流式文件传输与测试扩充**：
  - `MediaBridge` 新增分块沙箱流式写入接口（`streamOpen` / `streamWrite` / `streamCommit` / `streamAbort`），并配合 `harmony-host-file-handoff` 避免大文件整包 base64 JSBridge 拷贝；同时加固相机采集可用性检测与无摄像头/取消/失败场景返回提示；
  - `StorageBridge` 增强错误信息格式化、目录递归创建与已存在判断、安全 base64 解码及嵌套缓存路径读写稳定性；
  - `NotificationBridge` 按资源标签动态解析应用名称作为通知默认标题；`ScanBridge` 新增摄像头与 ScanKit 支持性检测及更完整的取消/错误状态区分；
  - `OrcaHarmonyBridge` / `EntryAbility` / `Index` / `SystemBridge` / `harmony-app-state` 新增后台恢复信号（`app-resume` 耗时与挂起延迟过期信息）、系统内存压力告警分级节流与缓存清理、渲染进程挂起终止恢复，以及 `expo-network` 切换唤醒去重；
  - 同步优化 `expo-camera`、`expo-file-system`、`expo-image-picker`、`expo-notifications`、`harmony-document-opener`、`harmony-file-sharer`、`react-native-webview` 等适配层，新增 `web-adapter/src/__tests__/stability-and-streaming.test.ts` 并扩充 `shims.test.ts` 单元测试。
- **文档、应用市场测试链接与捐赠渠道**：
  - 将 `README.md` 切换为简体中文主文档，保留英文版 `README.en.md`，移除旧版 `README-HARMONY.md`；
  - 更新 `README.md` 与 `README.en.md` 中的华为应用市场邀请测试链接至 `v0.0.81.5 (8105)`；
  - 新增捐赠渠道与资助配置（`.github/FUNDING.yml` 与微信赞赏码 `docs/images/wechat-donate.png`）。

### English What's Changed
- **Tablet & 2-in-1 Device Adaptation**:
  - Enabled the `2in1` device type in `module.json5` with minimum window bounds (`minWindowWidth: 360`, `minWindowHeight: 480`) for larger displays and resizable windows;
  - Updated `EntryAbility`, `Index`, `ImmersiveTabBar` (including `maxWidth: 520` constraint and translucent blur floating bar styling), `PastePromptSheet` (`maxWidth: 480`), and `SystemBridge` for tablet/2-in-1 layout and lifecycle handling.
- **Original Icons, Branding & Compliance Updates**:
  - Replaced app icon, layered foreground/background icons (including dark background), and `startIcon` assets;
  - Updated privacy policy compliance wording in `docs/PRIVACY_POLICY.md` (first updated to `鲸航（CetDeck）`, then aligned across app localized strings, `PrivacyConsentDialog`, `docs/PRIVACY_POLICY.md`, and web shell `<title>` to **Orcea** in `77a9e78`), and bumped version metadata to `0.0.81.5` (`versionCode: 8105`).
- **Native Bridge Stability, Chunked Streaming & Expanded Tests**:
  - Added chunked sandbox write-stream APIs (`streamOpen` / `streamWrite` / `streamCommit` / `streamAbort`) in `MediaBridge` wired through `harmony-host-file-handoff` to avoid whole-file base64 JSBridge copies, and hardened camera availability/cancellation/error reporting;
  - Hardened `StorageBridge` with structured error formatting, recursive directory creation with existence checks, safe base64 decoding, and reliable nested cache-path file operations;
  - Updated `NotificationBridge` to resolve the localized app label as the default notification title, and `ScanBridge` to check camera & ScanKit availability with clearer cancel/error states;
  - Added background-resume revival signals (`backgroundDurationMs`, `suspendDelayExpired`), throttled system memory-pressure warnings with cache eviction, ArkWeb render-hang termination/recovery, and `expo-network` handover listener deduping across `OrcaHarmonyBridge`, `EntryAbility`, `Index`, `SystemBridge`, and `harmony-app-state`;
  - Updated `expo-camera`, `expo-file-system`, `expo-image-picker`, `expo-notifications`, `harmony-document-opener`, `harmony-file-sharer`, and `react-native-webview` shims, added `web-adapter/src/__tests__/stability-and-streaming.test.ts`, and expanded `shims.test.ts`.
- **Docs, AppGallery Invite-Test Link & Donation Channels**:
  - Switched `README.md` to Simplified Chinese, preserved English documentation in `README.en.md`, and removed the stale `README-HARMONY.md`;
  - Updated the Huawei AppGallery invite-test link in `README.md` and `README.en.md` for `v0.0.81.5 (8105)`;
  - Added donation/funding configuration (`.github/FUNDING.yml` and `docs/images/wechat-donate.png`).

---

## v0.0.81-hm.3

### 中文更新说明
- **鸿蒙手势、动画与原生交互全面升级**：
  - 新增并强化 `gesture-handler` 与 `reanimated` 鸿蒙适配层，支持垂直抽屉顶部防误触、长按滚动容器手势协调及共享值回调跟踪；
  - 新增原生体验下拉刷新控件（`harmony-refresh-control`）、弹窗焦点陷阱（`harmony-modal-focus-trap`）、侧滑返回栈接管（`harmony-back-claim`）以及悬浮底栏与安全区动态联动（`harmony-home-overlay-inset` / `harmony-expo-safe-area-provider` / `harmony-side-safe-area`）。
- **软键盘避让与输入体验优化**：
  - 新增完整软键盘避让与兜底避让机制（`harmony-keyboard` / `harmony-keyboard-avoiding-view` / `harmony-fallback-keyboard-avoidance` / `harmony-keyboard-close-blur`），优化中文输入法组合输入态（`harmony-live-input-composing-range`）与行内文本选择体验。
- **原生桥接与系统能力增强**：
  - 全面加固 `AudioBridge`、`MediaBridge`、`NotificationBridge`、`StorageBridge`、`SystemBridge`、`OrcaHarmonyBridge`、`EntryAbility`、`Index` 及 `ImmersiveTabBar` / `PastePromptSheet` / `PrivacyConsentDialog`；
  - 补全原生弹窗（`Alert`）、系统分享（`Share`）、无障碍（`AccessibilityInfo`）、深度链接（`Linking`）、宿主文件交接、内嵌视觉帧授权、反馈提交与亮暗色外观同步等适配能力。
- **多轮审计加固与测试扩充**：完成多轮红队审计与回归修复，新增 6 组单元测试文件覆盖导航、手势、刷新、键盘避让、安全区、文件系统与原生桥接等关键链路。

### English What's Changed
- **Upgraded Gestures, Animations & Native Interactions**:
  - Added and hardened HarmonyOS `gesture-handler` and `reanimated` shims with vertical-drawer top-drag guards, long-press scroll container coordination, and shared-value callback tracking;
  - Added native-feel pull-to-refresh (`harmony-refresh-control`), modal focus trap (`harmony-modal-focus-trap`), predictive back-stack handling (`harmony-back-claim`), and dynamic bottom-bar / safe-area inset coordination (`harmony-home-overlay-inset`, `harmony-expo-safe-area-provider`, `harmony-side-safe-area`).
- **Keyboard Avoidance & Input Polish**:
  - Added full keyboard occlusion & fallback avoidance shims (`harmony-keyboard`, `harmony-keyboard-avoiding-view`, `harmony-fallback-keyboard-avoidance`, `harmony-keyboard-close-blur`), IME composing-range handling (`harmony-live-input-composing-range`), and inline text selection support.
- **Native Bridge & System Capability Enhancements**:
  - Hardened `AudioBridge`, `MediaBridge`, `NotificationBridge`, `StorageBridge`, `SystemBridge`, `OrcaHarmonyBridge`, `EntryAbility`, `Index`, `ImmersiveTabBar`, `PastePromptSheet`, and `PrivacyConsentDialog`;
  - Added/enhanced native `Alert`, `Share`, `AccessibilityInfo`, `Linking`, host file handoff, visual-frame grant, mobile feedback posting, shared agent cloud, and light/dark appearance synchronization shims.
- **Multi-Round Audit Hardening & Expanded Test Suite**: Completed multiple red-team audit fix rounds with 6 new unit test suites covering navigation, gestures, pull-to-refresh, keyboard avoidance, safe areas, virtual filesystem, and native bridges.

---

## v0.0.81-hm.2

### 中文更新说明
- **新增蜂窝网络与远程中继（Relay）完整支持**：在原生 `SystemBridge` 新增基于 `@kit.NetworkKit` 的 `network.relayResolve` 桥接，绕过 ArkWeb 跨域预检（CORS）限制，直接通过原生 HTTPS POST 解析 `/v1/resolve`（同时兼容中国大陆前门中继回退）。
- **传输层与网络切换优化**：为上游非 UI 传输、配对与中继模块注入定向 `Platform.OS === 'harmony'` 适配层；Relay WebSocket 启用 `binaryType = 'arraybuffer'` 消除逐帧异步 Blob 解码开销；修复首次 Wi-Fi 与蜂窝网络切换时的连接唤醒基线，并新增 7 项蜂窝中继单元测试（24/24 通过）。
- **AGC 审核合规优化**：在扫码桥接 `ScanBridge` 中关闭系统相册选择入口（`enableAlbum: false`），规避华为云测 BPTA 视频解码功耗误报（用户仍可直接粘贴配对码）。

### English What's Changed
- **Full Cellular & Remote Relay Support**: Added a native `@kit.NetworkKit`-backed `network.relayResolve` bridge in `SystemBridge` to execute scoped HTTPS `POST /v1/resolve` requests directly, bypassing ArkWeb CORS preflight restrictions (including mainland China front-door relay fallback).
- **Transport & Network Handover Improvements**: Injected a scoped `Platform.OS === 'harmony'` shim for upstream non-UI transport, pairing, and relay modules; switched Relay WebSocket to `binaryType = 'arraybuffer'` to eliminate per-frame async Blob decoding overhead; stabilized Wi-Fi ↔ Cellular connectivity revival handoffs with 7 new unit tests (24/24 passing).
- **AGC Compliance Polish**: Disabled the system album picker inside ScanKit (`enableAlbum: false`) to prevent AGC cloud-test BPTA false-positive video-codec power alerts (pairing codes can still be pasted directly).

---

## v0.0.81-hm.1

### 中文更新说明
- **建立上游同步版本号规范**：采用 `<上游版本>-hm.<鸿蒙修订号>` 体系（同步跟踪官方 `stablyai/orca` 移动端 `v0.0.81`，`app.json5` 为 `0.0.81.1 / 8101`，兼容基线 `HarmonyOS 6.0.2 / API 22+`）。
- **全量零侵入上游打包**：完整编译打包上游全部 42+ 移动端路由（41 个路由按需代码分割与空闲预热），零上游源码修改，自动继承 Bots、群聊、Diff、xterm 终端、Usage、Tasks、Automations 等全部官方功能。
- **零受限权限与鸿蒙原生体验**：
  - 剪贴板读取采用鸿蒙官方安全控件 `PasteButton`（`PastePromptSheet`），无需申请受限 ACL 权限，兼容个人自签与华为 AppTest 开放式测试审核；
  - 集成鸿蒙沉浸光感悬浮底栏（`ImmersiveTabBar` / `HdsTabs`）、亮暗色分层应用图标、桌面长按快捷方式（扫码配对 / Bots / Agents）、云备份扩展（`EntryBackupAbility`）与悬浮窗安全区适配；
  - 新增首次启动《隐私政策与用户协议》合规弹窗并收敛最小权限（移除未使用的相机权限，扫码直接调用系统 ScanKit）。

### English What's Changed
- **Upstream-Tracking Versioning Policy**: Adopted `<upstreamVersion>-hm.<harmonyRevision>` versioning (tracking official `stablyai/orca` Mobile `v0.0.81`, `app.json5` `0.0.81.1 / 8101`, targeting `HarmonyOS 6.0.2 / API 22+`).
- **Non-Invasive Full-Feature Upstream Bundling**: Bundles all 42+ official Orca Mobile routes (41 code-split with idle warmup) with zero upstream edits — automatically inheriting Bots, Group Chat, Diff, xterm Terminal, Usage, Tasks, and Automations.
- **Zero Restricted ACL Permissions & Native HarmonyOS Experience**:
  - Clipboard reads use HarmonyOS's official `PasteButton` security component (`PastePromptSheet`) with zero restricted ACL permissions, compatible with both personal re-signing and Huawei AppTest review;
  - Added native Immersive Light Sense floating tab bar (`ImmersiveTabBar` / `HdsTabs`), light/dark layered app icons, home-screen shortcuts (Pair / Bots / Agents), cloud backup extension (`EntryBackupAbility`), and floating-window safe-area handling;
  - Added first-launch Privacy Policy & User Agreement consent dialog and minimized declared permissions (removed unused camera permission; QR scanning uses system ScanKit directly).
