/**
 * e2ee-physical-channel-core · E2EE v2 物理通道协议核（状态机 + 计数器 fail-fast · WS I/O 归 I6）
 *
 * SOURCE: src/shared/remote-runtime/relay/client/paired-e2ee-v2-physical-channel.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 271   // wc -l 口径供复核（R-E1 照抄清单核对面 · I4 子集 = 状态机+计数器面）
 * 
 *
 * 语义锚（源侧注释逐条保留）：
 *   ① 状态机三态（源 :21）：awaiting-ready → awaiting-authenticated → ready（SM-2 对应）。
 *   ② MAX_CONSECUTIVE_DECRYPT_FAILURES = 5（源 :25 + 注释「Match desktop E2EEChannel: tolerate
 *      isolated noise, fail fast on counter desync instead of waiting for liveness timeout」）。
 *   ③ finishOpenedMessage（源 :170-205 逐条）：plaintext null 且 state=awaiting-authenticated →
 *      抛 'E2EE v2 authentication decryption failed'（auth 相位失败直抛 · 不计数）；否则
 *      ++consecutiveDecryptFailures >= 5 → 抛 'Too many E2EE v2 decryption failures'；
 *      成功（非 null）即计数归零。awaiting-authenticated 收到非 null：classifyAuthReply →
 *      rejected → PairedE2EEAuthenticationError(code, deviceId)；非 authenticated → 抛
 *      'Invalid E2EE v2 authenticated response'；authenticated → state=ready + onAuthenticated()。
 *   ④ acceptReady（源 :207-221）：非 string → 抛 'Expected plaintext E2EE v2 ready'；
 *      verdict ≠ accepted → host_key_mismatch 抛 PairedE2EEHostKeyMismatchError（钉住文案）、
 *      其余抛 'Invalid E2EE v2 ready'；accepted → state=awaiting-authenticated + sendAuth。
 *   ⑤ sendAuth（源 :223-252 + 注释「Why direct, not queued: auth is counter 0」）：sealAuthSync
 *      同步帧直发；异步 sealAuth .then 直发；generation 防旧代回调（dispose 后失效）。
 *   ⑥ generation/dispose（源 :135-141）：dispose → generation++ + authSent/consecutiveDecryptFailures
 *      复位——代际隔离 = 重连后旧 socket 消息不污染新状态。
 *   ⑦ sendEarlyText（源 :113-118 + 注释「Pipeline post-auth RPCs right behind e2ee_auth (counter 0)
 *      in the same flight」）：awaiting-authenticated && authSent 或 ready 才收——RPC 流水线语义。
 *   ⑧ 帧长 +82（源 :95 byteLengthOf 注释）：v2 帧开销 82B = 42 header + 24 nonce + 16 MAC。
 *
 * （源侧 271 行子集纪律）：
 *   - WS I/O（socket.send/readyState/bufferedAmount）、WsInboundMessageQueue、WsOutboundBackpressureQueue、
 *     decodeBinary 异步解包、inflateFrame 压缩帧展开 → **I6 transport 层边界**（本核以注入面承载：
 *     send 注入 + 消息以已解形态入核 + 压缩展开由 I6 在 onBinary 前完成或注入）。
 *   - 本核保留 = 状态机 + 计数器 fail-fast + auth 判定 + generation 代际——L-Unit 可测面全在。
 *
 * ArkTS 转写纪律：Pick<RelayClientSocket,...> → 注入式 send 回调；optional chaining ?. → 显式 null 判定；
 *   Promise .then 异步 sealAuth → async/await 等价（ArkTS 合规）；class extends Error 照抄（I3 先例）。
 */
import {
  PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE,
  PairedE2EEAuthCredential,
  PairedE2EEDeviceKeyCredential,
  PairedE2EEClientHandshake,
  PAIRED_E2EE_AUTH_AUTHENTICATED,
  PAIRED_E2EE_AUTH_REJECTED,
  PAIRED_E2EE_FRAMING_V2,
  PAIRED_E2EE_VERDICT_ACCEPTED,
  PAIRED_E2EE_VERDICT_HOST_KEY_MISMATCH,
  PairedE2EESealAuthOptions
} from './e2ee-client-handshake'
import { InflatedFrame, COMPRESSED_PAYLOAD_TEXT } from './e2ee-compressed-frame'

