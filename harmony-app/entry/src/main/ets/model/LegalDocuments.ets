import {
  APP_LICENSE_NAME,
  APP_NAME,
  BUNDLE_NAME,
  DEVELOPER_NAME,
  ISSUES_URL,
  LEGAL_EFFECTIVE_DATE,
  PRIVACY_POLICY_VERSION,
  REPO_NAME,
  REPO_URL,
  SUPPORT_EMAIL,
  UPSTREAM_COPYRIGHT,
  UPSTREAM_REPO_NAME,
  UPSTREAM_REPO_URL
} from '../constants/AppBrandConfig';

export type LegalDocumentKind = 'privacy' | 'terms' | 'licenses';

export interface LegalSection {
  heading: string;
  body: string;
}

export interface LegalDocumentData {
  kind: LegalDocumentKind;
  title: string;
  updatedAt: string;
  sections: LegalSection[];
}

export const UPSTREAM_MIT_LICENSE_TEXT: string = `MIT License

Copyright (c) 2026 Lovecast Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

export const ORCA_HARMONY_MIT_NOTICE: string = `MIT License

Copyright (c) 2026 orca-harmony contributors (${DEVELOPER_NAME})

Portions of this project adapt and integrate with Orca (${UPSTREAM_REPO_URL}),
which is licensed under the MIT License:
${UPSTREAM_COPYRIGHT}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const PRIVACY_POLICY_ZH: LegalDocumentData = {
  kind: 'privacy',
  title: `${APP_NAME} 隐私政策`,
  updatedAt: `版本 v${PRIVACY_POLICY_VERSION} · 生效日期：${LEGAL_EFFECTIVE_DATE}`,
  sections: [
    {
      heading: '一、应用定位与独立开源声明',
      body: `${APP_NAME}（应用包名：${BUNDLE_NAME}，开发者：${DEVELOPER_NAME}）是一款基于 MIT 开源协议项目 ${UPSTREAM_REPO_NAME} 独立适配构建的 HarmonyOS 远程开发协作客户端，用于连接并管理您自己电脑上的桌面端 Orca 工作区、智能体对话与远程终端。本应用为独立第三方社区作品，与 Lovecast Inc. / Stably AI 无隶属、合作或商标授权关系。`
    },
    {
      heading: '二、我们如何处理您的信息',
      body: '本应用采用端到端加密（E2EE）桌面端伴侣架构，不运营开发者账号服务器，不接入任何第三方广告、商业分析或行为追踪 SDK，也不会静默向任何第三方（包括上游反馈服务器 orca.dev）上传诊断或崩溃日志：\n• 配对凭证与密钥：您扫描或粘贴的桌面端配对密钥仅加密保存在本机 HarmonyOS 系统安全存储（@kit.AssetStoreKit）与应用沙箱内，用于建立 Curve25519 / XSalsa20-Poly1305 / AES-256-GCM 端到端加密通道。\n• 会话、终端与文件数据：所有对话消息、终端输出、代码 Diff 与附件仅在您的手机与已配对电脑之间传输（局域网直连或端到端加密中继），本应用开发者无法访问、收集或留存任何业务内容。\n• 语音听写音频：仅在您主动点击语音输入时通过系统麦克风采集 PCM 音频，并直接经加密通道发送至您的已配对电脑进行转写。\n• 诊断与崩溃报告：鸿蒙版不会自动或直接向 orca.dev/v1/feedback 发送报告。如需反馈问题，系统仅将脱敏后的文本复制到剪贴板，由您自行审阅后决定是否提交至开源仓库 Issues 或发送邮件给维护者。'
    },
    {
      heading: '三、最小化系统权限与系统安全控件',
      body: '本应用仅声明 4 项常规运行权限，零受限 ACL 权限：\n• ohos.permission.INTERNET / GET_NETWORK_INFO：建立局域网或中继 WebSocket 连接、感知网络切换自动重连。\n• ohos.permission.VIBRATE：按钮点击与交互触感反馈。\n• ohos.permission.MICROPHONE（可选）：仅在您主动触发语音输入时动态弹窗申请，拒绝不影响其余功能。\n• 系统扫一扫（@kit.ScanKit）：通过华为系统扫码界面扫描配对二维码，不申请后台相机权限。\n• 系统安全粘贴控件（PasteButton）：由您点击系统安全按钮临时单次授权读取剪贴板，不申请后台剪贴板权限。\n• 系统媒体与文件选择器（PhotoViewPicker / DocumentViewPicker / showAssetsCreationDialog）：仅在您主动选图、选文件或保存图片时由系统弹窗授权，不申请整库相册读写权限。'
    },
    {
      heading: '四、数据存储、控制与删除',
      body: '所有本地配置、缓存和配对凭证均存储在您的设备沙箱与系统安全资产存储中。您可随时在应用内移除已配对主机，或通过 HarmonyOS 系统设置清除应用数据/卸载本应用，所有本地数据将被彻底删除。'
    },
    {
      heading: '五、未成年人保护与政策更新',
      body: '本应用为通用开发者协作工具，不针对未满 14 周岁的未成年人定向收集个人信息。若隐私政策发生重大变更，我们将通过更新版本与生效日期并在应用内提示征得同意。'
    },
    {
      heading: '六、联系方式',
      body: `开发者：${DEVELOPER_NAME}\n联系邮箱：${SUPPORT_EMAIL}\n开源仓库与问题反馈：${ISSUES_URL}`
    }
  ]
};

