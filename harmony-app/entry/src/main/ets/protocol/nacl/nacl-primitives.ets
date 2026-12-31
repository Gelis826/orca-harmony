/**
 * nacl-primitives · NaCl 原语注入层
 *
 * 🔴 接口形状 = 源侧照抄：orca `src/shared/remote-runtime/e2ee/paired-e2ee-primitives.ts:14-42`（42 行全读）
 *   ——15 项原语接口逐字对齐（11 必需 + 4 optional 覆盖 + decodeCanonicalBase64/decodeUtf8 语义注释位保留）。
 *   本件 = 双候选选型之**候选 B（tweetnacl 等价移植）落位**；候选 A（@kit.CryptoArchitectureKit）实测裁决记录
 *   = 互操作记录件（判据 = 与 orcad 互操作握手成功）。
 *
 * 实现底座（全部本仓纯逻辑 · clean-room 移植 tweetnacl 语义）：
 *   generateKeyPair/deriveSharedKey → nacl-curve25519（X25519）+ nacl-secretbox（boxBeforeNm）
 *   randomBytes → RngSource 注入（设备侧 I4+ 装 cryptoFramework 适配 · 缺省 fail-closed）
 *   base64 四件 → nacl-base64（canonical 严格校验 = decodeNodeCanonicalBase64 同构五查）
 *   sealLegacyText/openLegacyText/sealLegacyBinary/openLegacyBinary → nacl-secretbox（NaCl box = secretbox + X25519 共享密钥 · nonce+ciphertext bundle）
 *   sealSecretbox/openSecretbox → nacl-secretbox 直出（optional 覆盖 · v2 帧路径消费）
 *   decodeUtf8 → nacl-utf8（TextDecoder 等价）
 *   deriveV2KeySchedule → nacl-hkdf（HKDF-SHA256 · 源侧 key schedule 语义等价）
 *   sealAes256Gcm/openAes256Gcm = **缺省不注入**（optional · 设备侧 cryptoFramework AEAD I4+ 再议——spike 期缺省即
 *   「tweetnacl 路径」语义：v2 帧走 secretbox cipher · 与 orcad 协商面兼容）。I4 补位：类面增 optional
 *   注入槽（缺省 undefined = 不注入语义不变 · 设备侧 AEAD 装配点 I4+/I6 经此注入——源侧 optional :32 语义）。
*/
import { PairedE2EEKeyPair, V2KeySchedule, V2KeyScheduleArgs, AeadSeal, AeadOpen } from './nacl-types'
import { RngSource, MissingRngSource } from './nacl-rng'
import { cryptoScalarMultBase } from './nacl-curve25519'
import {
  boxBeforeNm,
  secretboxSeal,
  secretboxOpen,
  SECRETBOX_NONCE_LENGTH,
  BOX_PUBLIC_KEY_LENGTH,
  BOX_SECRET_KEY_LENGTH
} from './nacl-secretbox'
import { encodeBase64, decodeBase64, decodeCanonicalBase64 } from './nacl-base64'
import { utf8Encode, utf8Decode } from './nacl-utf8'
import { deriveV2KeySchedule } from './nacl-hkdf'
import { concatBytes } from './nacl-bytes'

/**
 * NaClPrimitives · ArkTS 侧原语实现（接口形状 = 源侧 15 项照抄）。
 * 装配姿势：`new NaClPrimitivesArkts(rng)`——rng 缺省 = MissingRngSource（fail-closed）。
 */
export class NaClPrimitivesArkts {
  private readonly rng: RngSource
  /** sealAes256Gcm optional 注入槽（源侧 :32 语义 · 缺省 undefined = 不注入 · v2 帧 AES-GCM 路径消费面） */
  sealAes256Gcm?: AeadSeal
  /** openAes256Gcm optional 注入槽（源侧 :35 语义 · 缺省 undefined = 不注入 · 认证失败 = null 语义） */
  openAes256Gcm?: AeadOpen

