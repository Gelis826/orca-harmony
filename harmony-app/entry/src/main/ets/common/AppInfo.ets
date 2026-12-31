/**
 * 应用身份信息（common 层 · 跨层共用常量）
 *
 * 🔴 BUNDLE_NAME = `ai.assistant.orca` 定稿钢印。
 * 钢印三处一致纪律（S3 验收断言件）：
 *   ① AppScope/app.json5 bundleName（工程配置面）
 *   ② 签名 Profile p7b 包名段（签名物料面 · AGC 事务闭合后实测断言）
 *   ③ `hdc shell aa start -b ai.assistant.orca`（装机启动命令口径面）
 * 三处任一不一致即装配失败（step-m-mobile §四口径）。本件 = 代码侧单一事实源（I6 装机闭环断言件消费）。
 */
export const BUNDLE_NAME: string = 'ai.assistant.orca'
export const APP_VERSION_NAME: string = '0.1.0'
export const APP_VERSION_CODE: number = 1000000