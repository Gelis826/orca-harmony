/**
 * e2ee-v2-client-session · E2EE v2 客户端会话（握手产物 → 帧序数计数器封拆通道）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/paired-e2ee-v2-client-session.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 219   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（原文「cipher 协商 → 密钥调度 → 帧序数计数器（bigint · MAX_COUNTER=2^64-1）」）：
 *   ① create：ephemeral keyPair（或注入）+ clientNonce 32B（或注入）+ cipher 能力集过滤
 *      （aes-256-gcm 仅当 seal/open AEAD 原语在位才 offer——:56-63 语义照抄）→ e2ee_hello 构造。
 *   ② classifyReady：validate 失败 = unexpected · desktopPublicKey 与钉住公钥不等 = host_key_mismatch
 *      · 否则 accepted（:97-105 三型照抄——verdict 五型的会话侧三型；另两型 invalid/downgrade_refused
 *      在握手装配层 paired-e2ee-client-handshake 判定）。
 *   ③ acceptReady：sharedSecret（precompute 优先 ?? deriveSharedKey）+ transcript（contract 编码）
 *      + 双 nonce → deriveV2KeySchedule 四元组 · cipher = selection.cipher ?? xsalsa20-poly1305
 *      · transcriptHashB64 = encodeBase64(schedule.transcriptHash)（:107-125 照抄）。
 *   ④ 计数器：inboundCounter/outboundCounter bigint 0 起 · open 成功（非 null）即 inboundCounter++
 *      · seal 成功即 outboundCounter++（:184-186/:199-204 照抄——成功递增语义 = 失步 fail-fast 底座）。
 *   ⑤ open 无 schedule = 返 null（:170-172）· seal 无 schedule = 抛 'E2EE v2 ready has not been
 *      accepted'（:190-192）· openText/openBinary/sealText/sealBinary 四面照抄。
 *
 * R-E2 承接：计数器 = bigint（0n / ++ / 比较）——选型裁决见 e2ee-v2-framing.ets 头注 + 记录件。
 * ArkTS 转写纪律：对象构造 = 分支定形字面量（免运行时加属性 · arkts 对象布局纪律）；
 *   可选字段经 helper 定形返回；precomputed ??= 语义 → 显式 if 赋值。
 */
import {
  MobileE2EEV2Handshake,
  MobileE2EEV2Capabilities,
  MobileE2EEV2Context,
  MobileE2EEV2Hello,
  MobileE2EETransport,
  MOBILE_E2EE_CIPHER_AES_GCM,
  MOBILE_E2EE_CIPHER_XSALSA,
  MOBILE_E2EE_V2_PROTOCOL,
  encodeMobileE2EEV2Transcript,
  validateMobileE2EEV2Handshake
} from './e2ee-v2-contract'
import {
  MOBILE_E2EE_DIRECTION_D2M,
  MOBILE_E2EE_DIRECTION_M2D,
  openMobileE2EEV2Frame,
  sealMobileE2EEV2Frame
} from './e2ee-v2-framing'
// 类型面循环（interface-only · 编译期擦除）：session 名义实现通道面（ArkTS 类赋值接口需 implements）
import { PairedE2EEChannel } from './e2ee-client-handshake'
import { PairedE2EEKeyPair, V2KeySchedule } from '../nacl/nacl-types'
import { NaClPrimitivesArkts } from '../nacl/nacl-primitives'
import { equalBytes } from '../nacl/nacl-bytes'
import { utf8Encode, utf8Decode } from '../nacl/nacl-utf8'

/** classifyReady 产物三型（源侧 :29 照抄 · verdict 五型的会话侧子集） */
export type PairedE2EEV2ReadyResult = string // 'accepted' | 'host_key_mismatch' | 'unexpected'
export const V2_READY_ACCEPTED = 'accepted'
export const V2_READY_HOST_KEY_MISMATCH = 'host_key_mismatch'
export const V2_READY_UNEXPECTED = 'unexpected'

/** create 入参形状（源侧 :16-24） */
export interface PairedE2EEV2ClientSessionArgs {
  primitives: NaClPrimitivesArkts
  desktopPublicKeyB64: string
  transport: MobileE2EETransport
  relayHostId?: string
  clientNonce?: Uint8Array
  clientKeyPair?: PairedE2EEKeyPair
  ciphers?: string[]
}