  constructor(rng?: RngSource) {
    this.rng = rng !== undefined ? rng : new MissingRngSource()
  }

  // ---- 1. 密钥对 / 共享密钥 / 随机源 ----

  /** generateKeyPair：sk = randomBytes(32)（clamping 由 scalarMult 内化）· pk = 9^sk（tweetnacl box.keyPair 同构） */
  generateKeyPair(): PairedE2EEKeyPair {
    const secretKey = new Uint8Array(BOX_SECRET_KEY_LENGTH)
    this.rng.fill(secretKey, 0, BOX_SECRET_KEY_LENGTH)
    const publicKey = new Uint8Array(BOX_PUBLIC_KEY_LENGTH)
    cryptoScalarMultBase(publicKey, secretKey)
    return { publicKey, secretKey }
  }

  /** deriveSharedKey：X25519(ourSecretKey, peerPublicKey) + HSalsa20 零 nonce（源侧 e2ee.ts deriveSharedKey 语义） */
  deriveSharedKey(ourSecretKey: Uint8Array, peerPublicKey: Uint8Array): Uint8Array {
    if (ourSecretKey.length !== BOX_SECRET_KEY_LENGTH) {
      throw new Error('bad secret key size')
    }
    if (peerPublicKey.length !== BOX_PUBLIC_KEY_LENGTH) {
      throw new Error('bad public key size')
    }
    return boxBeforeNm(peerPublicKey, ourSecretKey)
  }

  /** randomBytes：RngSource 注入面（缺省 fail-closed · 设备侧 I4+ 装 cryptoFramework） */
  randomBytes(length: number): Uint8Array {
    if (length < 0) {
      throw new Error('bad random length')
    }
    const out = new Uint8Array(length)
    this.rng.fill(out, 0, length)
    return out
  }

  // ---- 2. base64 四件（canonical 严格校验语义分界 = 源侧注释 :20/:36） ----

  encodeBase64(bytes: Uint8Array): string {
    return encodeBase64(bytes)
  }

  /** decodeBase64：宽容版（atob 等价）——非法输入抛 Error（「Throws on input the platform decoder rejects」） */
  decodeBase64(value: string): Uint8Array {
    return decodeBase64(value)
  }

  /** publicKeyFromBase64：32 字节长度校验 + 解码（源侧 e2ee.ts publicKeyFromBase64 同构） */
  publicKeyFromBase64(value: string): Uint8Array {
    const key = decodeBase64(value)
    if (key.length !== BOX_PUBLIC_KEY_LENGTH) {
      throw new Error('bad public key size')
    }
    return key
  }

  publicKeyToBase64(key: Uint8Array): string {
    if (key.length !== BOX_PUBLIC_KEY_LENGTH) {
      throw new Error('bad public key size')
    }
    return encodeBase64(key)
  }

  /** decodeCanonicalBase64（optional 位 · 「Null for anything but canonical padded base64」） */
  decodeCanonicalBase64Fn(value: string): Uint8Array | null {
    return decodeCanonicalBase64(value)
  }

  // ---- 3. legacy 通道（NaCl box = nonce(24)‖ciphertext bundle · base64 串） ----

  /** sealLegacyText：明文 → box seal → base64（源侧 e2ee.ts encrypt 同构：随机 nonce + 共享密钥 secretbox） */
  sealLegacyText(plaintext: string, sharedKey: Uint8Array): string {
    const nonce = this.randomBytes(SECRETBOX_NONCE_LENGTH)
    const bundle = secretboxSeal(utf8Encode(plaintext), nonce, sharedKey)
    return encodeBase64(concatBytes([nonce, bundle]))
  }

