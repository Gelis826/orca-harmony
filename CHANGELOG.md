# Changelog / 更新日志

All notable HarmonyOS NEXT releases of **Orca HarmonyOS NEXT** are documented here in Chinese and English.  
本文档以中英双语记录 **Orca HarmonyOS NEXT** 各正式版本的变更内容，并由 GitHub Release 工作流自动提取生成版本说明。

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
