# Orca HarmonyOS NEXT 隐私政策 / Privacy Policy

**生效日期 / Effective Date**: 2026-12-22  
**开源项目主页 / Repository**: https://github.com/Gelis826/orca-harmony

---

## 中文版

### 1. 应用说明
**Orca 鸿蒙社区版**（`orca-harmony`，以下简称“本应用”）是基于 MIT 开源项目 [`stablyai/orca`](https://github.com/stablyai/orca) 构建的非官方社区 HarmonyOS NEXT 客户端，用于连接并管理您自己电脑上运行的 Orca 桌面端工作区、智能体对话与远程终端。

### 2. 我们如何收集和使用您的信息
本应用采用**端到端加密（E2EE）的桌面端伴侣架构**，不运营独立的用户账号服务器，也不接入任何第三方广告、商业分析或行为追踪 SDK：

- **配对凭证与密钥**：您扫描或粘贴的桌面端配对密钥仅加密保存在您本机的 HarmonyOS 系统安全存储（`@kit.AssetStoreKit`）与应用沙箱内，用于建立手机与您个人电脑之间的 Curve25519 / XSalsa20-Poly1305 / AES-256-GCM 端到端加密通道。
- **会话、终端与文件数据**：所有对话消息、终端输出、代码 Diff 与附件仅在您的手机和您配对的桌面端 Orca 之间传输（局域网直连或端到端加密中继），本应用开发者无法查看、收集或存储上述任何内容。
- **语音听写音频**：仅在您主动触发语音输入时通过系统麦克风采集 PCM 音频，并直接通过加密通道发送至您的已配对桌面端进行转写，不上传至本应用开发者。

### 3. 系统权限与系统安全控件使用说明
本应用严格遵循权限最小化原则，不申请任何受限 ACL 权限：

| 权限 / 系统能力 | 使用场景与目的 | 是否必需 |
| :--- | :--- | :--- |
| `ohos.permission.INTERNET`、`ohos.permission.GET_NETWORK_INFO` | 建立局域网或中继 WebSocket 连接、感知网络切换自动重连 | 必需 |
| `ohos.permission.VIBRATE` | 按钮点击与交互触感反馈 | 可选 |
| `ohos.permission.MICROPHONE` | 仅在您主动点击语音输入时动态弹窗申请，用于采集语音并发送至已配对电脑转写 | 可选（拒绝不影响其余功能） |
| `ohos.permission.KEEP_BACKGROUND_RUNNING` | 保持活跃智能体会话与桌面端的连接同步 | 可选 |
| 系统扫一扫（`@kit.ScanKit`） | 扫描桌面端配对二维码（由系统扫码界面完成，不申请后台相机权限） | 按需触发 |
| 系统安全粘贴控件（`PasteButton`） | 点击系统安全按钮临时单次读取剪贴板（不申请后台读取剪贴板权限） | 按需触发 |
| 系统媒体与文件选择器（`PhotoViewPicker` / `DocumentViewPicker` / `showAssetsCreationDialog`） | 由您主动挑选图片/文件发送或确认保存图片至相册（不申请整库相册读写权限） | 按需触发 |

### 4. 数据存储与删除
- 本应用所有本地配置、缓存和配对凭证均存储在您的设备沙箱与系统资产存储中。
- 您可随时在应用内移除已配对主机，或通过 HarmonyOS 系统设置清除应用数据/卸载本应用，所有本地数据将被彻底删除。

### 5. 联系我们
如您对本隐私政策有任何疑问或建议，请通过 GitHub Issues 联系维护者：  
https://github.com/Gelis826/orca-harmony/issues

---

## English Version

**Orca HarmonyOS NEXT** (`orca-harmony`) is an unofficial, MIT-licensed community HarmonyOS NEXT companion client for [`stablyai/orca`](https://github.com/stablyai/orca).

- **No Developer Backend & No Tracking SDKs**: This app does not operate any developer account server and integrates zero advertising, analytics, or third-party tracking SDKs.
- **End-to-End Encrypted Companion Architecture**: Pairing keys are stored locally in HarmonyOS `@kit.AssetStoreKit` secure storage. Chat, terminal, workspace, and dictation data travel end-to-end encrypted solely between your phone and your paired desktop Orca host.
- **Minimal Permissions (Zero Restricted ACLs)**:
  - Network & network state (`INTERNET`, `GET_NETWORK_INFO`) for LAN/Relay desktop sync.
  - Vibration (`VIBRATE`) for tactile feedback.
  - Background keep-alive (`KEEP_BACKGROUND_RUNNING`) for active agent session continuity.
  - Microphone (`MICROPHONE`, requested only on user action) for voice dictation sent to your paired desktop.
  - QR scanning, clipboard reads, photo/file picking, and gallery saves use HarmonyOS system pickers and security controls (`ScanKit`, `PasteButton`, `PhotoViewPicker`, `DocumentViewPicker`, `showAssetsCreationDialog`) without requesting restricted background permissions.
- **Data Deletion**: Remove paired hosts in-app or uninstall/clear app data via HarmonyOS Settings to delete all local credentials and caches permanently.
- **Contact**: https://github.com/Gelis826/orca-harmony/issues
