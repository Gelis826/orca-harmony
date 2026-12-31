/**
 * nacl-utf8 · UTF-8 编解码（decodeUtf8 原语的 ArkTS 等价实现）
 *
 * 定位：纯逻辑自持实现（零平台 import）——hvigor 编译与 node harness 双载体同源同码，
 * 免 @kit.ArkTS util.TextDecoder 平台绑定进原语核心层（设备侧 I4 起可换 util.TextDecoder 等价替换，语义判据不变）。
 * 语义对齐 TextDecoder/TextEncoder 默认（非 fatal）：非法序列 → U+FFFD 替换（decode 方向）。
 */

const REPLACEMENT: number = 0xfffd

function cpToBytes(cp: number, out: number[]): void {
  if (cp < 0x80) {
    out.push(cp)
  } else if (cp < 0x800) {
    out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
  } else if (cp < 0x10000) {
    out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
  } else {
    out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
  }
}

/** 字符串 → UTF-8 字节（TextEncoder.encode 等价 · 代理对合并为单码点） */
export function utf8Encode(text: string): Uint8Array {
  const out: number[] = []
  let i = 0
  while (i < text.length) {
    let cp = text.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00)
        i += 1
      }
    }
    cpToBytes(cp, out)
    i += 1
  }
  const bytes = new Uint8Array(out.length)
  for (let j = 0; j < out.length; j++) {
    bytes[j] = out[j]
  }
  return bytes
}

function decodeByte(codePoint: number): string {
  if (codePoint < 0x80) {
    return String.fromCharCode(codePoint)
  }
  if (codePoint > 0x10ffff) {
    return String.fromCharCode(REPLACEMENT)
  }
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) {
    return String.fromCharCode(REPLACEMENT)
  }
  return String.fromCodePoint(codePoint)
}

/** UTF-8 字节 → 字符串（TextDecoder.decode 等价 · 非法序列 → U+FFFD） */
export function utf8Decode(bytes: Uint8Array): string {
  let out = ''
  let i = 0
  const n = bytes.length
  while (i < n) {
    const b0 = bytes[i]
    let cp = 0
    let extra = 0
    if (b0 < 0x80) {
      cp = b0
      extra = 0
    } else if (b0 >= 0xc2 && b0 <= 0xdf) {
      cp = b0 & 0x1f
      extra = 1
    } else if (b0 >= 0xe0 && b0 <= 0xef) {
      cp = b0 & 0x0f
      extra = 2
    } else if (b0 >= 0xf0 && b0 <= 0xf4) {
      cp = b0 & 0x07
      extra = 3
    } else {
      out += String.fromCharCode(REPLACEMENT)
      i += 1
      continue
    }
    let ok = i + extra < n
    for (let k = 1; k <= extra && ok; k++) {
      const bk = bytes[i + k]
      ok = (bk & 0xc0) === 0x80
      cp = (cp << 6) | (bk & 0x3f)
    }
    if (!ok) {
      out += String.fromCharCode(REPLACEMENT)
      i += 1
      continue
    }
    // 过度编码（overlong）与半程代理区间的严格拒绝（TextDecoder 同语义方向）
    if ((extra === 1 && cp < 0x80) || (extra === 2 && cp < 0x800) || (extra === 3 && cp < 0x10000)) {
      out += String.fromCharCode(REPLACEMENT)
    } else {
      out += decodeByte(cp)
    }
    i += extra + 1
  }
  return out
}