/** 源侧 :21 状态机三态（string 常量承载） */
export type ChannelState = string // 'awaiting-ready' | 'awaiting-authenticated' | 'ready'
export const CHANNEL_STATE_AWAITING_READY = 'awaiting-ready'
export const CHANNEL_STATE_AWAITING_AUTHENTICATED = 'awaiting-authenticated'
export const CHANNEL_STATE_READY = 'ready'

/** 源侧 :24-25 照抄（注释语义：容忍孤立噪声 · 计数器失步 fail fast 不等 liveness 超时） */
export const MAX_CONSECUTIVE_DECRYPT_FAILURES = 5

/** 源侧 :29 凭据联合（：token 主路径 + device-key 类型面） */
export type PairedE2EEClientCredential = PairedE2EEAuthCredential | PairedE2EEDeviceKeyCredential

/** 源侧 :31-36 host_key_mismatch 显式拒绝错误（钉住文案 = NFR-02 防中间人提示） */
export class PairedE2EEHostKeyMismatchError extends Error {
  constructor() {
    super(PAIRED_E2EE_HOST_KEY_MISMATCH_MESSAGE)
    this.name = 'PairedE2EEHostKeyMismatchError'
  }
}

/** 源侧 :38-46 auth 拒绝错误（code/deviceId 可选载荷 · device_revoked 命名设备语义） */
export class PairedE2EEAuthenticationError extends Error {
  readonly code?: string
  readonly deviceId?: string
  constructor(code?: string, deviceId?: string) {
    super(
      code !== undefined && code !== null
        ? 'E2EE device authentication rejected (' + code + ')'
        : 'E2EE device authentication rejected'
    )
    this.code = code !== undefined ? code : undefined
    this.deviceId = deviceId !== undefined ? deviceId : undefined
  }
}

/** 通道核入参面（源侧 :59-75 args 对象 → interface · WS I/O 面以注入回调承载） */
export interface PairedE2EEChannelCoreArgs {
  handshake: PairedE2EEClientHandshake
  credential: PairedE2EEClientCredential
  /** 本客户端在 auth 中声明的能力（host 据其门控方法 · 源 :63 注释）。 */
  clientCapabilities?: string[]
  /** 已封帧发送面（I6 transport 注入 socket.send；text=string · binary=Uint8Array）。 */
  send: (frame: string | Uint8Array) => void
  /** 压缩帧展开注入面（I6 装配 @ohos.zlib codec；缺省 = 不展开原样 onBinary——源 inflateFrame 位）。 */
  inflateFrame?: (frame: Uint8Array) => InflatedFrame | null
  onReadyAccepted?: () => void
  onAuthenticated: () => void
  onText: (plaintext: string) => void
  onBinary: (plaintext: Uint8Array) => void
  onError: (error: Error) => void
}

/**
 * 单 socket 的 E2EE v2 客户端协议核：hello → ready → auth → 有序封帧（源 :48 注释照抄）。
 * I4 子集：状态机 + 计数器 fail-fast + auth 判定 + generation 代际（WS I/O = I6 边界）。
 */
export class PairedE2EEV2ChannelCore {
  private state: string = CHANNEL_STATE_AWAITING_READY
  private authSent = false
  private generation = 0
  private consecutiveDecryptFailures = 0
  private readonly args: PairedE2EEChannelCoreArgs

  constructor(args: PairedE2EEChannelCoreArgs) {
    if (args.handshake.framing !== PAIRED_E2EE_FRAMING_V2) {
      throw new Error('E2EE v2 physical channel needs a v2 handshake')
    }
    this.args = args
  }

  getState(): string {
    return this.state
  }

  getConsecutiveDecryptFailures(): number {
    return this.consecutiveDecryptFailures
  }

  getAuthSent(): boolean {
    return this.authSent
  }