export class PairedE2EEV2ClientSession implements PairedE2EEChannel {
  readonly hello: MobileE2EEV2Hello
  private readonly primitives: NaClPrimitivesArkts
  private readonly clientSecretKey: Uint8Array
  private readonly pinnedDesktopPublicKey: Uint8Array
  private inboundCounter: bigint = 0n
  private outboundCounter: bigint = 0n
  private schedule: V2KeySchedule | null = null
  private precomputedSharedSecret: Uint8Array | null = null
  private cipher: string = MOBILE_E2EE_CIPHER_XSALSA
  private transcriptHashB64Value: string | null = null

  private constructor(
    primitives: NaClPrimitivesArkts,
    clientSecretKey: Uint8Array,
    pinnedDesktopPublicKey: Uint8Array,
    hello: MobileE2EEV2Hello
  ) {
    this.primitives = primitives
    this.clientSecretKey = clientSecretKey
    this.pinnedDesktopPublicKey = pinnedDesktopPublicKey
    this.hello = hello
  }

  static create(args: PairedE2EEV2ClientSessionArgs): PairedE2EEV2ClientSession {
    const primitives = args.primitives
    const keyPair = args.clientKeyPair !== undefined ? args.clientKeyPair : primitives.generateKeyPair()
    const clientNonce = args.clientNonce !== undefined ? args.clientNonce : primitives.randomBytes(32)
    if (clientNonce.length !== 32) {
      throw new Error('Invalid client nonce length: ' + clientNonce.length)
    }
    // 源侧 :56-63：aes-256-gcm 仅当 AEAD seal/open 原语在位才进能力集（期缺省不注入 = 不 offer）
    let offeredCiphers: string[] | undefined = undefined
    if (args.ciphers !== undefined && args.ciphers.length > 0) {
      const filtered: string[] = []
      for (let i = 0; i < args.ciphers.length; i++) {
        const cipher = args.ciphers[i]
        if (cipher !== MOBILE_E2EE_CIPHER_AES_GCM ||
          (primitives.sealAes256Gcm !== undefined && primitives.openAes256Gcm !== undefined)) {
          filtered.push(cipher)
        }
      }
      if (filtered.length > 0) {
        offeredCiphers = filtered
      }
    }
    const relayHostId = args.relayHostId
    return new PairedE2EEV2ClientSession(
      primitives,
      keyPair.secretKey,
      primitives.publicKeyFromBase64(args.desktopPublicKeyB64),
      {
        type: 'e2ee_hello',
        v: 2,
        clientPublicKeyB64: primitives.publicKeyToBase64(keyPair.publicKey),
        clientNonceB64: primitives.encodeBase64(clientNonce),
        capabilities: buildCapabilities(offeredCiphers),
        context: buildContext(args.transport, relayHostId)
      }
    )
  }

  // 源注释 :89：idle TCP/TLS/relay 等待期预计算 Curve25519 DH，使 acceptReady 只跑 HKDF
  precomputeSharedSecret(): void {
    if (this.precomputedSharedSecret === null) {
      this.precomputedSharedSecret = this.primitives.deriveSharedKey(
        this.clientSecretKey,
        this.pinnedDesktopPublicKey
      )
    }
  }

  classifyReady(ready: Object | null): string {
    const handshake = validateMobileE2EEV2Handshake(this.hello, ready)
    if (handshake === null) {
      return V2_READY_UNEXPECTED
    }
    if (!equalBytes(handshake.desktopPublicKey, this.pinnedDesktopPublicKey)) {
      return V2_READY_HOST_KEY_MISMATCH
    }
    return this.acceptHandshake(handshake)
  }

  acceptReady(ready: Object | null): boolean {
    return this.classifyReady(ready) === V2_READY_ACCEPTED
  }

  isReady(): boolean {
    return this.transcriptHashB64Value !== null
  }

  transcriptHashB64(): string {
    if (this.transcriptHashB64Value === null) {
      throw new Error('E2EE v2 ready has not been accepted')
    }
    return this.transcriptHashB64Value
  }

  openText(frameB64: string): string | null {
    const frame = this.decodeCanonicalBase64(frameB64)
    if (frame === null) {
      return null
    }
    const plaintext = this.openFrame(frame, 'text')
    if (plaintext === null) {
      return null
    }
    return utf8Decode(plaintext)
  }

  openBinary(frame: Uint8Array): Uint8Array | null {
    return this.openFrame(frame, 'binary')
  }

