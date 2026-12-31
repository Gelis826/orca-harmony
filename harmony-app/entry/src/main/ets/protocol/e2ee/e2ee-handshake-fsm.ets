/**
 * e2ee-handshake-fsm · SM-2 握手状态机（awaiting_ready→awaiting_authenticated→ready · 三态外无合法迁移）
 *
 * SOURCE: src/shared/remote-runtime/remote-runtime-client-handshake.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 45   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * · stillAwaiting 复查语义照抄」）
 *
 * 语义锚：
 *   ① 三态（源 :4 类型实读）：awaiting_ready → awaiting_authenticated → ready——单向链，
 *      三态外无合法迁移（非法迁移 = fail-closed 抛错 · SM-1 侧断连重建消费）。
 *   ② sendRemoteRuntimeTokenAuth（源 :7-27 逐条 + 注释「Async auth sealing may outlive socket
 *      close/replacement; recheck stillAwaiting before send and route sealing errors to fail」）：
 *      await sealAuth（catch → fail 路由）→ **stillAwaiting() 发前复查**（异步封帧可能晚于
 *      socket close/替换——复查不过即弃帧不发）。
 *   ③ formatRemoteRuntimeCloseMessage（源 :29-40）：1005/1006 码抑制（无意义码不入文案）+
 *      reason trim 非空才入 + 'Remote Orca runtime closed the connection (...)' 文案照抄。
 *   ④ ignoreSettledRemoteRuntimeSocketError（源 :42）：空函数照抄（已 settle socket 错误忽略位）。
 *
 * ArkTS 转写纪律：Buffer → Uint8Array + utf8Decode；async sealAuth → Promise<string>（ArkTS async 合规）；
 *   catch 绑定 → instanceof Error 显式路由（ArkTS 合规姿势）。
 */
import {
  PairedE2EEClientHandshake,
  PairedE2EETokenCredential,
  PairedE2EESealAuthOptions
} from './e2ee-client-handshake'
import { utf8Decode } from '../nacl/nacl-utf8'

/** 源侧 :4 三态照抄（string 常量承载） */
export type RemoteRuntimeHandshakeState = string
export const HANDSHAKE_STATE_AWAITING_READY = 'awaiting_ready'
export const HANDSHAKE_STATE_AWAITING_AUTHENTICATED = 'awaiting_authenticated'
export const HANDSHAKE_STATE_READY = 'ready'

/**
 * SM-2 握手状态机：单向三态链 · 非法迁移 fail-closed 抛错。
 * 消费方：SM-1 ConnectionFSM（握手全通 = SM-1「重连成功」判据之一）+ I6 transport 装配。
 */
export class HandshakeFsm {
  private state: string = HANDSHAKE_STATE_AWAITING_READY

  getState(): string {
    return this.state
  }

  /** awaiting_ready → awaiting_authenticated（e2ee_ready verdict accepted 消费位）；非法迁移抛错。 */
  onReadyAccepted(): void {
    if (this.state !== HANDSHAKE_STATE_AWAITING_READY) {
      throw new Error('HandshakeFsm: illegal transition onReadyAccepted from ' + this.state)
    }
    this.state = HANDSHAKE_STATE_AWAITING_AUTHENTICATED
  }

  /** awaiting_authenticated → ready（e2ee_authenticated 消费位）；非法迁移抛错。 */
  onAuthenticated(): void {
    if (this.state !== HANDSHAKE_STATE_AWAITING_AUTHENTICATED) {
      throw new Error('HandshakeFsm: illegal transition onAuthenticated from ' + this.state)
    }
    this.state = HANDSHAKE_STATE_READY
  }

  /**
   * stillAwaiting 复查语义（源 :7 注释锚）：握手相位未闭 = 可发 auth 帧。
   * 断连重建（reset）后 = false——异步 sealAuth 晚到即弃帧。
   */
  stillAwaiting(): boolean {
    return this.state === HANDSHAKE_STATE_AWAITING_READY ||
      this.state === HANDSHAKE_STATE_AWAITING_AUTHENTICATED
  }

  /** 断连重建复位（SM-1 非法迁移/断连消费位）→ awaiting_ready。 */
  reset(): void {
    this.state = HANDSHAKE_STATE_AWAITING_READY
  }
}

/** sendRemoteRuntimeTokenAuth 入参面（源侧 :8-14 对象字面量类型 → interface 合规承载） */
export interface SendRemoteRuntimeTokenAuthArgs {
  handshake: PairedE2EEClientHandshake
  credential: PairedE2EETokenCredential
  clientCapabilities: string[]
  stillAwaiting: () => boolean
  send: (frame: string) => void
  fail: (error: Error) => void
}

/**
 * 源侧 :7-27 语义照抄：await sealAuth（catch → fail 路由 · 不再往下）→ stillAwaiting() 发前复查
 * → 复查过才 send（异步封帧晚于 socket close/替换时弃帧——注释语义保留）。
 */
export async function sendRemoteRuntimeTokenAuth(args: SendRemoteRuntimeTokenAuthArgs): Promise<void> {
  let frame: string
  try {
    const options: PairedE2EESealAuthOptions = { clientCapabilities: args.clientCapabilities }
    frame = await args.handshake.sealAuth(args.credential, options)
  } catch (error) {
    args.fail(error instanceof Error ? error : new Error(String(error)))
    return
  }
  if (args.stillAwaiting()) {
    args.send(frame)
  }
}

/** 源侧 :29-40 照抄（1005/1006 抑制 + reason trim + 文案逐字 · Buffer → Uint8Array+utf8Decode） */
export function formatRemoteRuntimeCloseMessage(code: number, reason: Uint8Array): string {
  const suffixParts: string[] = []
  if (code !== 1005 && code !== 1006) {
    suffixParts.push(String(code))
  }
  const reasonText = utf8Decode(reason).trim()
  if (reasonText.length > 0) {
    suffixParts.push(reasonText)
  }
  return suffixParts.length > 0
    ? 'Remote Orca runtime closed the connection (' + suffixParts.join(': ') + ').'
    : 'Remote Orca runtime closed the connection.'
}

/** 源侧 :42 照抄（已 settle socket 错误忽略位） */
export function ignoreSettledRemoteRuntimeSocketError(): void {
}
