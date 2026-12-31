/**
 * e2ee-v2-framing · E2EE v2 帧封拆（nonce 24B secretbox / AES-GCM [12B iv][16B tag][ct] 双 cipher 路径）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/mobile-e2ee-v2-framing.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 208   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 帧格式（源侧 :31-40 语义锚）：
 *   secretbox 路径：frame = nonce(24) ‖ secretbox(header(42)‖payload)——nonce 布局 =
 *     sessionId[0..11] ‖ FRAME_VERSION(2) ‖ directionByte ‖ payloadKindByte ‖ 0x00 ‖ counter(8B 大端)。
 *   AES-GCM 路径：frame = [12B iv][16B tag][ct]——iv 布局 = sessionId[0..1] ‖ FRAME_VERSION ‖
 *     (directionByte<<1|payloadKindByte) ‖ counter(8B 大端)；header(42B) 作 AEAD AAD（源注释 :57
 *     「Pass the 42-byte header as AEAD AAD to avoid copying the payload into a combined plaintext buffer」）。
 *   header(42B) = sessionId(32) ‖ directionByte(1) ‖ payloadKindByte(1) ‖ counter(8B 大端)。
 *   directionByte：mobile-to-desktop=0 · desktop-to-mobile=1；payloadKindByte：text=0 · binary=1。
 *
 * 🔴 R-E2 bigint 计数器选型= **BigInt API**（裁决记录件 §R-E2）：
 *   源侧 counter: bigint + MAX_COUNTER=(1n<<64n)-1n 逐字对译；判据 = 计数语义等价  *   MAX_COUNTER 溢出边界 LocalUnit 用例（第 2^64-1 合法 / 2^64 拒绝 throw）。
 *   SDK 证据：ets-loader 内置 TS 4.9.5-r4 含 lib.es2020.bigint · SDK d.ts 自身使用 bigint 字面量
 *   （@ohos.hichecker.d.ts 9223372036854775808n 等）· @arkts.utils BigIntMode 一等公民——
 *   hvigor 构建接受性终验 = ④ 装配段（fail-closed 出口 = 双 32 位分段回退）。
 *
 * ArkTS 转写纪律：secretbox seal/open 经 primitives 注入面消费（I3 nacl-secretbox 底座 · 缺省
 *   sealSecretbox/openSecretbox 未注入时回落本件内建 secretboxSeal/secretboxOpen——源侧
 *   `args.sealSecretbox ?? nacl.secretbox` 同构）；AES 路径 optional 覆盖未注入 = 抛
 *   'AES-256-GCM seal primitive is unavailable'（源侧 :54-56 文案照抄）/ open 返 null（:93-95）。
 */
import {
  secretboxSeal as builtinSecretboxSeal,
  secretboxOpen as builtinSecretboxOpen,
  SECRETBOX_NONCE_LENGTH,
  SECRETBOX_KEY_LENGTH,
  SECRETBOX_OVERHEAD_LENGTH
} from '../nacl/nacl-secretbox'
import { SecretboxOpen, SecretboxSeal, AeadSeal, AeadOpen } from '../nacl/nacl-types'
import { equalBytes } from '../nacl/nacl-bytes'

/** 源侧 :5 类型面（string union 合规形态） */
export type MobileE2EEDirection = string // 'mobile-to-desktop' | 'desktop-to-mobile'
export const MOBILE_E2EE_DIRECTION_M2D = 'mobile-to-desktop'
export const MOBILE_E2EE_DIRECTION_D2M = 'desktop-to-mobile'

/** 源侧 :33-39 常量逐字照抄（MAX_COUNTER = 2^64-1 · bigint 字面量） */
export const NONCE_LENGTH = 24
export const AES_GCM_IV_LENGTH = 12
export const AES_GCM_TAG_LENGTH = 16
export const SESSION_ID_LENGTH = 32
export const HEADER_LENGTH = SESSION_ID_LENGTH + 1 + 1 + 8 // 42
export const FRAME_VERSION = 2
export const MAX_COUNTER: bigint = (1n << 64n) - 1n

