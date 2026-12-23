# Orca Mobile — HarmonyOS NEXT (`.hap`) 打包与适配工程

本项目将上游 [`stablyai/orca`](https://github.com/stablyai/orca) 移动端（Expo ~58 + React Native 0.88.2 + React 19.3 + Reanimated 4 + 15+ 原生/Expo 模块）完整适配并打包为 **HarmonyOS 6（API 22+ / `6.0.2(22)`，Stage 模型，ArkTS）** 工程。

采用 **ArkWeb 容器 + 全能力原生 JSBridge（`window.OrcaHarmonyBridge`）** 架构，通过 ArkWeb `onInterceptRequest` 将虚拟 HTTPS 源 `https://orca.harmony.local/` 直接映射至本地 `resources/rawfile/web/`，兼顾：
- 完整的原生路由、WebCrypto（AES-256-GCM）、ESM 代码分割与 SPA History 路由；
- 局域网 `ws://`（已开启 `MixedMode.All`）与中继 `wss://` 双通道端到端加密（E2EE）通信；
- 完整复用上游 `TerminalWebView.web.tsx`（`@xterm/xterm` + WebGL/Unicode11）、富文本 Chat Composer、Mermaid 图表、KaTeX 公式与 Diff 审阅。

> **快速体验（华为应用市场邀请测试）**：点击 [加入鸿蒙应用市场邀请测试并下载安装](https://appgallery.huawei.com/link/invite-test-wap?taskId=65c01f3ee5e88e3b457a1858d98836bd&invitationCode=8ZFImAiYaRh)（免录账号直加，打开链接即可直接加入测试并下载安装，无需自行编译或重签名）。

---

## 真机实拍效果（HarmonyOS NEXT）

<table>
  <tr>
    <td align="center"><img src="./docs/screenshots/home-light.jpg" width="210" alt="动态首页（浅色）" /><br /><sub>动态首页（浅色）</sub></td>
    <td align="center"><img src="./docs/screenshots/home-dark.jpg" width="210" alt="动态首页（深色）" /><br /><sub>动态首页（深色）</sub></td>
    <td align="center"><img src="./docs/screenshots/usage-dark.jpg" width="210" alt="使用情况（深色）" /><br /><sub>使用情况（深色）</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="./docs/screenshots/sessions-light.jpg" width="210" alt="会话列表" /><br /><sub>会话列表</sub></td>
    <td align="center"><img src="./docs/screenshots/bots-light.jpg" width="210" alt="Bots 列表" /><br /><sub>Bots 列表</sub></td>
    <td align="center"><img src="./docs/screenshots/settings-light.jpg" width="210" alt="设置页" /><br /><sub>设置页</sub></td>
  </tr>
</table>

---

## 一、项目目录结构

```text
orca-harmony/
├── orca-upstream/                          # 上游 stablyai/orca 源码（通过 scripts/sync-upstream.mjs 拉取，不入库）
│   ├── mobile/                             # 上游 React Native / Expo 移动端源码与依赖
│   └── src/shared/                         # 桌面端与移动端共享的协议与 E2EE 算法
├── web-adapter/                            # Web 适配层、原生模块 Shim 与构建/测试工具
│   ├── package.json                        # build / typecheck / test / audit / verify 脚本
│   ├── tsconfig.json                       # TypeScript 严格类型检查配置
│   ├── vitest.config.ts                    # Vitest 单元测试配置
│   ├── scripts/
│   │   ├── build-harmony-web.mjs           # 全量 42 路由 esbuild 打包脚本 -> 输出至 rawfile/web/
│   │   └── audit-harmony-project.mjs       # HarmonyOS JSON5 / ArkTS / JSBridge 1:1 对称性审计
│   └── src/
│       ├── bridge/                         # JSBridge 协议定义与异步/事件通信客户端
│       ├── entry/                          # 独立版 SPA 入口（E2EE 绑定、安全区、键盘高度同步）
│       ├── shims/                          # 20+ Expo / 原生模块鸿蒙适配层（含浏览器降级）
│       └── __tests__/                      # E2EE 线协议兼容性、JSBridge 与 Shim 单元测试
├── harmony-app/                            # 可直接用 DevEco Studio 打开的 HarmonyOS NEXT 工程
│   ├── build-profile.json5                 # API 12 (5.0.0(12)) HarmonyOS 构建配置
│   ├── oh-package.json5 / hvigorfile.ts    # 工程级依赖与 Hvigor 构建脚本
│   ├── hvigor/hvigor-config.json5
│   ├── AppScope/                           # 应用包名、版本、图标（已复制 Orca 官方图标）
│   └── entry/                              # 主 Entry 模块（编译产物为 entry-default-signed.hap）
│       ├── src/main/module.json5           # 权限声明与 orca:// 深度链接配置
│       ├── src/main/resources/
│       │   ├── base|zh_CN|en_US/           # 中英双语资源、启动页背景色、图标
│       │   └── rawfile/web/                # 已构建完成的 Orca 生产级 Web Bundle（151 个资源）
│       └── src/main/ets/
│           ├── entryability/EntryAbility.ets       # 沉浸式窗口、安全区、键盘、深浅色、orca:// 唤起
│           ├── pages/Index.ets                     # 全屏 ArkWeb、rawfile 拦截器、返回手势、JSBridge 注入
│           └── bridge/                             # 模块化原生能力桥接（全部使用 API 12+ @kit.*）
│               ├── OrcaHarmonyBridge.ets           # 统一 javaScriptProxy 与异步回调分发器
│               ├── ScanBridge.ets                  # @kit.ScanKit 系统扫码
│               ├── StorageBridge.ets               # @kit.ArkData Preferences + @kit.AssetStoreKit + CoreFileKit
│               ├── MediaBridge.ets                 # PhotoViewPicker / DocumentViewPicker / 保存相册 / 分享 / 预览 / 剪贴板
│               ├── AudioBridge.ets                 # @kit.AudioKit 16kHz PCM 麦克风采集
│               ├── SystemBridge.ets                # Vibrator 震动 / 屏幕常亮 / 外部链接 / NetworkKit / i18n
│               ├── NotificationBridge.ets          # @kit.NotificationKit 本地通知 + Push Kit 扩展点
│               └── BridgeTypes.ets                 # 严格 ArkTS 接口定义
└── README-HARMONY.md                       # 本文档
```

---

## 二、与 Android 端功能对齐矩阵

| 功能模块 | Android 原生实现 | HarmonyOS NEXT 实现方式 | 当前状态 |
| :--- | :--- | :--- | :--- |
| **桌面端配对（扫码 + 粘贴）** | `expo-camera` + 手动粘贴 | `@kit.ScanKit`（系统扫一扫）+ 粘贴配对码 + `orca://` 深度链接 | ✅ 开箱即用 |
| **E2EE 加密 & 通信协议** | `react-native-libsodium` + `tweetnacl` | `tweetnacl` (Curve25519 / XSalsa20-Poly1305) + HKDF-SHA256 v2 密钥派生 + WebCrypto AES-256-GCM（已通过线协议单测） | ✅ 与桌面端字节级兼容 |
| **Gzip / UTF-8 帧解码** | `OrcaGzipUtf8Codec` (Kotlin) | `fflate` 严格单成员 Gzip 解压 + 严格 UTF-8 解码（通过上游探针自检） | ✅ 开箱即用 |
| **LAN 直连 & Relay 中继** | WebSocket (`ws://` / `wss://`) | ArkWeb 原生 WebSocket + `MixedMode.All` 支持局域网明文 `ws://` 与公网 `wss://` | ✅ 开箱即用 |
| **交互式终端（xterm）** | `react-native-webview` | 上游 `TerminalWebView.web.tsx`（`@xterm/xterm` + WebGL + Unicode11 直接渲染） | ✅ 开箱即用 |
| **智能体聊天 / 工作区 / Diff / Bots / 任务 / 自动化** | Expo Router 全量页面 | 全量 42 路由统一打包（支持 Mermaid 图表、KaTeX 公式、富文本 `@Bot` 与 `/Skill` 输入框） | ✅ 开箱即用 |
| **安全凭证 & 持久化存储** | Android Keystore + AsyncStorage | `@kit.AssetStoreKit` 硬件级安全存储（失败自动降级加密 Preferences）+ `@kit.ArkData` Preferences + `@kit.CoreFileKit` 沙箱文件系统 | ✅ 开箱即用 |
| **图片 / 文件选择、保存相册与系统分享** | `expo-image-picker` / `document-picker` | `PhotoViewPicker` / `DocumentViewPicker` / `showAssetsCreationDialog`（免受限 ACL 权限）/ `@kit.ShareKit` / `@kit.PreviewKit` | ✅ 开箱即用 |
| **语音输入（听写发往桌面端转写）** | `@orca/expo-two-way-audio` | `@kit.AudioKit` `AudioCapturer`（16kHz 单声道 PCM16LE 实时流式推送至 Web 端） | ✅ 开箱即用 |
| **剪贴板 / 触感反馈 / 屏幕常亮 / 网络切换感知 / 多语言** | Expo 系统模块 | `pasteboard` + **系统安全控件 `PasteButton`（零受限权限）** / `vibrator` / `setWindowKeepScreenOn` / `NetworkKit` 实时监听 / `LocalizationKit` | ✅ 开箱即用 |
| **沉浸式安全区 / 键盘避让 / 侧滑返回** | Android WindowInsets + BackHandler | `getWindowAvoidArea` + `keyboardHeightChange` + `onBackPress` LIFO 返回栈联动 | ✅ 开箱即用 |
| **本地前台通知 & 角标** | `expo-notifications` | `@kit.NotificationKit` (`notificationManager`) | ✅ 开箱即用 |
| **后台离线远程推送** | Firebase FCM | 已在 `NotificationBridge.ets` 预留 `@kit.PushKit` (`pushService.getToken()`) 扩展点 | ⚠️ 需在华为 AGC 开通 Push Kit 并对接桌面推送网关 |

---

## 三、在 DevEco Studio 中构建并安装 `.hap` 到鸿蒙手机

> **只想直接体验安装？** 无需配置开发环境，点击 [华为应用市场邀请测试链接](https://appgallery.huawei.com/link/invite-test-wap?taskId=65c01f3ee5e88e3b457a1858d98836bd&invitationCode=8ZFImAiYaRh) 即可免录账号直加测试并下载安装。以下为本地源码构建步骤：

### 前置条件
1. 安装 **DevEco Studio 5.0+**（内置 HarmonyOS NEXT API 12+ SDK、`hvigor`、`ohpm`、`hdc`）。
2. 一台已升级至 **HarmonyOS NEXT（5.0+）** 的华为手机，并开启「设置 → 系统 → 开发者选项 → USB 调试」。
3. 注册并登录华为开发者账号（个人免费账号即可完成真机自动调试签名）。

### 操作步骤
1. **打开工程**
   - 启动 DevEco Studio，选择 **Open**，打开本仓库下的 `harmony-app` 目录。
   - 等待 DevEco Studio 自动完成 `ohpm` 同步与索引。
2. **配置真机自动签名**
   - 用数据线连接鸿蒙手机并在手机端点击「信任此电脑」。
   - 在菜单栏点击 **File → Project Structure → Signing Configs**。
   - 勾选 **Automatically generate signature**，登录华为开发者账号，点击 **Apply / OK**。
   - *提示*：如果个人调试签名提示包名冲突，可在 `harmony-app/AppScope/app.json5` 中将 `bundleName`（默认 `dev.orca.app`）修改为你自己的唯一包名（例如 `com.yourname.orca`）后重新点击自动签名。
3. **运行或打包 `.hap`**
   - **直接真机安装运行**：在顶部设备下拉框选择你的鸿蒙手机，点击绿色 **Run (`entry`)** 按钮，DevEco Studio 会编译并自动安装启动 Orca。
   - **导出 `.hap` 安装包**：菜单栏选择 **Build → Build Hap(s)/APP(s) → Build Hap(s)**，生成的签名包位于：
     `harmony-app/entry/build/default/outputs/default/entry-default-signed.hap`
   - 也可使用命令行安装：
     ```bash
     hdc install harmony-app/entry/build/default/outputs/default/entry-default-signed.hap
     ```
4. **配对桌面端 Orca**
   - 打开桌面端 Orca → **Settings → Mobile**，显示配对二维码。
   - 打开手机上的 Orca，点击扫码（调用华为系统扫一扫）或点击「粘贴配对码」完成配对即可使用。

---

## 四、每次修改后的一键打包、签名与真机安装

为避免每次改完代码手动重复「构建 Web → 编译 HAP → 签名 → 安装」，项目提供了跨平台一键脚本 `scripts/deploy-harmony.mjs`（同时已写入 [AGENTS.md](./AGENTS.md)，每次代码改动后均应自动执行）：

### 1. 一次性配置本地签名参数（仅保存在本机，已被 `.gitignore` 屏蔽不会入库）

在 `harmony-app/signing/` 目录下新建 `signing.local.json`：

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
（如果用 USB 调试，可省略 `hdcTarget`；如果用无线调试，填写手机「无线调试」里的 `IP:端口`，脚本会自动执行 `hdc tconn` 连接。）

### 2. 一键完成构建、校验、签名与真机覆盖安装

```bash
node scripts/deploy-harmony.mjs
```

该命令会按顺序自动完成：
1. 重建 Web Bundle + `tsc` 类型检查 + `vitest` 单元测试 + 鸿蒙工程审计；
2. 调用 `hvigorw` 编译 `release` 未签名包至 `dist/orca-harmony-release-unsigned.hap`；
3. 若检测到 `signing.local.json`，调用 `hap-sign-tool.jar` 自动签出 `dist/orca-hm-release-signed.hap`；
4. 若检测到 USB/无线调试已连接鸿蒙手机，自动执行 `hdc install -r` 覆盖安装并重启应用。

常用可选参数：
- `node scripts/deploy-harmony.mjs --mode debug`：构建并安装 Debug 包；
- `node scripts/deploy-harmony.mjs --install-only`：跳过编译，仅对已有未签名包执行签名与安装。

### 3. 打包社区分发包（GitHub Releases / 华为 AppTest 尝鲜）

运行以下命令可自动生成带版本号的未签名 `.hap`、`dist/SHA256SUMS.txt` 与 `dist/RELEASE_NOTES.md`：

```bash
node scripts/package-release.mjs
```

- **社区免编译安装**：将 `dist/orca-harmony-v*-unsigned.hap` 上传到 GitHub Releases 后，普通鸿蒙用户无需安装 DevEco Studio，下载未签名包后配合开源重签名工具（如 `HapSign` / `auto-installer`）登录个人华为账号即可签名安装。
- **华为「应用尝鲜」AppTest 准备**：本项目已做到**零受限 ACL 权限**（剪贴板读取走官方安全控件 `PasteButton`，保存图片走 `showAssetsCreationDialog`），在华为 AppGallery Connect 创建 HarmonyOS 应用、配置正式/测试证书并签名 `.app` 后，即可直接提交 AppTest 开放式邀请测试。

---

## 五、更新上游 Orca 后如何重新构建 Web Bundle

当上游 `stablyai/orca` 发布新版本时，可按以下步骤刷新鸿蒙包内的 Web 资源：

1. 将最新的 `stablyai/orca` 源码更新至 `orca-upstream/`。
2. 如上游依赖有变更，在 `orca-upstream/mobile/` 下安装依赖：
   ```powershell
   $env:npm_config_manage_package_manager_versions = 'false'
   pnpm -C orca-upstream/mobile install --frozen-lockfile
   ```
3. 在 `web-adapter/` 目录下重新构建、类型检查、运行单元测试并审计鸿蒙工程：
   ```powershell
   cd web-adapter
   pnpm run build      # 重新打包 42 路由并写入 harmony-app/entry/src/main/resources/rawfile/web/
   pnpm run typecheck  # TypeScript 严格类型检查
   pnpm run test       # 运行 E2EE 线协议兼容性、JSBridge 与 Shims 单元测试
   pnpm run audit      # 校验 HarmonyOS JSON5 配置、资源引用、ArkTS 语法与 JSBridge 1:1 契约
   ```
4. 回到 DevEco Studio 重新 **Build Hap(s)** 或 **Run** 即可。

---

## 六、可选：启用华为 Push Kit 离线远程推送

当前应用内所有本地通知、前台/后台活跃期 WebSocket 与 Relay 实时同步均已开箱即用。若需在 App 被彻底杀进程后仍通过华为系统通道接收离线推送：
1. 在 [AppGallery Connect](https://developer.huawei.com/consumer/cn/service/josp/agc/index.html) 创建 HarmonyOS 应用并开通 **Push Kit**。
2. 将 `agconnect-services.json` 放入 `harmony-app/AppScope/resources/rawfile/`，并在 `entry/src/main/module.json5` 中添加 `metadata`（`client_id`）。
3. 在 `harmony-app/entry/src/main/ets/bridge/NotificationBridge.ets` 的 `getPushToken()` 中取消注释并调用 `@kit.PushKit` 的 `pushService.getToken()`。
4. 在桌面端/中继推送网关侧接入华为 Push Kit REST v3 下发通道。

---

## 七、赞助与捐赠

如果本项目对你的 HarmonyOS 协作开发有所帮助，欢迎通过微信扫码赞赏，支持项目持续维护与跟踪上游更新，感谢每一份支持！

<p align="left">
  <img src="./docs/images/wechat-donate.png" width="240" alt="微信赞赏" />
</p>