  getGeneration(): number {
    return this.generation
  }

  /** 源侧 :100-102：hello 明文直发（未封帧——e2ee_hello 是握手明文帧）。 */
  start(): void {
    this.args.send(this.args.handshake.helloText())
  }

  /**
   * 入站消息处理（源 :104-106 + :143-166 语义 · I4 子集同步面）：
   * raw = 已解形态（string 明文帧 / Uint8Array 二进制帧 / null）；异步 decodeBinary 解包 = I6 边界。
   */
  handleMessage(raw: string | Uint8Array | null): void {
    const generation = this.generation
    if (this.state === CHANNEL_STATE_AWAITING_READY) {
      this.acceptReady(raw, generation)
      return
    }
    const channel = this.args.handshake.channel
    if (typeof raw === 'string') {
      this.finishOpenedMessage(channel.openText(raw))
      return
    }
    this.finishOpenedMessage(raw !== null ? channel.openBinary(raw) : null)
  }

  sendText(plaintext: string): boolean {
    return this.enqueueReadyText(plaintext)
  }

  /**
   * 源侧 :113-118 + 注释：post-auth RPC 紧跟 e2ee_auth（counter 0）同-flight 流水——
   * awaiting-authenticated 且 authSent 或 ready 才收。
   */
  sendEarlyText(plaintext: string): boolean {
    if ((this.state !== CHANNEL_STATE_AWAITING_AUTHENTICATED || !this.authSent) && this.state !== CHANNEL_STATE_READY) {
      return false
    }
    this.sendSealedText(plaintext)
    return true
  }

  sendBinary(plaintext: Uint8Array): boolean {
    if (this.state !== CHANNEL_STATE_READY) {
      return false
    }
    this.sendSealedBinary(plaintext)
    return true
  }

  getTranscriptHashB64(): string | null {
    return this.args.handshake.transcriptHashB64()
  }

  getAuthKind(): string {
    return this.args.credential.kind
  }

  /** 源侧 :135-141：代际++ + 状态复位——旧 socket 消息经 generation 核对失效。 */
  dispose(): void {
    this.generation++
    this.authSent = false
    this.consecutiveDecryptFailures = 0
  }

  // ---- 私有状态机（源 :143-266 语义照抄 · I4 子集同步面） ----

  private acceptReady(raw: string | Uint8Array | null, generation: number): void {
    if (typeof raw !== 'string') {
      throw new Error('Expected plaintext E2EE v2 ready')
    }
    const verdict = this.args.handshake.acceptReadyText(raw)
    if (verdict !== PAIRED_E2EE_VERDICT_ACCEPTED) {
      if (verdict === PAIRED_E2EE_VERDICT_HOST_KEY_MISMATCH) {
        throw new PairedE2EEHostKeyMismatchError()
      }
      throw new Error('Invalid E2EE v2 ready')
    }
    this.state = CHANNEL_STATE_AWAITING_AUTHENTICATED
    this.sendAuth(generation)
  }

  // 源注释 :223：Why direct, not queued: auth is counter 0; sync credentials seal synchronously so
  // pipelined RPCs strictly follow it.
  private sendAuth(generation: number): void {
    // ArkTS 钢印：字面量须显式 interface 承载（untyped 违例）→ 定形分支构造
    let authOptions: PairedE2EESealAuthOptions | undefined = undefined
    if (this.args.clientCapabilities !== undefined) {
      const options: PairedE2EESealAuthOptions = { clientCapabilities: this.args.clientCapabilities }
      authOptions = options
    }
    const handshake = this.args.handshake
    const credential = this.args.credential
    if (handshake.sealAuthSync !== undefined) {
      let syncFrame: string | null = null
      try {
        syncFrame = handshake.sealAuthSync(credential, authOptions)
      } catch (error) {
        if (generation === this.generation) {
          this.args.onError(toError(error))
        }
        return
      }
      if (typeof syncFrame === 'string') {
        this.finishSendAuth(syncFrame, generation)
        return
      }
    }
    // 异步路径（device-key sign 注入时）：内 token 凭据走同步面；异步 sealAuth 为
    // Promise 语义——ArkTS async 等价（.then 双回调 → try/catch await · 体内自持代际核对）。
    this.sendAuthAsync(credential, authOptions, generation)
  }

