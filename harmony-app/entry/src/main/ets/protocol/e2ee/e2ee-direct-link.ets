/**
 * protocol/e2ee/e2ee-direct-link · E2EE 直连链路驱动件（ConnectionLinkPort 实现 · I6 批④）
 *
 * SOURCE: I4 件接口面（e2ee-physical-channel-core.ets「WS I/O 明确留给 I6」头注原文 ·
 *   e2ee-client-handshake.ets createPairedE2EEClientHandshake 装配位）+ 本仓 transport/DirectPath.ets
 *   （L2 单出站 WS 纯 core）+ common/RpcContracts.ets ConnectionLinkPort 契约
 * SOURCE-LINES: N/A（装配驱动件 · 非源码转写件）
 * 
 *   （L3 驱动件 = L2 承载 + L3 协议核的绑定层；L4/L5 只触 ConnectionLinkPort 契约不感知其内部）
 *
 * 职责（薄驱动 · 无业务语义）：
 *   ① dial(endpoint) → L2 DirectPath 拨号 + v2 握手/通道核装配（代际隔离 = 每 dial 新核——
 *      DirectPath 代际语义同构：旧 socket 迟到事件按代际丢弃，新核不受污染）。
 *   ② WS open → core.start()（e2ee_hello 明文直发——源 :100-102 语义；open 前不发防丢帧）。
 *   ③ 事件映射：core.onReadyAccepted/onAuthenticated/onText/onError → ConnectionLinkEvents
 *      （onError 按错误类分流：host_key_mismatch → onHostKeyMismatch · auth 拒绝 → onAuthFailed）。
 *   ④ send(text) → core.sendText（E2EE 封帧后上 WS；未 ready = false）。
 *
 * 注入面（L-Unit 可测性）：socketFactory（设备侧 = OhosWebSocketAdapter）/primitives
 *   （设备侧 = cryptoFramework RNG 适配）/inflateFrame（zlib 装配位 · 缺省不展开）/log。
 */
import { ConnectionLinkPort, ConnectionLinkEvents } from '../../common/RpcContracts'
import { DirectPath, DirectPathEvents } from '../../transport/DirectPath'
import { SocketFactory } from '../../transport/TransportTypes'
import { NaClPrimitivesArkts } from '../nacl/nacl-primitives'
import {
  createPairedE2EEClientHandshake,
  PairedE2EEClientHandshake,
  PAIRED_E2EE_FRAMING_V2
} from './e2ee-client-handshake'
import { MOBILE_E2EE_TRANSPORT_DIRECT } from './e2ee-v2-contract'
import {
  PairedE2EEV2ChannelCore,
  PairedE2EEHostKeyMismatchError,
  PairedE2EEAuthenticationError,
  CHANNEL_STATE_READY
} from './e2ee-physical-channel-core'
import { InflatedFrame } from './e2ee-compressed-frame'
import { PairedE2EEKeyPair } from '../nacl/nacl-types'

/** 链路凭据面（store 凭据子集 · 避免 L3 反向依赖 L5 store 类型） */
export interface E2eeDirectLinkCredential {
  deviceToken: string
  publicKeyB64: string
}

/** 驱动件入参面 */
export interface E2eeDirectLinkArgs {
  socketFactory: SocketFactory
  credential: E2eeDirectLinkCredential
  primitives: NaClPrimitivesArkts
  /** auth 声明能力集（CapabilityDeclarer 输出 · 缺省空）。 */
  clientCapabilities?: string[]
  /** 压缩帧展开注入（I6 装配 @ohos.zlib codec 位 · 缺省 = 不展开原样上抛 onBinary）。 */
  inflateFrame?: (frame: Uint8Array) => InflatedFrame | null
  /** 客户端密钥对/nonce 注入位（缺省 = 握手内生成 · 注入面同 handshake args——L-Unit
   *   schedule 同构重建位：测试侧以同 clientKeyPair/clientNonce 重建会话密钥四元组）。 */
  clientKeyPair?: PairedE2EEKeyPair
  clientNonce?: Uint8Array
  log?: (message: string) => void
}

