<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/logo-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/logo-light.png" />
    <img src="./docs/assets/logo-light.png" width="120" height="120" alt="Orcea Logo" />
  </picture>

  <h1>Orcea</h1>

  <p><strong>基于 stablyai/orca Mobile 的 HarmonyOS NEXT 社区客户端</strong><br />零侵入全量上游跟踪 · 端到端加密协作 · 手机 / 平板 / 二合一</p>

  <p>
    <img src="https://img.shields.io/badge/Version-v0.0.85--hm.1_(0.0.85.1)-0A59F7?style=flat-square" alt="Version v0.0.85-hm.1" />
    <img src="https://img.shields.io/badge/HarmonyOS_NEXT-API_22%2B_%2F_26-16A34A?style=flat-square" alt="HarmonyOS NEXT API 22+ / 26" />
    <img src="https://img.shields.io/badge/Devices-Phone_%7C_Tablet_%7C_2in1-6366F1?style=flat-square" alt="Phone Tablet 2in1" />
    <img src="https://img.shields.io/badge/License-MIT-F59E0B?style=flat-square" alt="MIT License" />
  </p>

  <p>
    <strong>简体中文</strong> | <a href="./README.en.md">English</a>
  </p>

  <p>
    <a href="#界面预览harmonyos-next">界面预览</a> ·
    <a href="#核心特性">核心特性</a> ·
    <a href="#能力对齐矩阵">能力矩阵</a> ·
    <a href="#下载与安装">下载安装</a> ·
    <a href="#架构与目录结构">架构目录</a> ·
    <a href="#本地开发与版本管理">本地开发</a> ·
    <a href="#support--donate">赞赏与支持</a>
  </p>
</div>

---

