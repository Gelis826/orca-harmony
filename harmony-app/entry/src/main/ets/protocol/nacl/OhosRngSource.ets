/**
 * protocol/nacl/OhosRngSource · 设备侧随机源适配（RngSource 实现 · @kit.CryptoArchitectureKit）
 *
 * SOURCE: nacl-rng.ets 头注原文（「设备侧 I4+ 装配 cryptoFramework 适配（@kit.CryptoArchitectureKit）」
 *   + 「@ohos.security.cryptoFramework 随机源」）
 * SOURCE-LINES: N/A（设备侧适配件 · 非源码转写件）
 * TRANSCRIBED-BY: RngSource 契约（fill(out, offset, length) 语义）设备侧落地。
 *
 * 设备侧件：L-Unit 不实例化（tsconfig paths 桩 = 类型核对专用 · kit-network 桩同构姿势）。
 * fail-closed 纪律：cryptoFramework 抛错原样上抛（不静默降级伪随机——安全原语纪律同源）。
 */
import { cryptoFramework } from '@kit.CryptoArchitectureKit'
import { RngSource } from './nacl-rng'

/** cryptoFramework 随机源适配（generateRandomSync 同步面 · 抛错不兜底） */
export class OhosRngSource implements RngSource {
  // 真实 SDK 签名锚（@ohos.security.cryptoFramework.d.ts · v5.x）：
  //   createRandom(): Random · Random.generateRandomSync(len): DataBlob · DataBlob.data: Uint8Array
  private randomObj: cryptoFramework.Random | null = null

  fill(out: Uint8Array, offset: number, length: number): void {
    if (length === 0) {
      return
    }
    if (this.randomObj === null) {
      this.randomObj = cryptoFramework.createRandom()
    }
    const random = this.randomObj
    const blob: cryptoFramework.DataBlob = random.generateRandomSync(length)
    const bytes = blob.data
    for (let i = 0; i < length; i++) {
      out[offset + i] = bytes[i]
    }
  }
}