  /** openLegacyText：base64 解码 → 拆 nonce/bundle → open（MAC 败 = null · 源侧 decrypt 同构） */
  openLegacyText(frame: string, sharedKey: Uint8Array): string | null {
    const packed = decodeBase64(frame)
    if (packed.length < SECRETBOX_NONCE_LENGTH + 16) {
      return null
    }
    const nonce = packed.subarray(0, SECRETBOX_NONCE_LENGTH)
    const bundle = packed.subarray(SECRETBOX_NONCE_LENGTH)
    const plain = secretboxOpen(bundle, nonce, sharedKey)
    return plain !== null ? utf8Decode(plain) : null
  }

  /** sealLegacyBinary：二进制明文 → nonce‖bundle（源侧 encryptBytes 同构） */
  sealLegacyBinary(plaintext: Uint8Array, sharedKey: Uint8Array): Uint8Array {
    const nonce = this.randomBytes(SECRETBOX_NONCE_LENGTH)
    const bundle = secretboxSeal(plaintext, nonce, sharedKey)
    return concatBytes([nonce, bundle])
  }

  /** openLegacyBinary：拆包 open（源侧 decryptBytes 同构：长度不足 = null） */
  openLegacyBinary(frame: Uint8Array, sharedKey: Uint8Array): Uint8Array | null {
    if (frame.length < SECRETBOX_NONCE_LENGTH + 16) {
      return null
    }
    const nonce = frame.subarray(0, SECRETBOX_NONCE_LENGTH)
    const bundle = frame.subarray(SECRETBOX_NONCE_LENGTH)
    return secretboxOpen(bundle, nonce, sharedKey)
  }

  // ---- 4. secretbox 直出（optional 覆盖位 · v2 帧路径消费 · SecretboxOpen/Seal 类型面照抄） ----

  /** sealSecretbox（optional 覆盖）：nacl.secretbox 语义直出 [16B MAC ‖ ct] */
  sealSecretbox(message: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array {
    return secretboxSeal(message, nonce, key)
  }

  /** openSecretbox（optional 覆盖）：MAC 败 = null */
  openSecretbox(box: Uint8Array, nonce: Uint8Array, key: Uint8Array): Uint8Array | null {
    return secretboxOpen(box, nonce, key)
  }

  // ---- 5. 编码/调度 ----

  /** decodeUtf8（TextDecoder 等价 · 纯逻辑自持实现） */
  decodeUtf8(bytes: Uint8Array): string {
    return utf8Decode(bytes)
  }

  /** deriveV2KeySchedule（HKDF-SHA256 · 源侧 key schedule 语义等价 · 判据 = orcad 互操作） */
  deriveV2KeyScheduleFn(args: V2KeyScheduleArgs): V2KeySchedule {
    return deriveV2KeySchedule(args)
  }
}

/**
 * 15 项接口形状对账件（源侧 paired-e2ee-primitives.ts:14-42 逐项映射 · 裁决证据链）：
 * | 源侧项 | ArkTS 落位 |
 * | generateKeyPair | NaClPrimitivesArkts.generateKeyPair |
 * | deriveSharedKey | .deriveSharedKey |
 * | randomBytes | .randomBytes（RngSource 注入） |
 * | encodeBase64 / decodeBase64 | .encodeBase64 / .decodeBase64 |
 * | publicKeyFromBase64 / publicKeyToBase64 | .publicKeyFromBase64 / .publicKeyToBase64 |
 * | sealLegacyText / openLegacyText | .sealLegacyText / .openLegacyText |
 * | sealLegacyBinary / openLegacyBinary | .sealLegacyBinary / .openLegacyBinary |
 * | openSecretbox / sealSecretbox（optional） | .openSecretbox / .sealSecretbox |
 * | decodeCanonicalBase64（optional） | .decodeCanonicalBase64Fn |
 * | decodeUtf8（optional） | .decodeUtf8 |
 * | sealAes256Gcm / openAes256Gcm（optional） | 不注入（spike 期缺省 = secretbox cipher 协商面） |
 * | deriveV2KeySchedule | .deriveV2KeyScheduleFn |
 */
