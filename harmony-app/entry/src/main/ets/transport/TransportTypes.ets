/**
 * transport/TransportTypes · L2 传输层 socket 抽象面（纯接口 · 零平台 import）
 *
 * 
 * SOURCE-LINES: N/A（设计件接口面 · 非源码转写件）
 * 
 *
 * 定位：L2 对内（DirectPath/CellularPath/ReconnectHandoff 消费）对外（L3 及以上经接口触达）的
 *   socket 抽象单点——@ohos.net.webSocket 只出现在 OhosWebSocketAdapter（设备侧适配件），
 *   纯 core（DirectPath/ReconnectHandoff）经本接口注入 fake 可 L-Unit（RngSource 注入纪律同构）。
 * 依赖方向：本件 = L2 最底（仅依赖ArkTS 内建类型）；上层（L3 protocol 驱动件）只 import 本件接口。
 */

/** socket 事件回调面（设备适配器 → 纯 core 单向推送 · 注册即全量替换） */
export interface SocketEventHandlers {
  /** WS open（连接建立 · SM-1 connecting 相位的 L2 侧事件）。 */
  onOpen: () => void
  /** 文本帧（E2EE 明文/密文帧的传输载体 · 密文 = string 形态由上层判定）。 */
  onMessageText: (text: string) => void
  /** 二进制帧（v2 帧 [header][nonce][ct] bundle · terminal 二进制流载体）。 */
  onMessageBinary: (bytes: Uint8Array) => void
  /** WS close（code/reason 显式 · NFR-04 断连原因显式数据源 · formatRemoteRuntimeCloseMessage 消费）。 */
  onClose: (code: number, reason: string) => void
  /** WS error（code/message 显式 · 与 close 并发出现时上层自行去重）。 */
  onError: (code: number, message: string) => void
}

/**
 * 出站 socket 抽象（单出站 WS 语义）：
 * send/sendBinary 只在 open 态有意义（实现方自行 fail-safe · 纯 core 侧以 isOpen 前置判定）。
 */
export interface OutboundSocket {
  /** 文本帧发送（string 直发 · 设备侧 send(data: string) 承载）。 */
  send(text: string): void
  /** 二进制帧发送（Uint8Array → ArrayBuffer 由设备适配件转换）。 */
  sendBinary(bytes: Uint8Array): void
  /** 关闭连接（幂等 · close 事件经 setHandlers 回调面回抛）。 */
  close(): void
  /** 事件回调注册（open/message/close/error 四路 · 实现方持有引用直推）。 */
  setHandlers(handlers: SocketEventHandlers): void
}

/** socket 工厂注入面（url → 新 socket · DirectPath.dial 消费 · 测试注入 FakeSocket） */
export type SocketFactory = (url: string) => OutboundSocket

/** L2 连接生命周期态（DirectPath 状态机 · 与 SM-1 的 L5 态解耦——L2 只知 socket 相位） */
export const LINK_STATE_IDLE = 'idle'
export const LINK_STATE_CONNECTING = 'connecting'
export const LINK_STATE_OPEN = 'open'
export const LINK_STATE_CLOSED = 'closed'