/** seal 入参形状（源侧 :41-51 对象字面量类型 → interface 合规承载） */
export interface SealMobileE2EEV2FrameArgs {
  payload: Uint8Array
  key: Uint8Array
  sessionId: Uint8Array
  direction: MobileE2EEDirection
  payloadKind: string
  counter: bigint
  cipher?: string
  sealSecretbox?: SecretboxSeal
  sealAes256Gcm?: AeadSeal
}

/** open 入参形状（源侧 :74-83） */
export interface OpenMobileE2EEV2FrameArgs {
  frame: Uint8Array
  key: Uint8Array
  sessionId: Uint8Array
  direction: MobileE2EEDirection
  payloadKind: string
  expectedCounter: bigint
  cipher?: string
  openSecretbox?: SecretboxOpen
  openAes256Gcm?: AeadOpen
}

/** 源侧 sealMobileE2EEV2Frame(:41-72) 语义照抄 */
export function sealMobileE2EEV2Frame(args: SealMobileE2EEV2FrameArgs): Uint8Array {
  validateFrameInputs(args.key, args.sessionId, args.counter)
  if (args.cipher === 'aes-256-gcm') {
    if (args.sealAes256Gcm === undefined) {
      throw new Error('AES-256-GCM seal primitive is unavailable')
    }
    // 源注释 :57：header 作 AEAD AAD 免 payload 合并拷贝
    const iv = encodeAesGcmIv(args.sessionId, args.direction, args.payloadKind, args.counter)
    const aad = encodeHeader(args.sessionId, args.direction, args.payloadKind, args.counter)
    return args.sealAes256Gcm(args.payload, iv, args.key, aad)
  }
  const nonce = encodeNonce(args.sessionId, args.direction, args.payloadKind, args.counter)
  // 源注释 :63：header+payload 直写一个明文缓冲（免额外分配拷贝）
  const plaintext = new Uint8Array(HEADER_LENGTH + args.payload.length)
  writeHeader(plaintext, args.sessionId, args.direction, args.payloadKind, args.counter)
  plaintext.set(args.payload, HEADER_LENGTH)
  const sealFn = args.sealSecretbox !== undefined ? args.sealSecretbox : builtinSecretboxSeal
  const ciphertext = sealFn(plaintext, nonce, args.key)
  const out = new Uint8Array(NONCE_LENGTH + ciphertext.length)
  out.set(nonce, 0)
  out.set(ciphertext, NONCE_LENGTH)
  return out
}

/** 源侧 openMobileE2EEV2Frame(:74-121) 语义照抄 */
export function openMobileE2EEV2Frame(args: OpenMobileE2EEV2FrameArgs): Uint8Array | null {
  validateFrameInputs(args.key, args.sessionId, args.expectedCounter)
  if (args.cipher === 'aes-256-gcm') {
    if (args.openAes256Gcm === undefined ||
      args.frame.length < AES_GCM_IV_LENGTH + AES_GCM_TAG_LENGTH) {
      return null
    }
    const iv = encodeAesGcmIv(args.sessionId, args.direction, args.payloadKind, args.expectedCounter)
    if (!equalBytes(args.frame.subarray(0, AES_GCM_IV_LENGTH), iv)) {
      return null
    }
    return args.openAes256Gcm(args.frame, iv, args.key,
      encodeHeader(args.sessionId, args.direction, args.payloadKind, args.expectedCounter))
  }
  if (args.frame.length < NONCE_LENGTH + SECRETBOX_OVERHEAD_LENGTH + HEADER_LENGTH) {
    return null
  }
  const nonce = encodeNonce(args.sessionId, args.direction, args.payloadKind, args.expectedCounter)
  if (!equalBytes(args.frame.subarray(0, NONCE_LENGTH), nonce)) {
    return null
  }
  // 源注释 :110：长度检查必须先于 open——native libsodium 对短于 MAC 的 box 会崩溃
  const openFn = args.openSecretbox !== undefined ? args.openSecretbox : builtinSecretboxOpen
  const plaintext = openFn(args.frame.subarray(NONCE_LENGTH), nonce, args.key)
  if (plaintext === null) {
    return null
  }
  const header = encodeHeader(args.sessionId, args.direction, args.payloadKind, args.expectedCounter)
  if (!equalBytes(plaintext.subarray(0, HEADER_LENGTH), header)) {
    return null
  }
  return plaintext.subarray(HEADER_LENGTH)
}

