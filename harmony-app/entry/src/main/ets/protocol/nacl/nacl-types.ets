/**
 * nacl-types · E2EE 原语类型面（源侧 paired-e2ee-primitives.ts:4-11 + mobile-e2ee-v2-framing.ts:8-27 照抄）
 *
 * 源锚：PairedE2EEKeyPair / PairedE2EEV2KeySchedule（paired-e2ee-primitives.ts:4-11 逐字）
 *   + SecretboxOpen/SecretboxSeal/AeadSeal/AeadOpen（mobile-e2ee-v2-framing.ts:8-27 类型面——
 *   对象形状 = interface（ArkTS 禁 type 别名对象字面量 arkts-no-obj-literals-as-types）；
 *   函数形状 = 函数类型别名（源侧原形 · ArkTS arkts-no-call-signatures 禁 interface 调用签名——
 *   I4 装配段修正：interface 调用签名形态hvigor ohosTest 腿报 10605014 ×4，改函数类型别名）。
 */

/** 源侧 PairedE2EEKeyPair（:4-7） */
export interface PairedE2EEKeyPair {
  publicKey: Uint8Array
  secretKey: Uint8Array
}

/** 源侧 PairedE2EEV2KeySchedule（:9-14） */
export interface V2KeySchedule {
  mobileToDesktopKey: Uint8Array
  desktopToMobileKey: Uint8Array
  sessionId: Uint8Array
  transcriptHash: Uint8Array
}

/** v2 握手 transcript 四件套入参（源侧 deriveV2KeySchedule 入参形状 :38-43） */
export interface V2KeyScheduleArgs {
  sharedSecret: Uint8Array
  transcript: Uint8Array
  clientNonce: Uint8Array
  desktopNonce: Uint8Array
}

/** 源侧 SecretboxOpen（mobile-e2ee-v2-framing.ts:8-12 · 函数类型别名原形）：认证失败 = null */
export type SecretboxOpen = (
  box: Uint8Array,
  nonce: Uint8Array,
  key: Uint8Array
) => Uint8Array | null

/** 源侧 SecretboxSeal（:15 · 函数类型别名原形）：MAC 后随密文（tweetnacl 返回姿势） */
export type SecretboxSeal = (
  message: Uint8Array,
  nonce: Uint8Array,
  key: Uint8Array
) => Uint8Array

/** 源侧 AeadSeal（mobile-e2ee-v2-framing.ts:18-23 · I4 补位）：AES-256-GCM AEAD seal 返回 [12B iv][16B tag][ct] */
export type AeadSeal = (
  plaintext: Uint8Array,
  iv: Uint8Array,
  key: Uint8Array,
  aad: Uint8Array
) => Uint8Array

/** 源侧 AeadOpen（:26-31 · I4 补位）：取 [12B iv][16B tag][ct]；认证失败 = null */
export type AeadOpen = (
  frame: Uint8Array,
  iv: Uint8Array,
  key: Uint8Array,
  aad: Uint8Array
) => Uint8Array | null