**Orcea**（应用包名 `dev.orca.hm`）是基于 [`stablyai/orca`](https://github.com/stablyai/orca) Mobile 的 **HarmonyOS NEXT（HarmonyOS 6，API 22+ / `6.0.2(22)`，Stage 模型，ArkTS）** 非官方社区适配工程。项目严格遵循**零侵入全量上游跟踪架构**，无需 Fork 或修改上游源码，即可直接编译打包上游全部移动端路由与能力，并完整适配 **手机（`phone`）、平板（`tablet`）与二合一设备（`2in1`）**。

> **非官方独立声明**：本项目为基于 MIT 开源协议项目 [`stablyai/orca`](https://github.com/stablyai/orca) 的独立社区适配作品，与 Lovecast Inc. / Stably AI 无隶属、合作或商标授权关系。
>
> **华为应用市场邀请测试（免配置推荐）**：[点击加入鸿蒙应用市场邀请测试并下载安装](https://appgallery.huawei.com/link/invite-test-wap?taskId=0808a1cc460501c72fa02341bad58517&invitationCode=8ZFImAiYaRh) — 免录账号直加，打开链接即可加入测试并直接从应用市场下载安装，无需自行编译或重签名（最新构建与未签名 `.hap` 包亦同步发布于 [GitHub Releases](https://github.com/Gelis826/orca-harmony/releases)）。
>
> **相关文档**：[更新日志（CHANGELOG.md）](./CHANGELOG.md) · [隐私政策（docs/PRIVACY_POLICY.md）](./docs/PRIVACY_POLICY.md) · [开源协议（LICENSE）](./LICENSE)

---

## 界面预览（HarmonyOS NEXT）

搭载原创浅色拉丝银 / 深色拉丝钛金双态分层应用图标、4 层冷启动浅深自适应防闪黑过渡与鸿蒙沉浸光感悬浮底栏（`ImmersiveTabBar`）：

<table>
  <tr>
    <td align="center"><img src="./docs/screenshots/home-light.jpg" width="220" alt="动态首页（浅色）" /><br /><sub>动态首页（浅色）</sub></td>
    <td align="center"><img src="./docs/screenshots/home-dark.jpg" width="220" alt="动态首页（深色）" /><br /><sub>动态首页（深色）</sub></td>
    <td align="center"><img src="./docs/screenshots/usage-dark.jpg" width="220" alt="使用情况（深色）" /><br /><sub>使用情况（深色）</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/sessions-light.jpg" width="220" alt="会话与工作区列表" /><br /><sub>会话与工作区列表</sub></td>
    <td align="center"><img src="./docs/screenshots/bots-light.jpg" width="220" alt="Bots 列表与讨论组" /><br /><sub>Bots 列表与讨论组</sub></td>
    <td align="center"><img src="./docs/screenshots/settings-light.jpg" width="220" alt="设置页（v0.0.85.1）" /><br /><sub>设置页（v0.0.85.1）</sub></td>
  </tr>
</table>

---

## 核心特性

### 1. 零侵入全量跟踪上游（同步至 `v0.0.85`）
- 不 Fork、不修改 `orca-upstream/`，通过 `web-adapter/` 编译打包上游全部 **46 个移动端路由**（**45 个路由按需代码分割**与空闲预热），并零侵入启用 React Compiler（`oxc-transform-react`）自动记忆化优化。
- 自动继承上游全部官方功能：动态首页、统一 Bot 文件夹、Bots 群聊与跨主机 `@ Bot` 提及、工作区会话、代码 Diff 审阅、xterm 交互式终端、`::orca-visual` 内嵌视图、使用情况（Usage）、任务（Tasks For you）、自动化（Automations）及视频保存至相册（`v0.0.85`）。

### 2. 双通道端到端加密与原生网络链路
- **端到端加密（E2EE）**：采用 Curve25519 / XSalsa20-Poly1305 / HKDF-SHA256 v2 / WebCrypto AES-256-GCM 与桌面端字节级兼容，配对密钥持久化于 `@kit.AssetStoreKit` 硬件级安全存储。
- **局域网直连 + 蜂窝/远程中继**：局域网 `ws://` 强制 `arraybuffer` 二进制帧解码；远程 `wss://` 经原生 `@kit.NetworkKit` `WebSocketBridge` 携带建连认证头单次握手，配合池化 `RemoteCommunicationKit`（`rcp.Session`）与 1 秒竞速回退的 `/v1/resolve` 桥接绕过 ArkWeb CORS 限制，支持 Wi-Fi 与蜂窝切换自动重连。

### 3. 浅/深双态视觉、4 层冷启动防闪黑与多端适配
- **原创双态分层图标**：提供浅色拉丝银与深色拉丝钛金双态分层图标（`layered_image` 前/背景分层与启动图标），跟随系统深浅色切换。
- **4 层冷启动防闪黑 / 防白闪**：全链路对齐 `StartWindow`（`color.json`）、`EntryAbility` / `SystemBridge` 窗口底色、`Index.ets` 容器与 ArkWeb 背景及首屏引导 HTML（浅色 `#FFFFFF` / 深色 `#0A0A0A`），消除冷启动瞬间闪烁。
- **三端形态与原生体验**：完整支持手机（`phone`）、平板（`tablet`）与二合一设备（`2in1`，最小窗口 `360×480`）；集成 `ImmersiveTabBar` 悬浮底栏、桌面长按快捷方式、`orca://` 深度链接、软键盘避让与中文输入法组合态优化、原生感下拉刷新与侧滑返回栈联动。

### 4. 零受限 ACL 权限的原生媒体、文件与语音桥接
- **图片 / 视频保存与流式传输**：接入 `PhotoViewPicker`、`DocumentViewPicker`、`@kit.PreviewKit` 与 `@kit.ShareKit`；通过分块沙箱流式写入（`streamOpen` / `streamWrite` / `streamCommit` / `streamAbort`）与 `showAssetsCreationDialog`（`PhotoType.IMAGE` / `PhotoType.VIDEO`），零受限权限支持图片与 `.mp4`/`.m4v`/`.mov`/`.webm` 视频预览、分享与存相册。
- **安全控件与合规设计**：仅声明 4 项基础权限（`INTERNET`、`GET_NETWORK_INFO`、`VIBRATE`、`MICROPHONE`），剪贴板通过官方 `PasteButton` 安全控件单次授权读取，扫码直接调用 `@kit.ScanKit` 系统界面；内置首启《隐私政策与用户协议》合规弹窗（`PrivacyConsentDialog`）与双语法律文档半模态（`LegalDocumentSheet`）。

---

## 能力对齐矩阵

| 功能模块 | HarmonyOS NEXT 实现方式 | 当前状态 |
| :--- | :--- | :--- |
| **桌面端配对（扫码 + 粘贴）** | `@kit.ScanKit` 系统扫一扫（关闭相册入口规避功耗误报）+ `PasteButton` 安全粘贴 + `orca://` 深度链接 | ✅ 开箱即用 |
| **E2EE 加密与帧解码** | `tweetnacl` + HKDF-SHA256 v2 + WebCrypto AES-256-GCM + 原生 Base64 / 流式 Gzip 解码 | ✅ 与桌面端兼容 |
| **局域网直连 & 蜂窝/远程中继** | 原生 `WebSocketBridge`（`@kit.NetworkKit`）+ 池化 `rcp.Session` `/v1/resolve` 竞速桥接 + 断网切换重连 | ✅ 开箱即用 |
| **交互式终端与富文本对话** | 上游 `TerminalWebView`（`@xterm/xterm`）、Mermaid 图表、KaTeX 公式、代码 Diff、`::orca-visual` | ✅ 开箱即用 |
| **图片 / 视频预览、分享与存相册** | `PhotoViewPicker` / `DocumentViewPicker` / 分块沙箱流式传输 / `showAssetsCreationDialog`（图 & 视频）/ `@kit.ShareKit` / `@kit.PreviewKit` | ✅ 开箱即用 |
| **安全凭证与持久化存储** | `@kit.AssetStoreKit` 硬件级安全存储（失败自动降级）+ `@kit.ArkData` Preferences + `@kit.CoreFileKit` | ✅ 开箱即用 |
| **语音听写（发往桌面端）** | `@kit.AudioKit` `AudioCapturer`（16kHz 单声道 PCM16LE 实时流式采集） | ✅ 开箱即用 |
| **外观 / 避让 / 震动 / 常亮 / 返回栈** | 4 层冷启动浅深自适应 + `getWindowAvoidArea` + `keyboardHeightChange` + `vibrator` + `onBackPress` | ✅ 开箱即用 |
| **本地前台通知 & 远程推送** | `@kit.NotificationKit` 应用内本地通知已开箱即用；**暂未接入 `@kit.PushKit` 远程离线推送**（`NotificationBridge.ets` 已预留扩展点） | ⚠️ 仅支持前台/本地通知 |

---

## 下载与安装

### 方式 A：华为应用市场邀请测试（推荐，免配置）

点击 [华为应用市场邀请测试链接](https://appgallery.huawei.com/link/invite-test-wap?taskId=0808a1cc460501c72fa02341bad58517&invitationCode=8ZFImAiYaRh) 即可免录账号直接加入测试，并从华为应用市场下载安装。

### 方式 B：GitHub Releases 未签名 `.hap`（免 DevEco Studio）

1. 前往仓库 [GitHub Releases](https://github.com/Gelis826/orca-harmony/releases) 下载最新 `orca-harmony-v*-unsigned.hap`（当前最新：`v0.0.85-hm.1`）。
2. 在鸿蒙设备上开启「设置 → 系统 → 开发者选项 → USB 调试 / 无线调试」。
3. 使用社区重签名工具（如 `HapSign`、`auto-installer`）配合你的个人华为开发者账号重签名并安装。

### 方式 C：在 DevEco Studio 中源码构建

**环境要求**：
- DevEco Studio（含 HarmonyOS 6 / API 22+ `6.0.2(22)` ~ `26.0.1` SDK、`hvigor`、`ohpm`、`hdc`）
- 运行 HarmonyOS NEXT（`6.0.2(22)` 及以上）的华为手机 / 平板 / 二合一设备，并开启 USB 或无线调试
- 个人华为开发者账号（免费账号即可完成真机自动调试签名）

**操作步骤**：
1. 先按下方 [本地开发与版本管理](#本地开发与版本管理) 同步上游并构建 Web 产物至 `harmony-app/entry/src/main/resources/rawfile/web/`。
2. 启动 DevEco Studio，打开本仓库下的 `harmony-app` 目录，等待 `ohpm` 同步完成。
3. 连接设备后，进入 **File → Project Structure → Signing Configs**，勾选 **Automatically generate signature** 登录华为开发者账号并应用。
   - *提示*：若提示包名冲突，可在 `harmony-app/AppScope/app.json5` 中将 `bundleName`（默认 `dev.orca.hm`）修改为你自己的唯一包名后重新签名。
4. 选择目标设备点击 **Run (`entry`)** 直接安装运行；或选择 **Build → Build Hap(s)/APP(s) → Build Hap(s)** 导出 `.hap`。

### 方式 D：命令行一键构建、签名与安装

```bash
node scripts/deploy-harmony.mjs
```

该脚本会按顺序自动完成：
1. 重建 `web-adapter` Bundle、`tsc --noEmit` 类型检查、Vitest 单元测试及鸿蒙工程审计；
2. 调用 `hvigorw` 编译 `release` 未签名包至 `dist/orca-harmony-release-unsigned.hap`；
3. 若本机已配置 `harmony-app/signing/signing.local.json`，调用 `hap-sign-tool.jar` 自动签出 `dist/orca-hm-release-signed.hap`；
4. 若检测到已连接的 USB / 无线调试设备，自动执行 `hdc install -r` 覆盖安装并重启应用。

常用可选参数：
- `node scripts/deploy-harmony.mjs --mode debug`：构建 Debug 包
- `node scripts/deploy-harmony.mjs --skip-web`：跳过 Web 层重建与校验
- `node scripts/deploy-harmony.mjs --install-only`：仅对已有未签名包执行签名与安装
- `node scripts/package-release.mjs`：生成带版本号的未签名 `.hap`、`SHA256SUMS.txt` 与 `RELEASE_NOTES.md`，用于 GitHub Releases / 华为 AppTest 提审

如需启用本地自动签名，可在 `harmony-app/signing/` 下新建 `signing.local.json`（已被 `.gitignore` 忽略，**严禁入库**）：

```json
{
  "keystoreFile": "orca-harmony.p12",
  "keystorePwd": "<你的 keystore 密码>",
  "keyAlias": "<你的 keyAlias>",
  "keyPwd": "<你的 key 密码>",
  "appCertFile": "orca-harmony-debug.cer",
  "profileFile": "orca-hm-debug.p7b",
  "bundleName": "dev.orca.hm",
  "hdcTarget": "192.168.x.x:port"
}
```

### 快速配对桌面端 Orca

1. 在电脑上打开桌面端 **Orca**，进入 **Settings → Mobile**，展示配对二维码或配对码。
2. 在鸿蒙设备上打开 **Orcea**，首次启动阅读并同意《隐私政策与用户协议》。
3. 点击扫码配对（调用系统扫一扫 `@kit.ScanKit`），或点击粘贴配对码（通过系统安全控件 `PasteButton` 单次授权读取），也可直接通过 `orca://` 深度链接唤起配对。

---

## 架构与目录结构

项目采用**零侵入三层架构**，上游 `stablyai/orca` 更新时无需维护 Fork 分支：

```text
orca-harmony/
├── orca-upstream/                          # 上游 stablyai/orca 源码（通过 scripts/sync-upstream.mjs 同步，不入库）
│   ├── mobile/                             # 上游 React Native / Expo 移动端源码与依赖
│   └── src/shared/                         # 桌面端与移动端共享协议与 E2EE 算法
├── web-adapter/                            # 薄适配层、原生模块 Shim 与构建/校验工具
│   ├── scripts/
│   │   ├── build-harmony-web.mjs           # 全量 46 路由 esbuild + React Compiler 打包 -> rawfile/web/
│   │   └── audit-harmony-project.mjs       # HarmonyOS JSON5 / ArkTS / JSBridge 1:1 契约审计
│   └── src/
│       ├── bridge/                         # JSBridge 协议定义与异步/事件客户端
│       ├── entry/                          # SPA 独立入口（E2EE 绑定、安全区、键盘高度同步）
│       ├── shims/                          # Expo / React Native 原生模块鸿蒙适配层
│       └── __tests__/                      # E2EE 线协议、JSBridge、中继、手势、视频保存与冷启动单测（Vitest）
├── harmony-app/                            # HarmonyOS NEXT 原生壳工程（ArkTS / Stage 模型）
│   ├── build-profile.json5                 # compatibleSdkVersion: 6.0.2(22), targetSdkVersion: 26.0.1
│   ├── AppScope/                           # 应用包名（dev.orca.hm）、版本号与浅/深双态分层图标
│   └── entry/src/main/
│       ├── module.json5                    # 4 项最小权限声明、phone/tablet/2in1、orca:// 深度链接
│       ├── resources/
│       │   ├── base|dark|zh_CN|en_US/      # 浅深双态图标/底色、中英双语资源与桌面快捷方式配置
│       │   └── rawfile/web/                # 构建生成的生产级 Web Bundle（不入库）
│       └── ets/
│           ├── entryability/               # EntryAbility（沉浸窗口、多端适配、安全区、冷启动主题、orca:// 唤起）
│           ├── entrybackupability/         # EntryBackupAbility（云备份扩展）
│           ├── pages/Index.ets             # ArkWeb 容器、虚拟 HTTPS 拦截器、返回手势与 JSBridge 注入
│           ├── components/                 # ImmersiveTabBar / PastePromptSheet / PrivacyConsentDialog / LegalDocumentSheet
│           ├── constants/                  # AppBrandConfig（独立品牌与合规配置）
│           └── bridge/                     # OrcaHarmonyBridge / WebSocket / Scan / Storage / Media / Audio / System / Notification
├── scripts/                                # 上游同步、版本同步、一键构建部署与发版打包脚本
└── docs/                                   # 双态 Logo、真机截图、隐私政策、赞赏码与 AGC 合规网页
```

---

## 本地开发与版本管理

### 1. 同步上游源码与安装依赖

```bash
node scripts/sync-upstream.mjs
pnpm -C orca-upstream/mobile install --frozen-lockfile
pnpm -C web-adapter install --frozen-lockfile
```

### 2. 构建并校验 Web 适配层

```bash
pnpm -C web-adapter run verify
```

该命令会依次执行：
- `build`：将全量 **46 个路由**（45 个按需代码分割，启用 React Compiler）打包至 `harmony-app/entry/src/main/resources/rawfile/web/`
- `typecheck`：TypeScript 严格类型检查（`tsc --noEmit`）
- `test`：运行 Vitest 单元测试（覆盖 E2EE 线协议、JSBridge、蜂窝中继、原生 Shim、手势、视频保存、冷启动主题与稳定性）
- `audit`：校验 HarmonyOS JSON5 配置、ArkTS 语法、安全策略与 JSBridge 1:1 契约

### 3. 版本号规范

项目版本唯一真相源为 [`harmony-version.json`](./harmony-version.json)（当前跟踪上游 `0.0.86`，`harmonyRevision: 1`，派生应用版本 `0.0.86.1` / `versionCode: 8601`，`oh-package.json5` 为 `0.0.86-hm.1`），通过 `scripts/sync-version.mjs` 统一维护：

```bash
node scripts/sync-version.mjs          # 同步上游版本号后更新派生文件
node scripts/sync-version.mjs --bump   # 上游版本不变时递增鸿蒙修订号
node scripts/sync-version.mjs --check  # 校验各清单文件版本号一致性
```

### 4. 可选扩展：自行接入华为 Push Kit 离线推送

本仓库默认版本**暂未接入** `@kit.PushKit` 远程离线推送（应用内本地通知与活跃期实时同步已开箱即用）。如需自行构建并启用杀进程离线推送：
1. 在 [AppGallery Connect](https://developer.huawei.com/consumer/cn/service/josp/agc/index.html) 创建 HarmonyOS 应用并开通 **Push Kit**。
2. 将 `agconnect-services.json` 放入 `harmony-app/AppScope/resources/rawfile/`，并在 `harmony-app/entry/src/main/module.json5` 中配置 `client_id` metadata。
3. 在 `harmony-app/entry/src/main/ets/bridge/NotificationBridge.ets` 的 `getPushToken()` 中接入 `@kit.PushKit` 的 `pushService.getToken()`。
4. 在桌面端 / 中继推送网关侧接入华为 Push Kit REST v3 下发接口。

---

## 隐私与安全说明

- **同意前置合规**：首次启动弹出《隐私政策与用户协议》同意弹窗，用户同意前不发起业务连接；应用内可随时在「设置 → 关于」查阅完整隐私政策、用户协议与开源许可声明。
- **零受限 ACL 权限**：`harmony-app/entry/src/main/module.json5` 仅声明 4 项最小标准权限（`INTERNET`、`GET_NETWORK_INFO`、`VIBRATE`、`MICROPHONE`），剪贴板读取走官方 **`PasteButton` 安全控件**，保存图片/视频至相册走 **`showAssetsCreationDialog`**，扫码直接调用 **`@kit.ScanKit`** 系统界面。
- **端到端加密与零诊断上报**：所有配对密钥、对话消息、终端输出与附件仅在你的设备与已配对电脑之间加密传输，且已切断向原上游反馈域名的诊断上报；详见 [隐私政策（docs/PRIVACY_POLICY.md）](./docs/PRIVACY_POLICY.md)。
- **签名与凭据隔离**：切勿提交 `harmony-app/signing/`、`*.p12`、`*.cer`、`*.csr`、`*.p7b` 或 `agconnect-services.json`（均已在 `.gitignore` 中排除）。

---

<a id="support--donate"></a>

## 赞赏与支持

如果 **Orcea（Orca HarmonyOS NEXT）** 对你的日常协作开发有所帮助，欢迎通过微信扫码赞赏，支持项目持续维护与上游版本跟踪。感谢每一份支持！

<p align="left">
  <img src="./docs/images/wechat-donate.png" width="240" alt="微信赞赏码" />
</p>

---

## 个人鸿蒙原生应用系列

- **Orcea**（本仓库）：基于 `stablyai/orca` Mobile 的 HarmonyOS NEXT 社区适配客户端（零侵入上游跟踪 · 端到端加密协作）
- **Cloudrea**（姊妹应用，纯 ArkTS + ArkUI V2）：纯血鸿蒙原生多协议个人云盘客户端，支持 Cloudreve V4 / Nextcloud / 通用 WebDAV 与系统相册自动增量备份

---

## 上游致谢与开源协议

- 感谢上游开源项目 [`stablyai/orca`](https://github.com/stablyai/orca)（Copyright (c) 2026 Lovecast Inc.，MIT License）。
- 本项目基于 **MIT License** 开源，完整条款见 [LICENSE](./LICENSE)。
