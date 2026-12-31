/**
 * nacl-bytes · 字节数组基础工具（纯逻辑 · 零平台依赖 · node/hvigor 双载体可编译）
 *
 * 源锚：orca `src/shared/remote-runtime/e2ee/e2ee-byte-arrays.ts`（concatBytes/equalBytes 语义照抄）。
 * ArkTS 纪律（sw-core arkts-standards §6）：无解构/无 any/无 index signature/无 for-in/无对象展开。
 */

/** 多段字节拼接（源侧 concatBytes 语义：顺序拼接返回新数组） */
export function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0
  for (let i = 0; i < parts.length; i++) {
    total += parts[i].length
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], offset)
    offset += parts[i].length
  }
  return out
}

/** 定长比较（长度不同即 false · 源侧 equalBytes 语义） */
export function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false
  }
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

/** 拷贝切片（等价 Uint8Array.prototype.slice · 显式构造避免平台差异） */
export function sliceBytes(src: Uint8Array, start: number, end: number): Uint8Array {
  const out = new Uint8Array(end - start)
  out.set(src.subarray(start, end))
  return out
}