const PRIVACY_POLICY_EN: LegalDocumentData = {
  kind: 'privacy',
  title: `${APP_NAME} Privacy Policy`,
  updatedAt: `Version v${PRIVACY_POLICY_VERSION} · Effective: ${LEGAL_EFFECTIVE_DATE}`,
  sections: [
    {
      heading: '1. About This App',
      body: `${APP_NAME} (Bundle ID: ${BUNDLE_NAME}, Developer: ${DEVELOPER_NAME}) is an independent, unofficial HarmonyOS companion client adapted from MIT-licensed ${UPSTREAM_REPO_NAME} to connect to and manage desktop Orca workspaces, agent chats, and remote terminals on your own computer. It is not affiliated with or endorsed by Lovecast Inc. / Stably AI.`
    },
    {
      heading: '2. How Your Data Is Handled',
      body: 'This app uses an end-to-end encrypted (E2EE) companion architecture. It operates no developer account server, integrates zero ads, analytics, or tracking SDKs, and never silently uploads diagnostics or crash logs to third parties (including upstream orca.dev):\n• Pairing Keys & Credentials: Stored locally in HarmonyOS @kit.AssetStoreKit secure storage and app sandbox to establish Curve25519 / XSalsa20-Poly1305 / AES-256-GCM encrypted channels.\n• Chats, Terminal & Files: Travel solely between your phone and your paired desktop host (LAN or E2EE relay). The developer cannot access or store them.\n• Voice Dictation Audio: Captured via microphone only when you actively trigger dictation and streamed directly to your paired desktop.\n• Diagnostics & Crash Reports: The HarmonyOS edition does not POST reports to orca.dev/v1/feedback. When you choose to report an issue, the sanitized text is copied locally so you can review and share it manually.'
    },
    {
      heading: '3. Minimal Permissions (Zero Restricted ACLs)',
      body: 'Only 4 standard permissions are declared:\n• INTERNET / GET_NETWORK_INFO: LAN/relay WebSocket connections and network-handover reconnection.\n• VIBRATE: Tactile interaction feedback.\n• MICROPHONE (optional): Requested only on user-initiated voice dictation.\n• System Pickers & Security Controls: QR scanning (@kit.ScanKit), clipboard reads (PasteButton), and media/file pickers (PhotoViewPicker / DocumentViewPicker / showAssetsCreationDialog) are used on demand without requesting restricted background permissions.'
    },
    {
      heading: '4. Data Control & Deletion',
      body: 'Remove paired hosts in-app or clear app data / uninstall via HarmonyOS Settings to permanently delete all local credentials and caches.'
    },
    {
      heading: '5. Contact',
      body: `Developer: ${DEVELOPER_NAME}\nEmail: ${SUPPORT_EMAIL}\nRepository & Issues: ${ISSUES_URL}`
    }
  ]
};