  private async sendAuthAsync(
    credential: PairedE2EEClientCredential,
    authOptions: PairedE2EESealAuthOptions | undefined,
    generation: number
  ): Promise<void> {
    const handshake = this.args.handshake
    try {
      const frame = await handshake.sealAuth(credential, authOptions)
      this.finishSendAuth(frame, generation)
    } catch (error) {
      if (generation === this.generation) {
        this.args.onError(toError(error))
      }
    }
  }

  private finishSendAuth(frame: string, generation: number): void {
    if (generation !== this.generation) {
      return
    }
    try {
      this.args.send(frame)
    } catch (error) {
      this.args.onError(toError(error))
      return
    }
    this.authSent = true
    if (this.args.onReadyAccepted !== undefined) {
      this.args.onReadyAccepted()
    }
  }

  /**
   * 源侧 :170-205 逐条（counter fail-fast 核心 · 验收标准「desync 三用例」直接消费面）：
   * null + awaiting-authenticated → 直抛（auth 相位）；null 其他 → 计数 ++ >= 5 抛；成功归零。
   */
  private finishOpenedMessage(plaintext: string | Uint8Array | null): void {
    if (plaintext === null) {
      if (this.state === CHANNEL_STATE_AWAITING_AUTHENTICATED) {
        throw new Error('E2EE v2 authentication decryption failed')
      }
      this.consecutiveDecryptFailures = this.consecutiveDecryptFailures + 1
      if (this.consecutiveDecryptFailures >= MAX_CONSECUTIVE_DECRYPT_FAILURES) {
        throw new Error('Too many E2EE v2 decryption failures')
      }
      return
    }
    this.consecutiveDecryptFailures = 0
    if (this.state === CHANNEL_STATE_AWAITING_AUTHENTICATED) {
      const reply = typeof plaintext === 'string' ? this.args.handshake.classifyAuthReply(plaintext) : null
      if (reply !== null && reply.kind === PAIRED_E2EE_AUTH_REJECTED) {
        throw new PairedE2EEAuthenticationError(
          reply.errorCode !== undefined && reply.errorCode !== null ? reply.errorCode : undefined,
          reply.errorDeviceId !== undefined && reply.errorDeviceId !== null ? reply.errorDeviceId : undefined
        )
      }
      if (reply === null || reply.kind !== PAIRED_E2EE_AUTH_AUTHENTICATED) {
        throw new Error('Invalid E2EE v2 authenticated response')
      }
      this.state = CHANNEL_STATE_READY
      this.args.onAuthenticated()
    } else if (typeof plaintext === 'string') {
      this.args.onText(plaintext)
    } else {
      const inflate = this.args.inflateFrame
      const inflated = inflate !== undefined ? inflate(plaintext) : null
      if (inflated !== null && inflated.kind === COMPRESSED_PAYLOAD_TEXT) {
        const text = inflated.text
        this.args.onText(text !== undefined ? text : '')
      } else {
        const bytes = inflated !== null && inflated.bytes !== undefined ? inflated.bytes : plaintext
        this.args.onBinary(bytes)
      }
    }
  }

  private enqueueReadyText(plaintext: string): boolean {
    if (this.state !== CHANNEL_STATE_READY) {
      return false
    }
    this.sendSealedText(plaintext)
    return true
  }

  private sendSealedText(plaintext: string): void {
    const frame = this.args.handshake.channel.sealText(plaintext)
    this.args.send(frame)
  }

  private sendSealedBinary(plaintext: Uint8Array): void {
    const frame = this.args.handshake.channel.sealBinary(plaintext)
    this.args.send(frame)
  }
}

/** 源侧 toError 等价（errors/to-error.ts 语义：Error 原样 · 其他包 Error · catch 绑定面合规承载） */
function toError(error: Object): Error {
  return error instanceof Error ? error : new Error(String(error))
}
