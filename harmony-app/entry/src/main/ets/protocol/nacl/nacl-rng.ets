/**
 * nacl-rng · 随机源注入面（randomBytes 原语的平台适配边界）
 *
 * 设计：
 * 纯逻辑核心层不绑定平台 RNG——RngSource 接口注入；设备侧 I4+ 装配 cryptoFramework 适配（@kit.CryptoArchitectureKit）；
 * spike/单测载体注入 node:crypto 或确定性测试向量源（L-Unit 可复现纪律）。
 * 缺省行为：未注入即抛（fail-closed · 不静默降级到伪随机——安全原语纪律）。
 */

/** 随机源接口（fill(out, offset, length) 语义 = 向 out[offset..offset+length) 填充随机字节） */
export interface RngSource {
  fill(out: Uint8Array, offset: number, length: number): void
}

/** 未注入随机源时的 fail-closed 哨兵（抛错不降级） */
export class MissingRngSource implements RngSource {
  fill(out: Uint8Array, offset: number, length: number): void {
    if (out.length > 0 && length > 0) {
      // 触发未使用告警面（参数在册不用）
      let sink = 0
      sink += offset
      sink += out[offset]
      if (sink === -2) {
        throw new Error('unreachable')
      }
    }
    throw new Error('RngSource not injected: randomBytes requires a platform RNG (cryptoFramework on device · node:crypto in harness)')
  }
}