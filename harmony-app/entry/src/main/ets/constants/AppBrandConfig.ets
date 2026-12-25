/**
 * Orcea 品牌信息与华为 AGC / 工信部 ICP 备案合规集中配置（单一真相源）。
 *
 * 注意：
 * - BUNDLE_NAME 与深度链接 orca://、虚拟域 https://orca.harmony.local、桥接对象 OrcaHarmonyBridge
 *   及加密存储键 orca.device-store-key.v1 均属于既有契约，严禁修改。
 * - APP_ICP_FILING_NO 留空时「关于」页完全隐藏备案号；完成工信部 APP 备案后填入真实备案号即刻生效并可跳转工信部官网。
 */
export const APP_NAME: string = 'Orcea';
export const BUNDLE_NAME: string = 'dev.orca.hm';
export const DEVELOPER_NAME: string = 'Gelis.xu';
export const SUPPORT_EMAIL: string = '806938079@qq.com';

export const REPO_NAME: string = 'Gelis826/orca-harmony';
export const REPO_URL: string = 'https://github.com/Gelis826/orca-harmony';
export const ISSUES_URL: string = 'https://github.com/Gelis826/orca-harmony/issues';
export const RELEASES_URL: string = 'https://github.com/Gelis826/orca-harmony/releases';

export const UPSTREAM_REPO_NAME: string = 'stablyai/orca';
export const UPSTREAM_REPO_URL: string = 'https://github.com/stablyai/orca';
export const UPSTREAM_SITE_URL: string = 'https://orca.dev';
export const UPSTREAM_COPYRIGHT: string = 'Copyright (c) 2026 Lovecast Inc.';
export const APP_LICENSE_NAME: string = 'MIT License';

/** 工信部 APP 备案号预留位（为空时完全隐藏，备案通过后直接填入即可） */
export const APP_ICP_FILING_NO: string = '';
export const MIIT_BEIAN_URL: string = 'https://beian.miit.gov.cn';

/** 隐私政策与用户协议版本与生效日期 */
export const PRIVACY_POLICY_VERSION: string = '1.0';
export const LEGAL_EFFECTIVE_DATE: string = '2026-12-25';
