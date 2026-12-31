/**
 * nacl-hkdf · HKDF-SHA256（RFC 5869）+ orca E2EE v2 key schedule（源侧语义等价移植）
 *
 * 源锚：orca `src/shared/remote-runtime/e2ee/paired-e2ee-v2-key-schedule.ts`（36 行全读）——
 *   SALT_LABEL = 'orca-mobile-e2ee/v2/salt\0' · INFO_LABEL = 'orca-mobile-e2ee/v2/session\0'
 *   · transcriptHash = sha256(transcript) · salt = sha256(SALT_LABEL‖clientNonce‖desktopNonce)
 *   · info = INFO_LABEL‖transcriptHash · expanded = HKDF-SHA256(ikm=sharedSecret, salt, info, 96)
 *   · 切分 = [0..31] mobileToDesktopKey / [32..63] desktopToMobileKey / [64..95] sessionId
 *   · 长度校验 = sharedSecret/clientNonce/desktopNonce 各 32 字节（requireLength 同构抛 Error）。
 * HKDF 语义锚：@noble/hashes hkdf（extract = HMAC(salt, ikm) · expand = T_i = HMAC(prk, T_{i-1}‖info‖i)）。
 * 判据 = 与 orcad 互操作握手成功（实跑）。
 */
import { sha256, hmacSha256 } from './nacl-sha256'
import { concatBytes } from './nacl-bytes'
import { utf8Encode } from './nacl-utf8'
import { V2KeySchedule, V2KeyScheduleArgs } from './nacl-types'

const SALT_LABEL: Uint8Array = utf8Encode('orca-mobile-e2ee/v2/salt\0')
const INFO_LABEL: Uint8Array = utf8Encode('orca-mobile-e2ee/v2/session\0')

function requireLength(bytes: Uint8Array, expected: number, label: string): void {
  if (bytes.length !== expected) {
    throw new Error('Invalid ' + label + ': expected ' + expected + ' bytes, got ' + bytes.length)
  }
}

/** HKDF-SHA256（RFC 5869 · extract-then-expand · length ≤ 255*32） */
export function hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  const prk = hmacSha256(salt, ikm)
  const out = new Uint8Array(length)
  // 显式 bare 标注：TS5.7+ Uint8Array 泛型化（ArrayBuffer vs ArrayBufferLike）——函数返回值为
  // Uint8Array<ArrayBufferLike>，赋回 new Uint8Array(0) 推断的 <ArrayBuffer> 会 TS2322（I3 首跑实证）
  let t: Uint8Array = new Uint8Array(0)
  let written = 0
  let iteration = 1
  while (written < length) {
    const iterationByte = new Uint8Array(1)
    iterationByte[0] = iteration
    const block = concatBytes([t, info, iterationByte])
    t = hmacSha256(prk, block)
    const take = Math.min(32, length - written)
    out.set(t.subarray(0, take), written)
    written += take
    iteration += 1
  }
  return out
}

// 类型面单一来源 = nacl-types.ets（V2KeySchedule / V2KeyScheduleArgs · 防 arkts-no-decl-merging 跨文件重名）

/** deriveV2KeySchedule（源侧 derivePairedE2EEV2KeySchedule 语义等价 · 判据 = orcad 互操作握手） */
export function deriveV2KeySchedule(args: V2KeyScheduleArgs): V2KeySchedule {
  requireLength(args.sharedSecret, 32, 'shared secret')
  requireLength(args.clientNonce, 32, 'client nonce')
  requireLength(args.desktopNonce, 32, 'desktop nonce')

  const transcriptHash = sha256(args.transcript)
  const salt = sha256(concatBytes([SALT_LABEL, args.clientNonce, args.desktopNonce]))
  const info = concatBytes([INFO_LABEL, transcriptHash])
  const expanded = hkdfSha256(args.sharedSecret, salt, info, 96)
  return {
    mobileToDesktopKey: expanded.subarray(0, 32),
    desktopToMobileKey: expanded.subarray(32, 64),
    sessionId: expanded.subarray(64, 96),
    transcriptHash
  }
}