/**
 * E2eeDirectLink（L3 驱动件 · ConnectionLinkPort 实现）：
 * L2 DirectPath 承载 × L3 E2EE v2 协议核绑定——上层（L4 RpcClient / L5 store）只见契约面。
 */
export class E2eeDirectLink implements ConnectionLinkPort {
  private readonly args: E2eeDirectLinkArgs
  private readonly path: DirectPath
  private core: PairedE2EEV2ChannelCore | null = null
  private events: ConnectionLinkEvents = {}
  /** 代际号（dial 递增 · 旧核迟到回调按代际丢弃——DirectPath 代际语义同构） */
  private generation = 0

  constructor(args: E2eeDirectLinkArgs) {
    this.args = args
    this.path = new DirectPath({
      socketFactory: args.socketFactory,
      events: this.buildPathEvents()
    })
  }

  dial(endpoint: string): void {
    this.generation = this.generation + 1
    const generation = this.generation
    // 每 dial 新核（旧核弃用——代际隔离；旧 socket 帧由 DirectPath 代际判定丢弃）
    this.core = this.buildCore(generation)
    this.path.dial(endpoint)
  }

  send(text: string): boolean {
    const core = this.core
    return core !== null && core.sendText(text)
  }

  isOpen(): boolean {
    const core = this.core
    return core !== null && core.getState() === CHANNEL_STATE_READY
  }

  close(): void {
    this.path.close()
    this.core = null
  }

  setEvents(events: ConnectionLinkEvents): void {
    this.events = events
  }

  // ---- 内部装配 ----

  private buildCore(generation: number): PairedE2EEV2ChannelCore {
    const handshake: PairedE2EEClientHandshake = createPairedE2EEClientHandshake({
      primitives: this.args.primitives,
      hostPublicKeyB64: this.args.credential.publicKeyB64,
      framing: PAIRED_E2EE_FRAMING_V2,
      transport: MOBILE_E2EE_TRANSPORT_DIRECT,
      clientKeyPair: this.args.clientKeyPair,
      clientNonce: this.args.clientNonce,
      v2TokenCapabilities: this.args.clientCapabilities !== undefined &&
        this.args.clientCapabilities.length > 0
    })
    const events = this.events
    const args = this.args
    return new PairedE2EEV2ChannelCore({
      handshake: handshake,
      credential: { kind: 'token', deviceToken: args.credential.deviceToken },
      clientCapabilities: args.clientCapabilities,
      send: (frame: string | Uint8Array): void => {
        if (typeof frame === 'string') {
          // D-4 诊断位：hello/auth/密文帧发送显式留痕（NETSTACK wsi-null 竞态排查）
          const ok = this.path.send(frame)
          if (args.log !== undefined) {
            args.log('e2ee-send: text len=' + frame.length + ' accepted=' + (ok ? 'y' : 'n') +
              ' body=' + frame.substring(0, 340))
          }
        } else {
          this.path.sendBinary(frame)
        }
      },
      inflateFrame: args.inflateFrame,
      onReadyAccepted: (): void => {
        // D-4 诊断位（临时）：代际判定留痕
        if (args.log !== undefined) {
          args.log('e2ee: readyAccepted cb gen=' + generation + '/' + this.generation)
        }
        if (generation !== this.generation) {
          return // 旧核迟到回调（代际丢弃）
        }
        const cb = events.onReadyAccepted
        if (cb !== undefined) {
          cb()
        }
      },
      onAuthenticated: (): void => {
        // D-4 诊断位（临时）：代际判定留痕
        if (args.log !== undefined) {
          args.log('e2ee: authenticated cb gen=' + generation + '/' + this.generation)
        }
        if (generation !== this.generation) {
          return
        }
        const cb = events.onAuthenticated
        if (cb !== undefined) {
          cb()
        }
      },
      onText: (plaintext: string): void => {
        if (generation !== this.generation) {
          return
        }
        const cb = events.onFrame
        if (cb !== undefined) {
          cb(plaintext)
        }
      },
      onBinary: (_plaintext: Uint8Array): void => {
        // ：binary 帧（terminal scrollback 等）消费归 I7——本件不丢弃不消费（观测位）
        const log = args.log
        if (log !== undefined) {
          log('[ORCA-CONN] e2ee binary frame (I7 消费位 · 当前忽略)')
        }
      },
      onError: (error: Error): void => {
        if (generation !== this.generation) {
          return
        }
        // 错误类分流（NFR-02/NFR-04 显式面）：
        // host_key_mismatch → onHostKeyMismatch（防中间人 · SM-1 任意态迁移）
        // auth 拒绝 → onAuthFailed(code)（凭据失效 → SM-1 idle 回 PairPage）
        if (error instanceof PairedE2EEHostKeyMismatchError) {
          const cb = events.onHostKeyMismatch
          if (cb !== undefined) {
            cb()
          }
          return
        }
        if (error instanceof PairedE2EEAuthenticationError) {
          const cb = events.onAuthFailed
          if (cb !== undefined) {
            cb(error.code !== undefined ? error.code : 'bad_auth')
          }
          return
        }
        const log = args.log
        if (log !== undefined) {
          log('[ORCA-CONN] e2ee core error: ' + error.message)
        }
      }
    })
  }

