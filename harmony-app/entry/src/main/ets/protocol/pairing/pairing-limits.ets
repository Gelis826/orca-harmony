/**
 * pairing-limits · 配对协议上限常量（源侧照抄 · 七字段/码长/URL 上限单一事实源）
 *
 * SOURCE: src/shared/remote-runtime/pairing/mobile-pairing-protocol-limits.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 6   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚：码长上限 128KB / 输入上限 = 码长+1KB / endpoint 16KB / deviceToken 64KB /
 *   publicKeyB64 4KB / relay URL 2KB（逐常量照抄——FR-02 七字段还原的尺寸边界底座）。
 */
export const PAIRING_CODE_MAX_CHARACTERS = 128 * 1024
export const PAIRING_INPUT_MAX_CHARACTERS = PAIRING_CODE_MAX_CHARACTERS + 1024
export const PAIRING_ENDPOINT_MAX_CHARACTERS = 16 * 1024
export const PAIRING_DEVICE_TOKEN_MAX_CHARACTERS = 64 * 1024
export const PAIRING_PUBLIC_KEY_MAX_CHARACTERS = 4 * 1024
export const PAIRING_RELAY_URL_MAX_CHARACTERS = 2048