// ---- 内部编码助手（源侧 :123-208 逐字对译 · bigint 计数器） ----

function writeHeader(
  target: Uint8Array,
  sessionId: Uint8Array,
  direction: MobileE2EEDirection,
  payloadKind: string,
  counter: bigint
): void {
  target.set(sessionId, 0)
  target[SESSION_ID_LENGTH] = directionByte(direction)
  target[SESSION_ID_LENGTH + 1] = payloadKindByte(payloadKind)
  writeUint64(target, SESSION_ID_LENGTH + 2, counter)
}

function encodeHeader(
  sessionId: Uint8Array,
  direction: MobileE2EEDirection,
  payloadKind: string,
  counter: bigint
): Uint8Array {
  const header = new Uint8Array(HEADER_LENGTH)
  writeHeader(header, sessionId, direction, payloadKind, counter)
  return header
}

function encodeNonce(
  sessionId: Uint8Array,
  direction: MobileE2EEDirection,
  payloadKind: string,
  counter: bigint
): Uint8Array {
  const nonce = new Uint8Array(NONCE_LENGTH)
  // 源注释 :156：fresh per-socket keys/sessionId 使 direction/kind/counter nonce 布局唯一（免再抽 RNG）
  nonce.set(sessionId.subarray(0, 12), 0)
  nonce[12] = FRAME_VERSION
  nonce[13] = directionByte(direction)
  nonce[14] = payloadKindByte(payloadKind)
  nonce[15] = 0
  writeUint64(nonce, 16, counter)
  return nonce
}

function encodeAesGcmIv(
  sessionId: Uint8Array,
  direction: MobileE2EEDirection,
  payloadKind: string,
  counter: bigint
): Uint8Array {
  const iv = new Uint8Array(AES_GCM_IV_LENGTH)
  // 源注释 :173：per-direction 256-bit key + monotonic 64-bit counter + payloadKind 使每枚 96-bit IV 唯一
  iv[0] = sessionId[0]
  iv[1] = sessionId[1]
  iv[2] = FRAME_VERSION
  iv[3] = (directionByte(direction) << 1) | payloadKindByte(payloadKind)
  writeUint64(iv, 4, counter)
  return iv
}

function directionByte(direction: MobileE2EEDirection): number {
  return direction === MOBILE_E2EE_DIRECTION_M2D ? 0 : 1
}

function payloadKindByte(kind: string): number {
  return kind === 'text' ? 0 : 1
}

/** 源侧 validateFrameInputs(:190-200)：key/sessionId 定长 + counter bigint 界内（溢出 throw） */
function validateFrameInputs(key: Uint8Array, sessionId: Uint8Array, counter: bigint): void {
  if (key.length !== SECRETBOX_KEY_LENGTH) {
    throw new Error('Invalid E2EE v2 key length: ' + key.length)
  }
  if (sessionId.length !== SESSION_ID_LENGTH) {
    throw new Error('Invalid E2EE v2 session ID length: ' + sessionId.length)
  }
  if (counter < 0n || counter > MAX_COUNTER) {
    throw new Error('Invalid E2EE v2 counter: ' + counter)
  }
}

/** 源侧 writeUint64(:202-208)：bigint → 8 字节大端序写入（index 7 = LSB → target[offset+7] · & 0xffn / >>= 8n 逐字对译） */
function writeUint64(target: Uint8Array, offset: number, value: bigint): void {
  let remaining = value
  for (let index = 7; index >= 0; index--) {
    target[offset + index] = Number(remaining & 0xffn)
    remaining >>= 8n
  }
}