const USER_AGREEMENT_ZH: LegalDocumentData = {
  kind: 'terms',
  title: `${APP_NAME} 用户协议`,
  updatedAt: `版本 v${PRIVACY_POLICY_VERSION} · 生效日期：${LEGAL_EFFECTIVE_DATE}`,
  sections: [
    {
      heading: '一、服务定位与非官方声明',
      body: `${APP_NAME}（包名：${BUNDLE_NAME}，开发者：${DEVELOPER_NAME}）是一款基于 MIT 开源项目 ${UPSTREAM_REPO_NAME} 适配构建的独立第三方 HarmonyOS 客户端，与 Lovecast Inc. / Stably AI 无隶属、合作或商标授权关系。本应用仅提供连接并操控您自有或获授权访问的桌面端 Orca 主机的移动端工具能力，不提供公共云端托管、账号注册或算力订阅服务。`
    },
    {
      heading: '二、使用前提与用户责任',
      body: '1. 您需自行准备并维护运行兼容版本桌面端 Orca 的个人电脑或授权服务器。\n2. 请妥善保管您的设备锁屏密码、配对二维码及配对密钥；因设备遗失、密钥泄露、向不可信主机配对或误操作远程终端造成的损失，由用户自行承担。\n3. 您承诺仅将本应用用于合法合规的软件研发与协作用途，不得从事危害网络安全或侵犯他人合法权益的活动。'
    },
    {
      heading: '三、知识产权与开源许可',
      body: `${APP_NAME} 基于 ${APP_LICENSE_NAME} 开源发布（源码仓库：${REPO_URL}）。上游 Orca 项目著作权归 Lovecast Inc. 所有（${UPSTREAM_COPYRIGHT}），本应用涉及的“Orca”名称仅用于说明与桌面端 Orca 的协议兼容性，相关商标与权利归原权利人所有。`
    },
    {
      heading: '四、免责声明',
      body: '本应用按“现状”提供，开发者尽力保障客户端稳定性与安全性，但不对第三方桌面主机、外部中继网络、AI 模型服务可用性或远程指令执行结果作出担保。在适用法律允许的最大范围内，因不可抗力、系统变更、上游协议变动或数据未备份导致的直接或间接损失，开发者不承担赔偿责任。'
    },
    {
      heading: '五、协议生效、适用法律与联系',
      body: `您在首次启动时点击“同意并继续”即表示已阅读并接受本协议及《${APP_NAME} 隐私政策》。如不同意，可点击“不同意并退出”。本协议适用中华人民共和国法律法规。如有疑问或反馈，请联系：${SUPPORT_EMAIL} 或访问 ${ISSUES_URL}。`
    }
  ]
};

const USER_AGREEMENT_EN: LegalDocumentData = {
  kind: 'terms',
  title: `${APP_NAME} User Agreement`,
  updatedAt: `Version v${PRIVACY_POLICY_VERSION} · Effective: ${LEGAL_EFFECTIVE_DATE}`,
  sections: [
    {
      heading: '1. Service Positioning & Unofficial Notice',
      body: `${APP_NAME} (Bundle ID: ${BUNDLE_NAME}, Developer: ${DEVELOPER_NAME}) is an independent third-party HarmonyOS client adapted from MIT-licensed ${UPSTREAM_REPO_NAME}. It is not affiliated with, sponsored by, or endorsed by Lovecast Inc. / Stably AI. This app solely acts as a mobile companion for desktop Orca hosts that you own or are authorized to access.`
    },
    {
      heading: '2. User Responsibilities',
      body: '1. You are responsible for operating a compatible desktop Orca host or authorized server.\n2. Safeguard your device, pairing QR codes, and pairing keys. Only pair with hosts you trust.\n3. Use this app only for lawful software development and collaboration.'
    },
    {
      heading: '3. Intellectual Property & Open Source',
      body: `${APP_NAME} is released under the ${APP_LICENSE_NAME} (${REPO_URL}). Upstream Orca is ${UPSTREAM_COPYRIGHT} (MIT License). Any reference to "Orca" identifies compatibility with the desktop Orca host and does not claim trademark ownership.`
    },
    {
      heading: '4. Disclaimer of Warranties',
      body: 'This software is provided "AS IS", without warranty of any kind. The developer is not liable for downtime, third-party relay networks, AI agent outputs, or remote terminal actions executed on your hosts, to the maximum extent permitted by applicable law.'
    },
    {
      heading: '5. Acceptance, Governing Law & Contact',
      body: `By tapping "Agree & Continue" on first launch, you accept this User Agreement and the ${APP_NAME} Privacy Policy. These terms are governed by the laws of the People's Republic of China. Contact: ${SUPPORT_EMAIL} / ${ISSUES_URL}.`
    }
  ]
};

