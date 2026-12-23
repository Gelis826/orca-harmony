# Orca HarmonyOS NEXT（Orcea）

**简体中文** | [English](./README.en.md)

基于 [`stablyai/orca`](https://github.com/stablyai/orca) Mobile 的 **HarmonyOS NEXT（HarmonyOS 6，API 22+ / `6.0.2(22)`，Stage 模型，ArkTS）** 非官方社区适配工程，应用名为 **Orcea**。项目采用**零侵入全量上游跟踪架构**，无需 Fork 或修改上游源码，即可直接复用官方全部移动端页面与核心能力，并已完成手机（`phone`）、平板（`tablet`）与二合一设备（`2in1`）适配。

> **非官方声明**：本项目为基于 MIT 开源协议项目 [`stablyai/orca`](https://github.com/stablyai/orca) 的独立社区适配作品，与 Lovecast Inc. / Stably AI 无隶属、合作或商标授权关系。
>
> **华为应用市场邀请测试（免配置推荐）**：[点击加入鸿蒙应用市场邀请测试并下载安装](https://appgallery.huawei.com/link/invite-test-wap?taskId=8984582710f62365eddb75be9ff82f2f&invitationCode=8ZFImAiYaRh) — 免录账号直加，打开链接即可直接加入测试并从应用市场下载安装，无需自行编译或重签名（当前邀请测试版本：`0.0.82.1` / `8201`）。
>
> **相关文档**：[更新日志（CHANGELOG.md）](./CHANGELOG.md) · [隐私政策（PRIVACY_POLICY.md）](./docs/PRIVACY_POLICY.md) · [开源协议（LICENSE）](./LICENSE)

---

## 真机实拍效果（HarmonyOS NEXT）

<table>
  <tr>
    <td align="center"><img src="./docs/screenshots/home-light.jpg" width="220" alt="动态首页（浅色）" /><br /><sub>动态首页（浅色）</sub></td>
    <td align="center"><img src="./docs/screenshots/home-dark.jpg" width="220" alt="动态首页（深色）" /><br /><sub>动态首页（深色）</sub></td>
    <td align="center"><img src="./docs/screenshots/usage-dark.jpg" width="220" alt="使用情况（深色）" /><br /><sub>使用情况（深色）</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/sessions-light.jpg" width="220" alt="会话列表" /><br /><sub>会话列表</sub></td>
    <td align="center"><img src="./docs/screenshots/bots-light.jpg" width="220" alt="Bots 列表" /><br /><sub>Bots 列表</sub></td>
    <td align="center"><img src="./docs/screenshots/settings-light.jpg" width="220" alt="设置页" /><br /><sub>设置页</sub></td>
  </tr>
</table>

---

## 核心特性与鸿蒙适配亮点

- **零侵入全量功能复用**：完整编译打包上游 45 个移动端路由（44 个路由按需代码分割），自动继承新首页、统一 Bot 文件夹、Bots 群聊、代码 Diff、xterm 交互式终端、使用情况（Usage）、任务（Tasks For you）、自动化（Automations）与崩溃报告等官方功能。
- **双通道端到端加密（E2EE）**：支持局域网直连（`ws://`，已开启 `MixedMode.All`）与蜂窝/远程中继（`wss://`），并内置基于 `@kit.NetworkKit` 的原生 `/v1/resolve` 桥接绕过 ArkWeb CORS 限制；采用 Curve25519 / XSalsa20-Poly1305 / HKDF-SHA256 v2 / WebCrypto AES-256-GCM 加密，与桌面端字节级兼容。
- **多形态设备与鸿蒙原生体验**：支持手机、平板与二合一设备；集成沉浸光感悬浮底栏（`ImmersiveTabBar`）、分层亮暗色图标、桌面长按快捷方式（扫码配对 / Bots / 会话）、`orca://` 深度链接、软键盘避让与中文输入法组合输入优化、下拉刷新、侧滑返回栈联动以及深浅色外观同步。
- **零受限 ACL 权限**：仅声明 4 项基础权限（`INTERNET`、`GET_NETWORK_INFO`、`VIBRATE`、`MICROPHONE`），剪贴板读取走系统安全控件 `PasteButton`，保存图片走 `showAssetsCreationDialog`，扫码直接调用 `@kit.ScanKit` 系统界面（不申请后台相机权限）。

### 能力对齐矩阵

| 功能模块 | HarmonyOS NEXT 实现方式 | 当前状态 |
| :--- | :--- | :--- |
| **桌面端配对（扫码 + 粘贴）** | `@kit.ScanKit`（系统扫一扫，关闭相册入口以规避云测功耗误报）+ `PasteButton` 安全粘贴 + `orca://` 深度链接 | ✅ 开箱即用 |
| **E2EE 加密与帧解码** | `tweetnacl` + HKDF-SHA256 v2 + WebCrypto AES-256-GCM + `fflate` Gzip/UTF-8 解码（已通过线协议单测） | ✅ 与桌面端兼容 |
| **局域网直连 & 蜂窝/远程中继** | ArkWeb 原生 WebSocket（`ws://` / `wss://`）+ `@kit.NetworkKit` 原生 `/v1/resolve` 桥接与网络切换重连感知 | ✅ 开箱即用 |
| **交互式终端与富文本对话** | 上游 `TerminalWebView.web.tsx`（`@xterm/xterm` + WebGL/Unicode11）、Mermaid 图表、KaTeX 公式、Diff 审阅 | ✅ 开箱即用 |
| **安全凭证与持久化存储** | `@kit.AssetStoreKit` 硬件级安全存储（失败自动降级）+ `@kit.ArkData` Preferences + `@kit.CoreFileKit` 沙箱文件系统 | ✅ 开箱即用 |
| **图片 / 文件选择、保存与分享** | `PhotoViewPicker` / `DocumentViewPicker` / `showAssetsCreationDialog` / `@kit.ShareKit` / `@kit.PreviewKit` | ✅ 开箱即用 |
| **语音输入（听写发往桌面端）** | `@kit.AudioKit` `AudioCapturer`（16kHz 单声道 PCM16LE 实时流式采集） | ✅ 开箱即用 |
| **剪贴板 / 震动 / 常亮 / 多语言** | `pasteboard` + 系统安全控件 `PasteButton` / `vibrator` / `setWindowKeepScreenOn` / `LocalizationKit` | ✅ 开箱即用 |
| **安全区 / 键盘避让 / 返回手势** | `getWindowAvoidArea` + `keyboardHeightChange` + `onBackPress` 返回栈联动 | ✅ 开箱即用 |
| **本地前台通知 & 离线推送** | `@kit.NotificationKit` 本地通知开箱即用；`NotificationBridge.ets` 预留 `@kit.PushKit` 扩展点 | ⚠️ 离线推送需自行开通 AGC Push Kit |

---

## 下载与安装

### 方式 A：华为应用市场邀请测试（推荐，零门槛）

点击 [华为应用市场邀请测试链接](https://appgallery.huawei.com/link/invite-test-wap?taskId=8984582710f62365eddb75be9ff82f2f&invitationCode=8ZFImAiYaRh) 即可免录账号直接加入测试，并从华为应用市场下载安装（当前测试版本：`0.0.82.1` / `8201`）。

### 方式 B：GitHub Releases 未签名 `.hap`（免 DevEco Studio）

1. 前往仓库 **GitHub Releases** 页面下载 `orca-harmony-v*-unsigned.hap`。
2. 在鸿蒙设备上开启「设置 → 系统 → 开发者选项 → USB 调试 / 无线调试」。
3. 使用社区重签名工具（如 `HapSign`、`auto-installer`）配合你的个人华为开发者账号重签名并安装。

### 方式 C：在 DevEco Studio 中源码构建

**环境要求**：
- DevEco Studio（含 HarmonyOS 6 / API 22+ `6.0.2(22)` SDK、`hvigor`、`ohpm`、`hdc`）
- 运行 HarmonyOS 6（`6.0.2(22)`）及以上的华为手机 / 平板 / 二合一设备，并开启 USB 或无线调试
- 华为开发者账号（个人免费账号即可完成真机调试自动签名）

**操作步骤**：
1. 启动 DevEco Studio，打开本仓库下的 `harmony-app` 目录，等待 `ohpm` 同步完成。
2. 连接设备后，打开 **File → Project Structure → Signing Configs**，勾选 **Automatically generate signature** 登录华为开发者账号并应用。
   - *提示*：若提示包名冲突，可在 `harmony-app/AppScope/app.json5` 中将 `bundleName`（默认 `dev.orca.hm`）修改为你自己的唯一包名后重新签名。
3. 在顶部选择目标设备并点击 **Run (`entry`)** 直接安装运行；或选择 **Build → Build Hap(s)/APP(s) → Build Hap(s)** 导出 `.hap` 包。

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

如需启用本地自动签名，可在 `harmony-app/signing/` 下新建 `signing.local.json`（已被 `.gitignore` 忽略，不会入库）：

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

（USB 调试可省略 `hdcTarget`；无线调试填写手机端显示的 `IP:端口`。）

---

## 快速上手（连接桌面端 Orca）

1. 在电脑上打开桌面端 **Orca**，进入 **Settings → Mobile**，显示配对二维码或配对码。
2. 在鸿蒙设备上打开 **Orcea**，首次启动同意隐私政策与用户协议。
3. 点击扫码配对（调用系统扫一扫 `@kit.ScanKit`），或点击粘贴配对码（通过系统安全控件 `PasteButton` 单次授权读取剪贴板），也可直接通过 `orca://` 深度链接唤起配对。
4. 配对成功后即可通过局域网直连或端到端加密中继管理桌面端工作区、会话、Bots 与远程终端。

---

## 架构与目录结构

本项目采用**零侵入三层架构**，确保上游 `stablyai/orca` 更新时无需维护 Fork 分支：

```text
orca-harmony/
├── orca-upstream/                          # 上游 stablyai/orca 源码（通过 scripts/sync-upstream.mjs 同步，不入库）
│   ├── mobile/                             # 上游 React Native / Expo 移动端源码与依赖
│   └── src/shared/                         # 桌面端与移动端共享协议与 E2EE 算法
├── web-adapter/                            # 薄适配层、原生模块 Shim 与构建/校验工具
│   ├── scripts/
│   │   ├── build-harmony-web.mjs           # 全量 45 路由 esbuild 打包 -> 输出至 rawfile/web/
│   │   └── audit-harmony-project.mjs       # HarmonyOS JSON5 / ArkTS / JSBridge 1:1 契约审计
│   └── src/
│       ├── bridge/                         # JSBridge 协议定义与异步/事件客户端
│       ├── entry/                          # SPA 独立入口（E2EE 绑定、安全区、键盘高度同步）
│       ├── shims/                          # Expo / React Native 原生模块鸿蒙适配层
│       └── __tests__/                      # E2EE 线协议、JSBridge、中继、手势与稳定性单元测试（Vitest）
├── harmony-app/                            # HarmonyOS NEXT 原生壳工程（ArkTS / Stage 模型）
│   ├── build-profile.json5                 # compatibleSdkVersion: 6.0.2(22)
│   ├── AppScope/                           # 应用包名（dev.orca.hm）、版本号与分层图标
│   └── entry/src/main/
│       ├── module.json5                    # 最小权限声明、phone/tablet/2in1、orca:// 深度链接
│       ├── resources/
│       │   ├── base|zh_CN|en_US/           # 中英双语资源、图标与桌面快捷方式配置
│       │   └── rawfile/web/                # 构建生成的生产级 Web Bundle（不入库）
│       └── ets/
│           ├── entryability/               # EntryAbility（沉浸窗口、多端适配、安全区、orca:// 唤起）
│           ├── entrybackupability/         # EntryBackupAbility（云备份扩展）
│           ├── pages/Index.ets             # ArkWeb 容器、虚拟 HTTPS 拦截器、返回手势与 JSBridge 注入
│           ├── components/                 # ImmersiveTabBar / PastePromptSheet / PrivacyConsentDialog
│           └── bridge/                     # OrcaHarmonyBridge / Scan / Storage / Media / Audio / System / Notification
└── scripts/                                # 上游同步、版本同步、一键构建部署与发版打包脚本
```

---

## 本地开发、上游同步与版本管理

### 1. 同步上游源码与安装依赖

```bash
node scripts/sync-upstream.mjs
pnpm -C orca-upstream/mobile install --frozen-lockfile
```

### 2. 构建并校验 Web 适配层

```bash
pnpm -C web-adapter run verify
```

该命令会依次执行：
- `build`：将全量 45 路由（44 路由按需代码分割）打包至 `harmony-app/entry/src/main/resources/rawfile/web/`
- `typecheck`：TypeScript 严格类型检查（`tsc --noEmit`）
- `test`：运行 Vitest 单元测试（覆盖 E2EE 线协议兼容性、JSBridge、蜂窝中继、原生 Shim、手势与稳定性等）
- `audit`：校验 HarmonyOS JSON5 配置、ArkTS 语法、安全策略与 JSBridge 1:1 契约

### 3. 版本号规范

项目版本唯一来源为 [`harmony-version.json`](./harmony-version.json)（当前跟踪上游 `0.0.82`，`harmonyRevision: 1`，派生应用版本 `0.0.82.1` / `versionCode: 8201`），通过 `scripts/sync-version.mjs` 统一维护：

```bash
node scripts/sync-version.mjs          # 同步上游版本号后更新派生文件
node scripts/sync-version.mjs --bump   # 上游版本不变时递增鸿蒙修订号
node scripts/sync-version.mjs --check  # 校验各清单文件版本号一致性
```

### 4. 可选：启用华为 Push Kit 离线远程推送

应用内本地通知与活跃期实时同步已开箱即用。如需在杀进程后接收离线推送：
1. 在 [AppGallery Connect](https://developer.huawei.com/consumer/cn/service/josp/agc/index.html) 创建 HarmonyOS 应用并开通 **Push Kit**。
2. 将 `agconnect-services.json` 放入 `harmony-app/AppScope/resources/rawfile/`，并在 `harmony-app/entry/src/main/module.json5` 中配置 `client_id` metadata。
3. 在 `harmony-app/entry/src/main/ets/bridge/NotificationBridge.ets` 的 `getPushToken()` 中接入 `@kit.PushKit` 的 `pushService.getToken()`。
4. 在桌面端 / 中继推送网关侧接入华为 Push Kit REST v3 下发接口。

---

## 隐私与安全说明

- `harmony-app/entry/src/main/module.json5` 仅声明 4 项最小标准权限：`INTERNET`、`GET_NETWORK_INFO`、`VIBRATE`、`MICROPHONE`，**零受限 ACL 权限**，无后台常驻冗余权限。
- 剪贴板读取自动使用鸿蒙官方 **`PasteButton` 安全控件**（系统单次临时授权，无需 `ohos.permission.READ_PASTEBOARD`）。
- 保存图片至相册使用 `showAssetsCreationDialog`（无需受限 `WRITE_IMAGEVIDEO` 权限）。
- 所有配对密钥、对话消息、终端输出与附件仅在你的设备与已配对电脑之间通过端到端加密通道传输，详见 [隐私政策（docs/PRIVACY_POLICY.md）](./docs/PRIVACY_POLICY.md)。
- 切勿提交 `harmony-app/signing/`、`*.p12`、`*.cer`、`*.csr`、`*.p7b` 或 `agconnect-services.json`（均已在 `.gitignore` 中排除）。

---

<a id="support--donate"></a>

## 赞赏与支持

如果 **Orca HarmonyOS NEXT（Orcea）** 对你的日常协作开发有所帮助，欢迎通过微信扫码赞赏，支持项目持续维护与上游版本跟踪。感谢每一份支持！

<p align="left">
  <img src="./docs/images/wechat-donate.png" width="240" alt="微信赞赏码" />
</p>

---

## 上游致谢与开源协议

- 感谢上游开源项目 [`stablyai/orca`](https://github.com/stablyai/orca)（Copyright (c) 2026 Lovecast Inc.，MIT License）。
- 本项目基于 **MIT License** 开源，完整条款见 [LICENSE](./LICENSE)。