  /** L2 路径事件 → 契约事件映射（open 前不发 hello——core.start 挂 open 位防丢帧）。 */
  private buildPathEvents(): DirectPathEvents {
    const self = this
    const events: DirectPathEvents = {
      onOpen: (): void => {
        const cb = self.events.onOpen
        if (cb !== undefined) {
          cb()
        }
        const core = self.core
        if (core !== null) {
          core.start() // e2ee_hello 明文直发（源 :100-102）
        }
      },
      onFrameText: (text: string): void => {
        const core = self.core
        if (core !== null) {
          // D-4 诊断位：入站帧留痕（ready/auth-reply 判定排查）
          if (self.args.log !== undefined) {
            self.args.log('e2ee-recv: len=' + text.length + ' body=' + text.substring(0, 340))
          }
          try {
            core.handleMessage(text)
          } catch (error) {
            // 核内直抛面（acceptReady 判定/auth 拒绝/解密失败——源 throw 语义）→ 错误分流
            self.routeCoreError(toError(error))
          }
        }
      },
      onFrameBinary: (bytes: Uint8Array): void => {
        const core = self.core
        if (core !== null) {
          try {
            core.handleMessage(bytes)
          } catch (error) {
            self.routeCoreError(toError(error))
          }
        }
      },
      onClosed: (code: number, reason: string): void => {
        const cb = self.events.onClosed
        if (cb !== undefined) {
          cb(code, reason)
        }
      },
      onError: (code: number, message: string): void => {
        const cb = self.events.onError
        if (cb !== undefined) {
          cb(code, message)
        }
      }
    }
    return events
  }

  /**
   * 核内错误分流（e2ee-physical-channel-core.ets throw 语义承载）：
   * host_key_mismatch → onHostKeyMismatch（NFR-02 防中间人 · SM-1 任意态迁移）；
   * auth 拒绝（PairedE2EEAuthenticationError）→ onAuthFailed(code)（凭据失效 → SM-1 idle）；
   * 其余协议错 → log 观测（[ORCA-CONN] 前缀 ·）。
   */
  private routeCoreError(error: Error): void {
    const events = this.events
    if (error instanceof PairedE2EEHostKeyMismatchError) {
      const cb = events.onHostKeyMismatch
      if (cb !== undefined) {
        cb()
      }
      return
    }
    if (error instanceof PairedE2EEAuthenticationError) {
      const cb = events.onAuthFailed
      if (cb !== undefined) {
        cb(error.code !== undefined ? error.code : 'bad_auth')
      }
      return
    }
    const log = this.args.log
    if (log !== undefined) {
      log('[ORCA-CONN] e2ee core error: ' + error.message)
    }
  }
}

/** error 值收敛（try/catch 捕获位类型不确定 → Error 定形） */
function toError(error: Object): Error {
  return error instanceof Error ? error : new Error(String(error))
}