const OPEN_SOURCE_LICENSES_ZH: LegalDocumentData = {
  kind: 'licenses',
  title: '开源许可与第三方声明',
  updatedAt: `${APP_NAME} (${REPO_NAME}) · ${APP_LICENSE_NAME}`,
  sections: [
    {
      heading: '独立社区适配声明',
      body: `${APP_NAME}（${BUNDLE_NAME}）是基于上游开源项目 ${UPSTREAM_REPO_NAME}（${UPSTREAM_REPO_URL}）适配构建的非官方 HarmonyOS 客户端，与 Lovecast Inc. / Stably AI 无隶属关系。以下完整保留本工程与上游项目的 MIT 版权与许可声明。`
    },
    {
      heading: `上游项目许可：${UPSTREAM_REPO_NAME} (MIT)`,
      body: UPSTREAM_MIT_LICENSE_TEXT
    },
    {
      heading: `本工程许可：${REPO_NAME} (MIT)`,
      body: ORCA_HARMONY_MIT_NOTICE
    },
    {
      heading: '核心第三方开源组件与系统组件致谢',
      body: '• React / React DOM / React Native Web (MIT License)\n• Expo / Expo Router / react-native-svg (MIT License)\n• @xterm/xterm & addons (MIT License)\n• tweetnacl (Public Domain / Unlicense) · @noble/hashes (MIT License) · fflate (MIT License)\n• katex (MIT License) · markdown-it (MIT License) · lowlight (MIT License) · dompurify (Apache-2.0 / MPL-2.0)\n• i18next (MIT License) · zod (MIT License) · lucide-react-native (ISC License)\n• HarmonyOS SDK / ArkUI / ArkWeb / @kit.*：由华为技术有限公司提供，遵循 HarmonyOS SDK 使用条款。'
    }
  ]
};

const OPEN_SOURCE_LICENSES_EN: LegalDocumentData = {
  kind: 'licenses',
  title: 'Open-Source Licenses & Notices',
  updatedAt: `${APP_NAME} (${REPO_NAME}) · ${APP_LICENSE_NAME}`,
  sections: [
    {
      heading: 'Independent Community Port Notice',
      body: `${APP_NAME} (${BUNDLE_NAME}) is an unofficial HarmonyOS client adapted from open-source ${UPSTREAM_REPO_NAME} (${UPSTREAM_REPO_URL}), with no affiliation with Lovecast Inc. / Stably AI. Both upstream and HarmonyOS adapter MIT license notices are reproduced in full below.`
    },
    {
      heading: `Upstream License: ${UPSTREAM_REPO_NAME} (MIT)`,
      body: UPSTREAM_MIT_LICENSE_TEXT
    },
    {
      heading: `HarmonyOS Port License: ${REPO_NAME} (MIT)`,
      body: ORCA_HARMONY_MIT_NOTICE
    },
    {
      heading: 'Core Third-Party & Platform Credits',
      body: '• React / React DOM / React Native Web (MIT License)\n• Expo / Expo Router / react-native-svg (MIT License)\n• @xterm/xterm & addons (MIT License)\n• tweetnacl (Public Domain / Unlicense) · @noble/hashes (MIT License) · fflate (MIT License)\n• katex (MIT License) · markdown-it (MIT License) · lowlight (MIT License) · dompurify (Apache-2.0 / MPL-2.0)\n• i18next (MIT License) · zod (MIT License) · lucide-react-native (ISC License)\n• HarmonyOS SDK / ArkUI / ArkWeb / @kit.*: Provided by Huawei Technologies Co., Ltd. under the HarmonyOS SDK terms.'
    }
  ]
};

export function isEnglishLocale(localeTag: string): boolean {
  const lower = localeTag.trim().toLowerCase();
  return lower.startsWith('en');
}

export function getLegalDocument(kind: LegalDocumentKind, localeTag: string = 'zh-CN'): LegalDocumentData {
  const en = isEnglishLocale(localeTag);
  if (kind === 'terms') {
    return en ? USER_AGREEMENT_EN : USER_AGREEMENT_ZH;
  }
  if (kind === 'licenses') {
    return en ? OPEN_SOURCE_LICENSES_EN : OPEN_SOURCE_LICENSES_ZH;
  }
  return en ? PRIVACY_POLICY_EN : PRIVACY_POLICY_ZH;
}

export function normalizeLegalDocumentKind(raw: string): LegalDocumentKind {
  const lower = raw.trim().toLowerCase();
  if (lower === 'terms' || lower === 'agreement' || lower === 'user_agreement') {
    return 'terms';
  }
  if (lower === 'licenses' || lower === 'license' || lower === 'opensource') {
    return 'licenses';
  }
  return 'privacy';
}
