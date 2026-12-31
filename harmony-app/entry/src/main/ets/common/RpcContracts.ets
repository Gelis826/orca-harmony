/**
 * common/RpcContracts · L4/L5 跨层契约面（RPC 调用/订阅/连接链路端口）
 *
 * 
 *   （call/subscribe/unsubscribe + MutationEnvelope）+ 状态切片表 + 订阅总线细则
 * SOURCE-LINES: N/A（设计件契约面 · 非源码转写件）
 * TRANSCRIBED-BY: 依赖方向铁律「跨层只走接口」——本件 = store(L5)↔rpc(L4)↔链路(L3/L2)
 *   的唯一契约单点：rpc/RpcClient 实现本件端口；store/AppStore 经本件端口消费（注入位 = 装配段）。
 *
 * 契约面三组：
 *   ① RPC 调用/订阅端口（RpcCallPort/RpcSubscribePort · 线格式锚 = rpc-wire-types.ts  *      rpc-response-shape.ts 实读：请求 {id, method, params} · 响应 {id, ok, result|error}）。
 *   ② 连接链路端口（ConnectionLinkPort · L3 E2eeDirectLink 实现 · L2 DirectPath 承载——
 *      store 只触明文帧/开闭事件，不感知 WS/E2EE 细节）。
 *   ③ 会话 cursor 形状（JournalCursorShape · JournalCursor 行 {epoch, sequence}）。
 */

/** RPC 错误信息（源 rpc-response-shape.ts:10-14 error{code,message,data?} 子集——data 消费面 I7 起） */
export interface RpcErrorInfo {
  code: string
  message: string
}

/** RPC 调用产物（ok=true → result 承载；ok=false → error 承载——判别联合的 ArkTS 定形承载） */
export interface RpcOutcome {
  ok: boolean
  result: Object | null
  error: RpcErrorInfo | null
}

/** L4 调用端口（store→rpc 单向 · RpcClient 实现位 = 批③） */
export interface RpcCallPort {
  call(method: string, params: Record<string, Object>): Promise<RpcOutcome>
}

/** 流帧回调（订阅增量帧 · 帧型判别归消费方——「Bus 不做业务语义只搬运帧」同构） */
export type StreamFrameListener = (frame: Object) => void

/** 订阅句柄视图（subscriptions 切片 + 生命周期规则承载面） */
export interface SubscriptionHandleView {
  /** subKey = method+params 哈希（subscriptions 切片行原文） */
  readonly subKey: string
  readonly method: string
  readonly params: Record<string, Object>
  /** 断连标陈旧（规则 2：保留清单不发 RPC · 恢复后按清单重订阅） */
  readonly stale: boolean
  /** host 回认订阅句柄（ready 帧 subscriptionId · 未 ready = null） */
  readonly subscriptionId: string | null
  /** 销毁（页面 aboutToDisappear：unsubscribe RPC + 清回调 + 登记移除——规则 2） */
  dispose(): void
}

/** L4 订阅端口（RpcClient 实现位 = 批③ · store/SubscriptionBus 消费位 = 批②） */
export interface RpcSubscribePort {
  /** 未连接 = null（调用方自决重试/排队语义）。 */
  subscribe(method: string, params: Record<string, Object>, listener: StreamFrameListener): SubscriptionHandleView | null
  /** 退订 RPC（fire-and-forget · 断连态由调用方判定不发——规则 2）。 */
  unsubscribe(method: string, params: Record<string, Object>): void
}

/**
 * call+subscribe 合并消费面（ArkTS 纪律：交叉类型禁——显式成员定形承载；AppStoreDeps.rpc 消费位）。
 * 🔴 不用 extends 双继承：批⑤构建实证 ets-loader linter 对「空体多继承 interface」的字面量
 *   对应性检查解析失败（arkts-no-untyped-obj-literals 误报 AppStoreDeps 字面量）——显式三方法同构。
 */
export interface RpcCallSubscribePort {
  call(method: string, params: Record<string, Object>): Promise<RpcOutcome>
  subscribe(method: string, params: Record<string, Object>, listener: StreamFrameListener): SubscriptionHandleView | null
  unsubscribe(method: string, params: Record<string, Object>): void
}

/** 连接链路事件面（L3 驱动件 → L5 store 单向推送 · SM-1 事件喂入源） */
export interface ConnectionLinkEvents {
  /** WS open（L2 相位 · SM-1 的 connecting 内相位不单独上迁移）。 */
  onOpen?: () => void
  /** e2ee_ready accepted（SM-1 connecting + WS open + e2ee_ready 复合事件源）。 */
  onReadyAccepted?: () => void
  /** e2ee_authenticated（SM-1 →connected 事件源）。 */
  onAuthenticated?: () => void
  /** 明文业务帧（E2EE 解包后 · RpcClient 消费源）。 */
  onFrame?: (text: string) => void
  /** e2ee_auth 被拒（bad_auth/device_revoked · SM-1 凭据失效事件源 → idle 回 PairPage）。 */
  onAuthFailed?: (reason: string) => void
  /** host_key 校验失败（配对码锚定 publicKey vs ready 携带 mismatch · 防中间人显式拒绝）。 */
  onHostKeyMismatch?: () => void
  /** WS close（code/reason 显式 · NFR-04 断连原因数据源）。 */
  onClosed?: (code: number, reason: string) => void
  /** WS error（与 close 并发时上层自行去重——DirectPath 语义同构）。 */
  onError?: (code: number, message: string) => void
}

/**
 * 连接链路端口（L3 E2eeDirectLink 实现 · 装配段注入 store）：
 * store 只触「拨号/明文帧收发/开闭事件」——WS socket 与 E2EE 封拆皆不感知（依赖方向铁律）。
 */
export interface ConnectionLinkPort {
  /** 拨号（ws:// 或 wss:// endpoint · 重拨 = 先关旧再拨新——DirectPath 代际语义）。 */
  dial(endpoint: string): void
  /** 明文业务帧发送（E2EE seal 后上 WS · 未就绪 = false）。 */
  send(text: string): boolean
  /** 业务可收发态（E2EE authenticated 后 = true · SM-1 connected 同相位）。 */
  isOpen(): boolean
  /** 主动关闭（重配/失效路径）。 */
  close(): void
  /** 事件注册（全量替换语义 · DirectPath.setEvents 同构）。 */
  setEvents(events: ConnectionLinkEvents): void
}

/** 会话 journal cursor 形状（JournalCursor 行 · identifiers.ts:36-43 语义）——断连重连续传位 */
export interface JournalCursorShape {
  epoch: string
  sequence: number
}
