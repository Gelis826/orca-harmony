/**
 * e2ee-framing-policy · per-host v2 latch 策略（降级拒绝/回退判定 · SM-2 协商面消费）
 *
 * SOURCE: src/shared/remote-runtime/e2ee/paired-e2ee-framing-policy.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 40   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（源侧注释逐条保留）：
 *   ① 持久化维度 = per-host pinned public key（源注释 :3「Persist per-host v2 success by pinned
 *      public key; platform adapters own storage」——存储归平台适配器 = PairingCredentialStore 侧）。
 *   ② isLatched 三态：true=已 latch / false=未 latch / null=尚未 hydrate（源注释 :5-6「callers must
 *      then treat the host as latched」——fail-closed 语义）。
 *   ③ framingForNextDial（源注释 :27）：「Legacy fallback is allowed only for never-v2 hosts refusing
 *      direct v2; otherwise it is a downgrade」——helloRefused && mayUseLegacy() ? 'legacy' : 'v2'。
 *   ④ helloRefusalIsAuthFailure（源注释 :25）：「Only a latched host refusing a v2 hello is an auth
 *      verdict; otherwise it is an old host」——isLatched === true 才 = auth failure。
 *   ⑤ noteV2Authenticated：helloRefused 复位 + store.latch（v2 成功即持久化 latch）。
 *   ⑥ noteV2HelloRefused：helloRefused 置位 + 再 hydrate（对端可能刚 latch）。
 *   ⑦ hydrate 调用姿势 = 发射即忘（void store.hydrate() · 源侧同构——异步装载不阻塞策略构造）。
 *
 * ArkTS 转写纪律：interface 承载（源 type → interface）；void 运算符 → 直调语句（tsc/ArkTS 双载体合规）。
 */
import { PairedE2EEFraming, PairedE2EELegacyGate, PAIRED_E2EE_FRAMING_LEGACY, PAIRED_E2EE_FRAMING_V2 } from './e2ee-client-handshake'

/** 源侧 :4-8 latch 存储面（平台适配器持有存储 · I4 装配点 = PairingCredentialStore） */
export interface PairedE2EEV2LatchStore {
  hydrate(): Promise<void>
  /** null = 尚未 hydrate；调用方此时必须视该主机为已 latch（fail-closed）。 */
  isLatched(hostPublicKeyB64: string): boolean | null
  latch(hostPublicKeyB64: string): void
}

/** 源侧 :10-18 策略面（PairedE2EELegacyGate 语义平铺承载——ArkTS interface 继承面从简） */
export interface PairedE2EEFramingPolicy {
  // ArkTS 钢印：函数类型属性形态（方法短写 interface + 箭头字面量 = untyped 违例）
  mayUseLegacy: () => boolean
  framingForNextDial: () => PairedE2EEFraming
  /** 仅 latched 主机拒 v2 hello = auth verdict；否则 = 老主机（old host）。 */
  helloRefusalIsAuthFailure: () => boolean
  noteV2Authenticated: () => void
  noteV2HelloRefused: () => void
}

/** 源侧 :20-38 策略构造（逐行对译 · 注释语义保留） */
export function createPairedE2EEFramingPolicy(
  hostPublicKeyB64: string,
  store: PairedE2EEV2LatchStore
): PairedE2EEFramingPolicy {
  store.hydrate()
  let helloRefused = false
  const mayUseLegacy = (): boolean => store.isLatched(hostPublicKeyB64) === false
  const impl: PairedE2EEFramingPolicy = {
    // 源注释 :27：legacy 回退仅允许「从未 v2 的主机拒直连 v2」；否则 = 降级。
    framingForNextDial: (): PairedE2EEFraming => (helloRefused && mayUseLegacy() ? PAIRED_E2EE_FRAMING_LEGACY : PAIRED_E2EE_FRAMING_V2),
    mayUseLegacy: mayUseLegacy,
    // 源注释 :25：仅 latched 主机拒 v2 hello = auth verdict。
    helloRefusalIsAuthFailure: (): boolean => store.isLatched(hostPublicKeyB64) === true,
    noteV2Authenticated: (): void => {
      helloRefused = false
      store.latch(hostPublicKeyB64)
    },
    noteV2HelloRefused: (): void => {
      helloRefused = true
      store.hydrate()
    }
  }
  return impl
}
