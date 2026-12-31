/**
 * transport/DirectPath · 单出站 WS 直连路径（LAN/tailnet 已证路径）
 *
 * 
 *   + 帧收发管道 | 不做蜂窝腿实现本体；不做 relay」）
 * SOURCE-LINES: N/A（设计件部件面 · WS I/O 语义参照 orca mobile/src/transport/rpc/rpc-client-socket-session.ts）
 * TRANSCRIBED-BY: I2 实证在册（tailnet/LAN 两路径同构 · WS 101 Upgrade 网络证据全链）
 *
 * 语义锚：
 *   ① 单出站 WS：dial(endpoint) 一次只持一条 socket（重 dial = 先关旧再拨新——代际隔离同构
 *      e2ee-physical-channel-core generation 语义）；不做 relay（非目标 §二）。
 *   ② 帧收发管道：onFrameText/onFrameBinary 原样上抛（E2EE 密文帧语义归 L3 · 本件不判帧型）；
 *      send/sendBinary 未 open 即 false（fail-safe 不抛——重连排程期丢帧显式化给上层）。
 *   ③ 断连原因显式（NFR-04 数据源）：close/error 事件携 code/reason/message 原样上抛。
 *   ④ socket 实现注入（SocketFactory · RngSource 注入纪律同构）：设备侧 = OhosWebSocketAdapter；
 *      L-Unit = FakeSocket——本件纯 core 零平台 import。
 *
 * 边界（「不做什么」列）：蜂窝腿本体 = CellularPath 接口预留件；退避重连/网络切换 = ReconnectHandoff 件
 *   （本件只管「一条 socket 的拨-发-收-关」生命周期，不管重连策略）。
 */
import {
  OutboundSocket,
  SocketFactory,
  SocketEventHandlers,
  LINK_STATE_IDLE,
  LINK_STATE_CONNECTING,
  LINK_STATE_OPEN,
  LINK_STATE_CLOSED
} from './TransportTypes'

/** DirectPath 事件回调面（上层消费：L3 驱动件喂 E2EE 核 · L5 store 喂 SM-1） */
export interface DirectPathEvents {
  onOpen?: () => void
  onFrameText?: (text: string) => void
  onFrameBinary?: (bytes: Uint8Array) => void
  onClosed?: (code: number, reason: string) => void
  onError?: (code: number, message: string) => void
}

/** DirectPath 入参面（socketFactory 必注入 · events 可后设） */
export interface DirectPathArgs {
  socketFactory: SocketFactory
  events?: DirectPathEvents
}

/**
 * 单出站 WS 直连路径（纯 core · socket 注入）：
 * dial → open 事件 → 帧收发 → close/error 显式上抛。状态机 idle→connecting→open→closed。
 */
export class DirectPath {
  private readonly socketFactory: SocketFactory
  private events: DirectPathEvents
  private socket: OutboundSocket | null = null
  private state: string = LINK_STATE_IDLE
  private endpoint: string | null = null
  /** 代际号（dial 递增 · 旧 socket 迟到事件按代际丢弃——重连后旧 socket 消息不污染新状态） */
  private generation: number = 0

  constructor(args: DirectPathArgs) {
    this.socketFactory = args.socketFactory
    this.events = args.events !== undefined ? args.events : {}
  }

  setEvents(events: DirectPathEvents): void {
    this.events = events
  }

  getState(): string {
    return this.state
  }

  getEndpoint(): string | null {
    return this.endpoint
  }

  isOpen(): boolean {
    return this.state === LINK_STATE_OPEN && this.socket !== null
  }

  /** 拨号（ws:// 或 wss:// endpoint · 重复 dial = 先关旧再拨新）。 */
  dial(endpoint: string): void {
    if (endpoint.length === 0) {
      throw new Error('DirectPath: empty endpoint')
    }
    // 重拨语义：旧 socket 若仍存活先关（close 事件会被代际判定丢弃）
    this.teardownSocket()
    this.endpoint = endpoint
    this.state = LINK_STATE_CONNECTING
    this.generation = this.generation + 1
    const myGeneration = this.generation
    const socket = this.socketFactory(endpoint)
    this.socket = socket
    const handlers: SocketEventHandlers = {
      onOpen: (): void => {
        if (myGeneration !== this.generation) {
          return // 旧代际 socket 的迟到 open 丢弃
        }
        this.state = LINK_STATE_OPEN
        const onOpen = this.events.onOpen
        if (onOpen !== undefined) {
          onOpen()
        }
      },
      onMessageText: (text: string): void => {
        if (myGeneration !== this.generation) {
          return
        }
        const onFrame = this.events.onFrameText
        if (onFrame !== undefined) {
          onFrame(text)
        }
      },
      onMessageBinary: (bytes: Uint8Array): void => {
        if (myGeneration !== this.generation) {
          return
        }
        const onFrame = this.events.onFrameBinary
        if (onFrame !== undefined) {
          onFrame(bytes)
        }
      },
      onClose: (code: number, reason: string): void => {
        if (myGeneration !== this.generation) {
          return
        }
        this.state = LINK_STATE_CLOSED
        const onClosed = this.events.onClosed
        if (onClosed !== undefined) {
          onClosed(code, reason)
        }
      },
      onError: (code: number, message: string): void => {
        if (myGeneration !== this.generation) {
          return
        }
        const onError = this.events.onError
        if (onError !== undefined) {
          onError(code, message)
        }
      }
    }
    socket.setHandlers(handlers)
  }

  /** 文本帧发送（未 open = false · 不抛——重连排程期丢帧显式化）。 */
  send(text: string): boolean {
    if (!this.isOpen() || this.socket === null) {
      return false
    }
    this.socket.send(text)
    return true
  }

  /** 二进制帧发送（未 open = false）。 */
  sendBinary(bytes: Uint8Array): boolean {
    if (!this.isOpen() || this.socket === null) {
      return false
    }
    this.socket.sendBinary(bytes)
    return true
  }

  /** 主动关闭（重连排程/凭据失效回 PairPage 路径 · close 事件照常上抛由上层判定）。 */
  close(): void {
    this.teardownSocket()
    this.state = LINK_STATE_CLOSED
  }

  private teardownSocket(): void {
    const socket = this.socket
    this.socket = null
    // 代际推进：旧 socket 在 close 前触发的迟到事件全部作废
    this.generation = this.generation + 1
    if (socket !== null) {
      socket.close()
    }
  }
}