  sealText(plaintext: string): string {
    return this.primitives.encodeBase64(this.sealFrame(utf8Encode(plaintext), 'text'))
  }

  sealBinary(plaintext: Uint8Array): Uint8Array {
    return this.sealFrame(plaintext, 'binary')
  }

  // 源侧 :168-187：无 schedule = null（不抛）；open 成功（非 null）即 inboundCounter++
  private openFrame(frame: Uint8Array, payloadKind: string): Uint8Array | null {
    if (this.schedule === null) {
      return null
    }
    const plaintext = openMobileE2EEV2Frame({
      frame,
      key: this.schedule.desktopToMobileKey,
      sessionId: this.schedule.sessionId,
      direction: MOBILE_E2EE_DIRECTION_D2M,
      payloadKind,
      expectedCounter: this.inboundCounter,
      cipher: this.cipher,
      openSecretbox: this.primitives.openSecretbox,
      openAes256Gcm: this.primitives.openAes256Gcm
    })
    if (plaintext !== null) {
      this.inboundCounter++
    }
    return plaintext
  }

  // 源侧 :189-205：无 schedule = 抛；seal 成功即 outboundCounter++
  private sealFrame(plaintext: Uint8Array, payloadKind: string): Uint8Array {
    if (this.schedule === null) {
      throw new Error('E2EE v2 ready has not been accepted')
    }
    const frame = sealMobileE2EEV2Frame({
      payload: plaintext,
      key: this.schedule.mobileToDesktopKey,
      sessionId: this.schedule.sessionId,
      direction: MOBILE_E2EE_DIRECTION_M2D,
      payloadKind,
      counter: this.outboundCounter,
      cipher: this.cipher,
      sealSecretbox: this.primitives.sealSecretbox,
      sealAes256Gcm: this.primitives.sealAes256Gcm
    })
    this.outboundCounter++
    return frame
  }

  // 源侧 :107-125 acceptReady 本体（classifyReady accepted 分支消费）
  private acceptHandshake(handshake: MobileE2EEV2Handshake): string {
    const sharedSecret = this.precomputedSharedSecret !== null
      ? this.precomputedSharedSecret
      : this.primitives.deriveSharedKey(this.clientSecretKey, this.pinnedDesktopPublicKey)
    this.schedule = this.primitives.deriveV2KeyScheduleFn({
      sharedSecret,
      transcript: encodeMobileE2EEV2Transcript(handshake),
      clientNonce: handshake.clientNonce,
      desktopNonce: handshake.desktopNonce
    })
    const selectedCipher = handshake.ready.selection.cipher
    this.cipher = selectedCipher !== undefined ? selectedCipher : MOBILE_E2EE_CIPHER_XSALSA
    this.transcriptHashB64Value = this.primitives.encodeBase64(this.schedule.transcriptHash)
    return V2_READY_ACCEPTED
  }

  // 源侧 :208-218：primitives.decodeCanonicalBase64 优先；缺省 = 宽容解码 + 重编码对账
  private decodeCanonicalBase64(value: string): Uint8Array | null {
    const canonical = this.primitives.decodeCanonicalBase64Fn(value)
    if (canonical !== null) {
      return canonical
    }
    try {
      const bytes = this.primitives.decodeBase64(value)
      return this.primitives.encodeBase64(bytes) === value ? bytes : null
    } catch {
      return null
    }
  }
}

// ---- 对象构造定形助手（ArkTS 对象布局纪律：分支定形字面量 · 免运行时加属性 · 接口类型承载） ----

function buildCapabilities(offeredCiphers: string[] | undefined): MobileE2EEV2Capabilities {
  if (offeredCiphers !== undefined) {
    return { framing: [2], payloadKinds: ['text', 'binary'], ciphers: offeredCiphers }
  }
  return { framing: [2], payloadKinds: ['text', 'binary'] }
}

function buildContext(transport: MobileE2EETransport, relayHostId: string | undefined): MobileE2EEV2Context {
  if (relayHostId !== undefined) {
    return {
      protocol: MOBILE_E2EE_V2_PROTOCOL,
      initiator: 'mobile',
      responder: 'desktop',
      transport,
      relayHostId
    }
  }
  return {
    protocol: MOBILE_E2EE_V2_PROTOCOL,
    initiator: 'mobile',
    responder: 'desktop',
    transport
  }
}
