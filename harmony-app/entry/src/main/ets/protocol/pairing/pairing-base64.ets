/**
 * pairing-base64 · 配对码 base64url 规范化 + UTF-8 解码（源侧语义照抄）
 *
 * SOURCE: src/shared/remote-runtime/pairing/mobile-pairing-base64.ts (v1.4.326 · 转写 2026-12-30)
 * SOURCE-LINES: 16   // wc -l 口径供复核（R-E1 照抄清单核对面）
 * 
 *
 * 语义锚（源侧注释保留）：
 *   ① 形态四查：非空 / ≤ PAIRING_CODE_MAX_CHARACTERS / 字符集 [A-Za-z0-9+/_-]+={0,2} /
 *      url-safe→标准（-→+ · _→/ · 去尾 =）后 %4===1 = 坏（'Invalid pairing code' throw）。
 *   ② 注释 :14「Saved codes may have partial padding or unused trailing bits; preserve their
 *      decoded bytes」——padEnd 补齐容忍部分填充/尾杂位（解码字节保全 = 九型 incomplete-code 判定位）。
 *   ③ decodeBase64ToUtf8（源 pairing.ts:214-219）：base64 → 字节 → UTF-8（Buffer/atob 双路径
 *      → ArkTS = nacl-base64 宽容解码 + nacl-utf8 解码等价）。
 */
import { decodeBase64 } from '../nacl/nacl-base64'
import { utf8Decode } from '../nacl/nacl-utf8'
import { PAIRING_CODE_MAX_CHARACTERS } from './pairing-limits'

/** 源侧 normalizePairingBase64 照抄（坏形态 throw 'Invalid pairing code'） */
export function normalizePairingBase64(base64url: string): string {
  if (
    base64url.length === 0 ||
    base64url.length > PAIRING_CODE_MAX_CHARACTERS ||
    !/^[A-Za-z0-9+/_-]+={0,2}$/.test(base64url)
  ) {
    throw new Error('Invalid pairing code')
  }
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')
  if (base64.length % 4 === 1) {
    throw new Error('Invalid pairing code')
  }
  // 源注释 :14：保存码可能部分填充或尾杂位未用——保全解码字节。
  return padEnd(base64, Math.ceil(base64.length / 4) * 4, '=')
}

/** 源侧 decodeBase64ToUtf8 等价（宽容 base64 解码 → UTF-8 · 坏输入 throw） */
export function decodeBase64ToUtf8(base64: string): string {
  return utf8Decode(decodeBase64(base64))
}

/** String.prototype.padEnd 等价（ArkTS 合规姿势 · 源侧 padEnd 语义） */
function padEnd(value: string, targetLength: number, padString: string): string {
  if (value.length >= targetLength) {
    return value
  }
  let out = value
  while (out.length < targetLength) {
    out += padString
  }
  return out
}
